import ipaddress
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

logger = logging.getLogger(__name__)

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text

from app.core.config import get_settings
from app.core.exceptions import (
    AppException,
    app_exception_handler,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.routers.health import router as health_router
from app.services.rate_limit_service import RateLimitService
from app.services.upload_service import (
    build_stored_download_response,
    is_s3_storage,
    safe_filename,
    storage_root,
)
import app.models


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.rate_limit_service = RateLimitService(settings.REDIS_URL)

        # Auto-create tables and auto-seed the database if empty on startup
        try:
            from app.core.database import AsyncSessionLocal, Base, USING_SQLITE_FALLBACK, engine
            from app.services.seeder_service import seed_admin_user, seed_problems

            async with engine.begin() as conn:
                if USING_SQLITE_FALLBACK:
                    await conn.run_sync(Base.metadata.create_all)
                await _ensure_user_profile_columns(conn)
                await _ensure_battle_columns(conn)
                await _ensure_problem_columns(conn)
                await _ensure_test_case_columns(conn)

            # Seed base problems and default admin (if configured)
            async with AsyncSessionLocal() as session:
                await seed_problems(session)
                await seed_admin_user(session, settings)
                await session.commit()
        except Exception as e:
            logger.exception("Startup database initialization error: %s", e)

        # Start redis pub/sub listener for battle events
        import asyncio
        from app.routers.battle import start_redis_listener
        redis_listener_task = asyncio.create_task(start_redis_listener(settings.REDIS_URL))

        # Embedded workers for single-service deployments
        worker_tasks = []
        sub_worker = None
        imp_worker = None
        if getattr(settings, "EMBEDDED_WORKERS", True):
            try:
                from app.workers.submission_worker import SubmissionWorker
                from app.workers.import_worker import ImportWorker
                sub_worker = SubmissionWorker()
                imp_worker = ImportWorker()
                worker_tasks.append(asyncio.create_task(sub_worker.run()))
                worker_tasks.append(asyncio.create_task(imp_worker.run()))
                logger.info("Embedded submission and import workers started successfully.")
            except Exception as w_err:
                logger.warning(f"Could not start embedded workers: {w_err}")

        yield

        # Shutdown workers and redis listener
        if sub_worker:
            sub_worker.stop()
        if imp_worker:
            imp_worker.stop()
        for wt in worker_tasks:
            wt.cancel()
        if worker_tasks:
            try:
                await asyncio.gather(*worker_tasks, return_exceptions=True)
            except Exception:
                pass

        redis_listener_task.cancel()
        try:
            await redis_listener_task
        except asyncio.CancelledError:
            pass

        from app.routers.battle import close_battle_publisher
        await close_battle_publisher()
        await app.state.rate_limit_service.close()

    app = FastAPI(
        title="bugX API",
        description="bugX Backend API",
        version="1.0.0",
        lifespan=lifespan,
    )

    if is_s3_storage():
        @app.get("/uploads/avatars/{filename}", include_in_schema=False)
        async def serve_s3_avatar(filename: str):
            safe = safe_filename(filename)
            return await build_stored_download_response(
                f"public/avatars/{safe}",
                cache_control="public, max-age=86400",
            )
    else:
        public_uploads = storage_root() / "public"
        public_uploads.mkdir(parents=True, exist_ok=True)
        app.mount("/uploads", StaticFiles(directory=public_uploads), name="uploads")

    app.add_exception_handler(AppException, app_exception_handler)
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    @app.middleware("http")
    async def ip_rate_limit_middleware(request: Request, call_next):
        client_ip = _client_ip(request)
        rate_limiter = getattr(request.app.state, "rate_limit_service", None)
        if rate_limiter is None:
            rate_limiter = RateLimitService(settings.REDIS_URL)
            request.app.state.rate_limit_service = rate_limiter

        # Track active users in real-time
        import time
        now = time.time()
        app = request.app
        if not hasattr(app.state, "active_users"):
            app.state.active_users = {}
        session_id = request.headers.get("x-session-id")
        if session_id:
            app.state.active_users[session_id] = now
        app.state.active_users = {
            sid: t for sid, t in app.state.active_users.items()
            if now - t <= 30
        }

        allowed = await rate_limiter.check_ip(
            client_ip,
            settings.MAX_REQUESTS_PER_MINUTE_IP,
        )
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests", "code": "RATE_LIMIT"},
            )

        return await call_next(request)

    # Added after @app.middleware("http") so CORSMiddleware is outermost and handles CORS on all responses
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    from app.routers.auth import router as auth_router
    from app.routers.oauth import router as oauth_router
    from app.routers.users import router as users_router
    from app.routers.submissions import router as submissions_router
    from app.routers.leaderboard import router as leaderboard_router
    from app.routers.problems import router as problems_router
    from app.routers.battle import router as battle_router
    from app.routers.daily import router as daily_router
    from app.routers.companies import router as companies_router
    from app.routers.topics import router as topics_router
    from app.routers.stats import router as stats_router
    from app.routers.resume import router as resume_router

    app.include_router(
        health_router,
        prefix=settings.API_V1_PREFIX,
        tags=["health"],
    )
    app.include_router(
        auth_router,
        prefix=f"{settings.API_V1_PREFIX}/auth",
        tags=["auth"],
    )
    app.include_router(
        oauth_router,
        prefix=f"{settings.API_V1_PREFIX}/auth",
        tags=["auth"],
    )
    app.include_router(
        users_router,
        prefix=f"{settings.API_V1_PREFIX}/users",
        tags=["users"],
    )
    app.include_router(
        submissions_router,
        prefix=f"{settings.API_V1_PREFIX}",
    )
    app.include_router(
        problems_router,
        prefix=f"{settings.API_V1_PREFIX}/problems",
        tags=["problems"],
    )
    app.include_router(
        companies_router,
        prefix=f"{settings.API_V1_PREFIX}/companies",
        tags=["companies"],
    )
    app.include_router(
        topics_router,
        prefix=f"{settings.API_V1_PREFIX}/topics",
        tags=["topics"],
    )
    app.include_router(
        stats_router,
        prefix=f"{settings.API_V1_PREFIX}/stats",
        tags=["stats"],
    )
    app.include_router(
        leaderboard_router,
        prefix=f"{settings.API_V1_PREFIX}/leaderboard",
        tags=["leaderboard"],
    )
    app.include_router(
        battle_router,
        prefix=f"{settings.API_V1_PREFIX}/battle",
        tags=["battle"],
    )
    app.include_router(
        daily_router,
        prefix=settings.API_V1_PREFIX,
        tags=["daily"],
    )
    app.include_router(
        resume_router,
        prefix=f"{settings.API_V1_PREFIX}/resume",
        tags=["resume"],
    )

    return app


