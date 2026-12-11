import asyncio
from dataclasses import dataclass
from email.parser import BytesParser
from email.policy import default
import mimetypes
from pathlib import Path, PurePosixPath
import logging
import re
import unicodedata
from urllib.parse import quote

from fastapi import HTTPException, Request, Response, status
from fastapi.responses import FileResponse, StreamingResponse

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class UploadedFilePayload:
    filename: str
    content_type: str
    data: bytes


def storage_root() -> Path:
    settings = get_settings()
    root = Path(settings.STORAGE_DIR)
    if not root.is_absolute():
        root = Path(__file__).resolve().parents[2] / root
    root = root.resolve()
    root.mkdir(parents=True, exist_ok=True)

    if not settings.is_development:
        mount_points = [candidate for candidate in (root, *root.parents) if candidate.is_mount()]
        if not mount_points or mount_points[0] == Path(root.anchor):
            logger.warning(
                "STORAGE_DIR=%s is on an ephemeral filesystem; uploaded files may be lost on restart. "
                "Attach persistent storage at this path or configure external object storage.",
                root,
            )
    return root


def is_s3_storage() -> bool:
    return get_settings().STORAGE_BACKEND.strip().lower() == "s3"


def _normalize_relative_key(relative_path: str) -> str:
    posix = PurePosixPath(relative_path.replace("\\", "/").lstrip("/"))
    if not posix.parts or any(part in {"", ".", ".."} for part in posix.parts):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid stored path")
    return posix.as_posix()


def _s3_object_key(relative_path: str) -> str:
    clean = _normalize_relative_key(relative_path)
    prefix = get_settings().S3_PREFIX.strip().strip("/")
    return f"{prefix}/{clean}" if prefix else clean


def resolve_local_stored_path(stored_path: str) -> Path:
    root = storage_root().resolve()
    clean = _normalize_relative_key(stored_path)
    path = (root / clean).resolve()
    if root != path and root not in path.parents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid stored path")
    return path


def _create_s3_client():
    try:
        import boto3
    except ImportError as exc:
        raise RuntimeError(
            "boto3 is required when STORAGE_BACKEND=s3. Install backend/requirements.txt."
        ) from exc

    settings = get_settings()
    kwargs: dict = {}
    if settings.AWS_REGION.strip():
        kwargs["region_name"] = settings.AWS_REGION.strip()
    if settings.S3_ENDPOINT_URL.strip():
        kwargs["endpoint_url"] = settings.S3_ENDPOINT_URL.strip()
    return boto3.client("s3", **kwargs)


def _s3_put_sync(key: str, data: bytes, content_type: str) -> None:
    settings = get_settings()
    client = _create_s3_client()
    client.put_object(
        Bucket=settings.S3_BUCKET.strip(),
        Key=key,
        Body=data,
        ContentType=content_type or "application/octet-stream",
    )


def _s3_delete_sync(key: str) -> None:
    settings = get_settings()
    client = _create_s3_client()
    client.delete_object(Bucket=settings.S3_BUCKET.strip(), Key=key)


def _s3_get_sync(key: str) -> dict:
    settings = get_settings()
    client = _create_s3_client()
    return client.get_object(Bucket=settings.S3_BUCKET.strip(), Key=key)


def _is_s3_not_found(exc: Exception) -> bool:
    response = getattr(exc, "response", None)
    if not isinstance(response, dict):
        return False
    code = str(response.get("Error", {}).get("Code", ""))
    http_code = response.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return code in {"NoSuchKey", "404", "NotFound"} or http_code == 404


def public_avatar_url(stored_name: str) -> str:
    """Return URL stored on User.avatar_url for local or S3/CloudFront avatars."""
    settings = get_settings()
    if is_s3_storage() and settings.S3_PUBLIC_BASE_URL.strip():
        base = settings.S3_PUBLIC_BASE_URL.strip().rstrip("/")
        key = _s3_object_key(f"public/avatars/{stored_name}")
        return f"{base}/{key}"
    return f"/uploads/avatars/{stored_name}"


async def put_stored_bytes(
    relative_path: str,
    data: bytes,
    content_type: str = "application/octet-stream",
) -> str:
    """Persist bytes to local storage or S3 based on STORAGE_BACKEND."""
    clean = _normalize_relative_key(relative_path)
    if is_s3_storage():
        key = _s3_object_key(clean)
        try:
            await asyncio.to_thread(_s3_put_sync, key, data, content_type)
        except Exception as exc:
            logger.error("S3 upload failed for key=%s: %s", key, type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Object storage upload failed",
            ) from exc
        return clean

    target_path = resolve_local_stored_path(clean)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(data)
    return clean


