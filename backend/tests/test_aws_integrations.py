import io
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.main import _client_ip, create_app
from app.routers import battle as battle_router


class _FakeS3Body:
    def __init__(self, data: bytes):
        self._stream = io.BytesIO(data)
        self.closed = False

    def iter_chunks(self, chunk_size: int = 65536):
        while True:
            chunk = self._stream.read(chunk_size)
            if not chunk:
                break
            yield chunk

    def close(self):
        self.closed = True
        self._stream.close()


class _FakeS3Error(Exception):
    def __init__(self, code: str, status_code: int):
        super().__init__(code)
        self.response = {
            "Error": {"Code": code},
            "ResponseMetadata": {"HTTPStatusCode": status_code},
        }


class _InMemoryS3Client:
    def __init__(self):
        self.objects: dict[tuple[str, str], dict] = {}

    def put_object(self, *, Bucket: str, Key: str, Body: bytes, ContentType: str):
        self.objects[(Bucket, Key)] = {
            "data": Body,
            "content_type": ContentType,
        }

    def get_object(self, *, Bucket: str, Key: str):
        item = self.objects.get((Bucket, Key))
        if item is None:
            raise _FakeS3Error("NoSuchKey", 404)
        return {
            "Body": _FakeS3Body(item["data"]),
            "ContentLength": len(item["data"]),
            "ContentType": item["content_type"],
        }

    def delete_object(self, *, Bucket: str, Key: str):
        self.objects.pop((Bucket, Key), None)


def test_rds_sslmode_rewritten_for_asyncpg_only():
    raw_url = "postgres://bugx:secret@db.abc.us-east-1.rds.amazonaws.com:5432/bugx?sslmode=require"
    async_url = Settings._fix_db_url(raw_url, async_driver=True)
    sync_url = Settings._fix_db_url(raw_url, async_driver=False)

    assert async_url.startswith("postgresql+asyncpg://")
    assert "ssl=require" in async_url
    assert "sslmode=" not in async_url

    assert sync_url.startswith("postgresql+psycopg2://")
    assert "sslmode=require" in sync_url


def test_rds_sslmode_disable_maps_to_ssl_disable():
    raw_url = "postgresql://bugx:secret@localhost:5432/bugx?sslmode=disable"
    async_url = Settings._fix_db_url(raw_url, async_driver=True)
    assert "ssl=disable" in async_url
    assert "sslmode=" not in async_url


def test_client_ip_respects_trust_proxy_headers_flag():
    settings = get_settings()
    old_trust = settings.TRUST_PROXY_HEADERS

    req_with_xff = SimpleNamespace(
        headers={"x-forwarded-for": "198.51.100.1, 203.0.113.42"},
        client=SimpleNamespace(host="10.0.1.10"),
    )
    try:
        settings.TRUST_PROXY_HEADERS = False
        assert _client_ip(req_with_xff) == "10.0.1.10"

        settings.TRUST_PROXY_HEADERS = True
        assert _client_ip(req_with_xff) == "203.0.113.42"

        req_with_cf = SimpleNamespace(
            headers={
                "cf-connecting-ip": "192.0.2.77",
                "x-forwarded-for": "203.0.113.42",
            },
            client=SimpleNamespace(host="10.0.1.10"),
        )
        assert _client_ip(req_with_cf) == "192.0.2.77"
    finally:
        settings.TRUST_PROXY_HEADERS = old_trust


@pytest.mark.asyncio
async def test_health_live_returns_200():
    class AllowAllRateLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return True

        async def close(self) -> None:
            return None

    app = create_app()
    app.state.rate_limit_service = AllowAllRateLimiter()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/v1/health/live")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