async def _ensure_user_profile_columns(conn) -> None:
    required_columns = {
        "leetcode_url": "VARCHAR(512)",
        "github_url": "VARCHAR(512)",
        "linkedin_url": "VARCHAR(512)",
        "portfolio_url": "VARCHAR(512)",
        "oauth_provider": "VARCHAR(50)",
        "oauth_id": "VARCHAR(255)",
        "full_name": "VARCHAR(255)",
        "bio": "TEXT",
        "location": "VARCHAR(255)",
    }

    def existing_user_columns(sync_conn) -> tuple[dict[str, dict], str]:
        try:
            cols = {column["name"]: column for column in inspect(sync_conn).get_columns("users")}
            return cols, sync_conn.dialect.name
        except Exception:
            # Table doesn't exist yet; create_all will handle it
            return {}, sync_conn.dialect.name

    existing, dialect_name = await conn.run_sync(existing_user_columns)
    for column_name, column_type in required_columns.items():
        if existing and column_name not in existing:
            try:
                async with conn.begin_nested():
                    await conn.execute(text(f"ALTER TABLE users ADD COLUMN {column_name} {column_type}"))
            except Exception:
                # Column may have been added by a concurrent worker; safe to ignore
                pass

    # Ensure password_hash is nullable on PostgreSQL without aborting the outer transaction on errors
    pw_col = existing.get("password_hash")
    if dialect_name == "postgresql" and pw_col is not None and not pw_col.get("nullable", True):
        try:
            async with conn.begin_nested():
                await conn.execute(text("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL"))
        except Exception:
            pass


