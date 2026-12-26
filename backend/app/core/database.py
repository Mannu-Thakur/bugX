from collections.abc import AsyncGenerator
from pathlib import Path
import logging
import socket
import sys
import os
import time

logger = logging.getLogger(__name__)

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


settings = get_settings()

def is_postgres_reachable(db_url: str) -> bool:
    try:
        parsed_url = make_url(db_url)
        host = parsed_url.host or "localhost"
        port = parsed_url.port or 5432
    except Exception:
        return False
        
    try:
        with socket.create_connection((host, port), timeout=0.8):
            return True
    except Exception:
        return False


def wait_for_postgres(db_url: str, timeout: float = 15.0) -> bool:
    start_time = time.time()
    while time.time() - start_time < timeout:
        if is_postgres_reachable(db_url):
            return True
        time.sleep(1.0)
    return False


FALLBACK_DB_PATH = Path(__file__).resolve().parents[2] / "sqlite_fallback.db"
FALLBACK_DB_URL = f"sqlite+aiosqlite:///{FALLBACK_DB_PATH.as_posix()}"
USING_SQLITE_FALLBACK = False

# Detect if we are running in unit tests (e.g. pytest)
IS_TESTING = (
    "pytest" in sys.modules
    or os.getenv("TESTING") == "1"
    or "PYTEST_CURRENT_TEST" in os.environ
)
IS_ALEMBIC = "alembic" in " ".join(sys.argv).lower()

if IS_TESTING or IS_ALEMBIC:
    db_url = settings.DATABASE_URL
    logger.info("[Database] Testing or migration environment detected; using configured database.")
elif settings.DATABASE_URL.startswith("postgresql") and wait_for_postgres(
    settings.DATABASE_URL,
    timeout=2.0 if settings.is_development else 15.0,
):
    db_url = settings.DATABASE_URL
    logger.info("[Database] PostgreSQL is reachable. Using PostgreSQL.")
elif settings.is_development:
    db_url = FALLBACK_DB_URL
    USING_SQLITE_FALLBACK = True
    logger.warning(
        "[Database] PostgreSQL is unreachable in development mode; falling back to SQLite at %s.",
        FALLBACK_DB_PATH,
    )
else:
    if not settings.DATABASE_URL.startswith("postgresql"):
        raise ValueError("Only PostgreSQL is allowed in production/development runtime.")
    raise ConnectionError("PostgreSQL database is unreachable. Failing fast.")

def _build_async_connect_args(url: str) -> dict:
    """Build asyncpg connect_args, disabling prepared-statement caches on transaction poolers (:6543)."""
    args: dict = {"timeout": 10}
    try:
        parsed_db_url = make_url(url)
        if parsed_db_url.port == 6543:
            # Transaction poolers (e.g. Supabase Supavisor :6543) do not support prepared statements.
            # Both asyncpg's statement_cache_size and SQLAlchemy's prepared_statement_cache_size must be 0.
            args["statement_cache_size"] = 0
            args["prepared_statement_cache_size"] = 0
            args["prepared_statement_name_func"] = lambda: ""
    except Exception:
        pass
    return args


engine_kwargs: dict = {"pool_pre_ping": True}
if "sqlite" in db_url:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = settings.DB_MAX_OVERFLOW
    engine_kwargs["connect_args"] = _build_async_connect_args(db_url)

engine = create_async_engine(db_url, **engine_kwargs)
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    expire_on_commit=False,
    class_=AsyncSession,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