async def delete_stored_object(relative_path: str) -> None:
    """Delete an object from local storage or S3."""
    clean = _normalize_relative_key(relative_path)
    if is_s3_storage():
        key = _s3_object_key(clean)
        try:
            await asyncio.to_thread(_s3_delete_sync, key)
        except Exception as exc:
            logger.error("S3 delete failed for key=%s: %s", key, type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Object storage delete failed",
            ) from exc
        return

    path = resolve_local_stored_path(clean)
    if path.exists():
        path.unlink()


async def build_stored_download_response(
    relative_path: str,
    *,
    media_type: str | None = None,
    filename: str | None = None,
    cache_control: str | None = None,
) -> Response:
    """Serve a stored file from local disk or stream it from S3."""
    clean = _normalize_relative_key(relative_path)
    resolved_media_type = (
        media_type
        or mimetypes.guess_type(filename or clean)[0]
        or "application/octet-stream"
    )

    if not is_s3_storage():
        path = resolve_local_stored_path(clean)
        if not path.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found on disk")
        headers = {"Cache-Control": cache_control} if cache_control else None
        return FileResponse(
            path,
            media_type=resolved_media_type,
            filename=filename,
            headers=headers,
        )

    key = _s3_object_key(clean)
    try:
        obj = await asyncio.to_thread(_s3_get_sync, key)
    except Exception as exc:
        if _is_s3_not_found(exc):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found in storage") from exc
        logger.error("S3 download failed for key=%s: %s", key, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Object storage download failed",
        ) from exc

    body = obj["Body"]
    content_length = obj.get("ContentLength")
    obj_content_type = media_type or obj.get("ContentType") or resolved_media_type

    def _iter_s3_chunks():
        try:
            for chunk in body.iter_chunks(chunk_size=64 * 1024):
                if chunk:
                    yield chunk
        finally:
            try:
                body.close()
            except Exception:
                pass

    headers: dict[str, str] = {}
    if content_length is not None:
        headers["Content-Length"] = str(content_length)
    if filename:
        safe = safe_filename(filename)
        headers["Content-Disposition"] = f"attachment; filename=\"{safe}\"; filename*=UTF-8''{quote(filename)}"
    if cache_control:
        headers["Cache-Control"] = cache_control

    return StreamingResponse(
        _iter_s3_chunks(),
        media_type=obj_content_type,
        headers=headers,
    )


def safe_filename(filename: str) -> str:
    normalized = unicodedata.normalize("NFKD", filename).encode("ascii", "ignore").decode("ascii")
    normalized = re.sub(r"[^A-Za-z0-9._-]+", "-", normalized).strip(".-")
    return normalized[:180] or "upload"


async def read_multipart_file(
    request: Request,
    *,
    field_name: str,
    max_bytes: int,
) -> UploadedFilePayload:
    content_type = request.headers.get("content-type", "")
    if "multipart/form-data" not in content_type.lower():
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Expected multipart form upload",
        )

    content_length = request.headers.get("content-length")
    try:
        declared_length = int(content_length) if content_length else 0
    except ValueError:
        declared_length = 0

    if declared_length > max_bytes + 8192:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File is too large. Maximum size is {max_bytes // (1024 * 1024)} MB.",
        )

    # Stream into a bounded buffer so a missing or dishonest Content-Length
    # cannot force an unbounded request.body() allocation.
    body_parts: list[bytes] = []
    body_size = 0
    max_body_bytes = max_bytes + 65536
    async for chunk in request.stream():
        body_size += len(chunk)
        if body_size > max_body_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File is too large. Maximum size is {max_bytes // (1024 * 1024)} MB.",
            )
        body_parts.append(chunk)
    body = b"".join(body_parts)

    message = BytesParser(policy=default).parsebytes(
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    )

    if not message.is_multipart():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid multipart payload")

    for part in message.iter_parts():
        params = dict(part.get_params(header="content-disposition", unquote=True) or [])
        if params.get("name") != field_name:
            continue

        filename = part.get_filename() or "upload"
        data = part.get_payload(decode=True) or b""
        if len(data) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File is too large. Maximum size is {max_bytes // (1024 * 1024)} MB.",
            )

        return UploadedFilePayload(
            filename=safe_filename(filename),
            content_type=part.get_content_type() or "application/octet-stream",
            data=data,
        )

    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing upload file")