async def _ensure_battle_columns(conn) -> None:
    # 1. Alter battles table to add problem_id
    def existing_battle_cols(sync_conn) -> set[str]:
        try:
            return {column["name"] for column in inspect(sync_conn).get_columns("battles")}
        except Exception:
            return set()

    battle_existing = await conn.run_sync(existing_battle_cols)
    if "problem_id" not in battle_existing and battle_existing:
        try:
            async with conn.begin_nested():
                await conn.execute(text("ALTER TABLE battles ADD COLUMN problem_id UUID"))
        except Exception:
            pass

    def existing_battle_player_cols(sync_conn) -> set[str]:
        try:
            return {column["name"] for column in inspect(sync_conn).get_columns("battle_players")}
        except Exception:
            return set()

    battle_player_existing = await conn.run_sync(existing_battle_player_cols)
    if "forfeited" not in battle_player_existing and battle_player_existing:
        try:
            async with conn.begin_nested():
                await conn.execute(
                    text("ALTER TABLE battle_players ADD COLUMN forfeited BOOLEAN NOT NULL DEFAULT FALSE")
                )
        except Exception:
            pass

    # 2. Alter submissions table to add battle_id
    def existing_submission_cols(sync_conn) -> set[str]:
        try:
            return {column["name"] for column in inspect(sync_conn).get_columns("submissions")}
        except Exception:
            return set()

    sub_existing = await conn.run_sync(existing_submission_cols)
    if "battle_id" not in sub_existing and sub_existing:
        try:
            async with conn.begin_nested():
                await conn.execute(text("ALTER TABLE submissions ADD COLUMN battle_id UUID"))
        except Exception:
            pass


async def _ensure_problem_columns(conn) -> None:
    """Auto-add comparison_mode and hints columns to problems table if missing, and ensure user_files table."""
    def existing_cols(sync_conn) -> set[str]:
        try:
            return {column["name"] for column in inspect(sync_conn).get_columns("problems")}
        except Exception:
            return set()

    existing = await conn.run_sync(existing_cols)
    if existing:
        if "comparison_mode" not in existing:
            try:
                async with conn.begin_nested():
                    await conn.execute(text("ALTER TABLE problems ADD COLUMN comparison_mode VARCHAR(50) DEFAULT 'strict' NOT NULL"))
            except Exception:
                pass
        if "hints" not in existing:
            try:
                async with conn.begin_nested():
                    await conn.execute(text("ALTER TABLE problems ADD COLUMN hints TEXT"))
            except Exception:
                pass

    # Ensure user_files table exists
    from app.models.user_file import UserFile
    try:
        async with conn.begin_nested():
            await conn.run_sync(lambda sync_conn: UserFile.__table__.create(sync_conn, checkfirst=True))
    except Exception:
        pass


async def _ensure_test_case_columns(conn) -> None:
    """Auto-add include_in_run column to test_cases table if missing."""
    def existing_cols(sync_conn) -> set[str]:
        try:
            return {column["name"] for column in inspect(sync_conn).get_columns("test_cases")}
        except Exception:
            return set()

    existing = await conn.run_sync(existing_cols)
    if existing and "include_in_run" not in existing:
        try:
            async with conn.begin_nested():
                await conn.execute(
                    text("ALTER TABLE test_cases ADD COLUMN include_in_run BOOLEAN NOT NULL DEFAULT FALSE")
                )
        except Exception:
            pass


def _client_ip(request: Request) -> str:
    # Render's public traffic passes through Cloudflare (CF-Connecting-IP).
    # Behind an AWS ALB/ELB (TRUST_PROXY_HEADERS=true), the load balancer appends
    # the real TCP peer IP as the rightmost item of X-Forwarded-For.
    cloudflare_client_ip = request.headers.get("cf-connecting-ip", "").strip()
    if cloudflare_client_ip:
        try:
            return str(ipaddress.ip_address(cloudflare_client_ip))
        except ValueError:
            pass

    if get_settings().TRUST_PROXY_HEADERS:
        forwarded_for = request.headers.get("x-forwarded-for", "").strip()
        if forwarded_for:
            candidates = [part.strip() for part in forwarded_for.split(",") if part.strip()]
            for candidate in reversed(candidates):
                try:
                    return str(ipaddress.ip_address(candidate))
                except ValueError:
                    continue

    if request.client is None:
        return "unknown"

    return request.client.host


app = create_app()