@pytest.mark.asyncio
async def test_s3_avatar_and_study_file_vault_roundtrip(db: AsyncSession, monkeypatch):
    fake_s3 = _InMemoryS3Client()
    monkeypatch.setattr("app.services.upload_service._create_s3_client", lambda: fake_s3)

    settings = get_settings()
    old_backend = settings.STORAGE_BACKEND
    old_bucket = settings.S3_BUCKET
    old_prefix = settings.S3_PREFIX
    old_public_url = settings.S3_PUBLIC_BASE_URL

    settings.STORAGE_BACKEND = "s3"
    settings.S3_BUCKET = "bugx-test-bucket"
    settings.S3_PREFIX = "env-test"
    settings.S3_PUBLIC_BASE_URL = ""

    try:
        from app.core.database import get_db

        class AllowAllRateLimiter:
            async def check_ip(self, ip_address: str, max_requests: int) -> bool:
                return True

            async def close(self) -> None:
                return None

        app = create_app()
        app.state.rate_limit_service = AllowAllRateLimiter()

        async def override_get_db():
            yield db

        app.dependency_overrides[get_db] = override_get_db

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            reg = await client.post(
                "/api/v1/auth/register",
                json={"email": "s3user@example.com", "username": "s3user", "password": "Password123"},
            )
            assert reg.status_code == 200
            token = reg.json()["access_token"]
            auth = {"Authorization": f"Bearer {token}"}

            # 1. Avatar upload via S3 + proxy route
            avatar_resp = await client.post(
                "/api/v1/users/me/avatar",
                headers=auth,
                files={"file": ("pic.png", b"png-data-123", "image/png")},
            )
            assert avatar_resp.status_code == 200
            avatar_url = avatar_resp.json()["avatar_url"]
            assert avatar_url.startswith("/uploads/avatars/")

            avatar_get = await client.get(avatar_url)
            assert avatar_get.status_code == 200
            assert avatar_get.content == b"png-data-123"

            # 2. Avatar upload with explicit CDN URL
            settings.S3_PUBLIC_BASE_URL = "https://cdn.example.com"
            avatar_cdn_resp = await client.post(
                "/api/v1/users/me/avatar",
                headers=auth,
                files={"file": ("pic.png", b"png-data-456", "image/png")},
            )
            assert avatar_cdn_resp.status_code == 200
            assert avatar_cdn_resp.json()["avatar_url"].startswith("https://cdn.example.com/env-test/public/avatars/")

            # 3. Private study file upload -> download -> delete -> 404
            up_resp = await client.post(
                "/api/v1/users/me/files?subject=os",
                headers=auth,
                files={"file": ("locks.pdf", b"%PDF-1.4 sample", "application/pdf")},
            )
            assert up_resp.status_code == 200
            file_id = up_resp.json()["id"]

            dl_resp = await client.get(f"/api/v1/users/me/files/{file_id}/download", headers=auth)
            assert dl_resp.status_code == 200
            assert dl_resp.content == b"%PDF-1.4 sample"
            assert "attachment" in dl_resp.headers.get("content-disposition", "").lower()

            del_resp = await client.delete(f"/api/v1/users/me/files/{file_id}", headers=auth)
            assert del_resp.status_code == 204
            assert not any("locks.pdf" in key for _, key in fake_s3.objects)

            dl_after_del = await client.get(f"/api/v1/users/me/files/{file_id}/download", headers=auth)
            assert dl_after_del.status_code == 404
    finally:
        settings.STORAGE_BACKEND = old_backend
        settings.S3_BUCKET = old_bucket
        settings.S3_PREFIX = old_prefix
        settings.S3_PUBLIC_BASE_URL = old_public_url


@pytest.mark.asyncio
async def test_s3_download_missing_object_returns_404(monkeypatch):
    fake_s3 = _InMemoryS3Client()
    monkeypatch.setattr("app.services.upload_service._create_s3_client", lambda: fake_s3)

    settings = get_settings()
    old_backend = settings.STORAGE_BACKEND
    old_bucket = settings.S3_BUCKET
    settings.STORAGE_BACKEND = "s3"
    settings.S3_BUCKET = "bugx-test-bucket"

    try:
        from app.services.upload_service import build_stored_download_response

        with pytest.raises(HTTPException) as exc_info:
            await build_stored_download_response("private/user_files/missing.txt", filename="missing.txt")
        assert exc_info.value.status_code == 404
    finally:
        settings.STORAGE_BACKEND = old_backend
        settings.S3_BUCKET = old_bucket


@pytest.mark.asyncio
async def test_battle_broadcast_uses_redis_when_listeners_exist_and_falls_back(monkeypatch):
    local_calls = []

    async def fake_local_broadcast(battle_id: str, message: dict):
        local_calls.append((battle_id, message))

    monkeypatch.setattr(battle_router.manager, "broadcast", fake_local_broadcast)
    monkeypatch.setattr(battle_router, "IS_TESTING", False)

    published = []

    class FakePubRedis:
        def __init__(self, receivers: int):
            self.receivers = receivers

        async def publish(self, channel: str, payload: str):
            published.append((channel, payload))
            return self.receivers

        async def aclose(self):
            return None

    monkeypatch.setattr(battle_router, "_battle_pub_redis", FakePubRedis(receivers=2))
    monkeypatch.setattr(battle_router, "_battle_pub_redis_url", get_settings().REDIS_URL)

    await battle_router._broadcast_battle_event("battle-1", {"type": "state_update", "score": 10})
    assert len(published) == 1
    assert published[0][0] == "battle_events"
    assert local_calls == []

    # When 0 Redis subscribers are listening, fall back locally
    monkeypatch.setattr(battle_router, "_battle_pub_redis", FakePubRedis(receivers=0))
    await battle_router._broadcast_battle_event("battle-1", {"type": "state_update", "score": 20})
    assert local_calls == [("battle-1", {"type": "state_update", "score": 20})]
