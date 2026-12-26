import logging
from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlparse, urlsplit, urlunsplit

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)
_DEFAULT_ALEMBIC_URL = "postgresql+psycopg2://bugx:bugx@localhost:5432/bugx"
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # ── Core ──────────────────────────────────────────────────────────────────
    ENV: str = "development"
    SECRET_KEY: str = "change-me-32-chars-min"

    # ── Database ──────────────────────────────────────────────────────────────
    DATABASE_URL: str = (
        "postgresql+asyncpg://bugx:bugx@localhost:5432/bugx"
    )
    ALEMBIC_DATABASE_URL: str = (
        "postgresql+psycopg2://bugx:bugx@localhost:5432/bugx"
    )

    @staticmethod
    def _fix_db_url(url: str, async_driver: bool) -> str:
        """Normalize scheme and RDS/Supabase SSL query parameter for asyncpg vs psycopg2."""
        url = (url or "").strip().strip('"\'')
        if url.startswith("postgres://"):
            scheme = "postgresql+asyncpg://" if async_driver else "postgresql+psycopg2://"
            url = scheme + url[len("postgres://"):]
        elif url.startswith("postgresql://"):
            scheme = "postgresql+asyncpg://" if async_driver else "postgresql+psycopg2://"
            url = scheme + url[len("postgresql://"):]
        elif async_driver and url.startswith("postgresql+psycopg2://"):
            url = "postgresql+asyncpg://" + url[len("postgresql+psycopg2://"):]
        elif not async_driver and url.startswith("postgresql+asyncpg://"):
            url = "postgresql+psycopg2://" + url[len("postgresql+asyncpg://"):]

        if async_driver and "sslmode=" in url:
            parts = urlsplit(url)
            query = parse_qsl(parts.query, keep_blank_values=True)
            rewritten_query: list[tuple[str, str]] = []
            has_ssl = any(k == "ssl" for k, _ in query)
            for k, v in query:
                if k == "sslmode":
                    if not has_ssl:
                        ssl_val = "disable" if v.lower() == "disable" else "require"
                        rewritten_query.append(("ssl", ssl_val))
                        has_ssl = True
                else:
                    rewritten_query.append((k, v))
            url = urlunsplit(
                (parts.scheme, parts.netloc, parts.path, urlencode(rewritten_query), parts.fragment)
            )
        elif not async_driver and "ssl=" in url:
            parts = urlsplit(url)
            query = parse_qsl(parts.query, keep_blank_values=True)
            rewritten_query = []
            has_sslmode = any(k == "sslmode" for k, _ in query)
            for k, v in query:
                if k == "ssl":
                    if not has_sslmode:
                        sslmode_val = "disable" if v.lower() in {"disable", "false", "0"} else "require"
                        rewritten_query.append(("sslmode", sslmode_val))
                        has_sslmode = True
                else:
                    rewritten_query.append((k, v))
            url = urlunsplit(
                (parts.scheme, parts.netloc, parts.path, urlencode(rewritten_query), parts.fragment)
            )
        return url

    @staticmethod
    def _fix_redis_url(url: str) -> str:
        """Sanitize REDIS_URL to ensure proper scheme and strip extraneous quotes or prefixes."""
        if not url:
            return "redis://localhost:6379/0"
        url = url.strip().strip('"\'')
        if url.startswith("REDIS_URL="):
            url = url.split("=", 1)[1].strip().strip('"\'')
        if not (url.startswith("redis://") or url.startswith("rediss://") or url.startswith("unix://")):
            if url.startswith("https://"):
                url = "rediss://" + url[len("https://"):]
            elif url.startswith("http://"):
                url = "redis://" + url[len("http://"):]
            else:
                url = f"rediss://{url}"
        return url

    @model_validator(mode="after")
    def fix_database_urls(self) -> "Settings":
        self.DATABASE_URL = self._fix_db_url(self.DATABASE_URL, async_driver=True)
        raw_alembic = (self.ALEMBIC_DATABASE_URL or "").strip().strip('"\'')
        normalized_alembic = self._fix_db_url(raw_alembic, async_driver=False) if raw_alembic else ""
        if (
            (not normalized_alembic or normalized_alembic == _DEFAULT_ALEMBIC_URL)
            and self.DATABASE_URL.startswith("postgresql")
        ):
            db_host = urlparse(self.DATABASE_URL).hostname
            if db_host and db_host not in _LOCAL_HOSTS:
                normalized_alembic = self._fix_db_url(self.DATABASE_URL, async_driver=False)
        self.ALEMBIC_DATABASE_URL = normalized_alembic or _DEFAULT_ALEMBIC_URL
        self.REDIS_URL = self._fix_redis_url(self.REDIS_URL)
        return self


    REDIS_URL: str = "redis://localhost:6379/0"

    # ── Code Execution ────────────────────────────────────────────────────────
    JUDGE0_URL: str = "http://localhost:2358"
    USE_LOCAL_JUDGE: bool = True
    # Explicit opt-in for running the hardened local executor outside development
    # when no external Judge0 server is provisioned (not a kernel/VM sandbox).
    ALLOW_LOCAL_JUDGE_IN_PRODUCTION: bool = False

    # ── API ───────────────────────────────────────────────────────────────────
    CORS_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5174,http://127.0.0.1:5174"
    )
    API_V1_PREFIX: str = "/api/v1"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440

    # ── OAuth Providers ───────────────────────────────────────────────────────
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    LINKEDIN_CLIENT_ID: str = ""
    LINKEDIN_CLIENT_SECRET: str = ""
    # Dev-only convenience bypass — MUST be false in production
    ENABLE_MOCK_OAUTH: bool = False

    # ── URLs ──────────────────────────────────────────────────────────────────
    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_URL: str = "http://localhost:8000"

    # ── LAN Deployment ────────────────────────────────────────────────────────
    # Set to the host machine's LAN IP (e.g. 192.168.1.25) to allow other
    # devices on the same Wi-Fi to access the application.
    # The start-lan.ps1 script sets this automatically.
    LAN_HOST: str = ""

    # ── AI / LLM ──────────────────────────────────────────────────────────────
    OPENROUTER_API_KEY: str = ""

    # ── Seed Admin ────────────────────────────────────────────────────────────
    SEED_ADMIN_EMAIL: str = ""
    SEED_ADMIN_USERNAME: str = ""
    SEED_ADMIN_PASSWORD: str = ""

    # ── Rate Limiting ─────────────────────────────────────────────────────────
    MAX_SUBMISSIONS_PER_MINUTE: int = 10
    MAX_REQUESTS_PER_MINUTE_IP: int = 100
    # When True, rate limiter allows requests through if Redis is unreachable.
    # Set to False in production for strict enforcement.
    RATE_LIMIT_FAIL_OPEN: bool = True

    # ── Upload Limits & Storage ──────────────────────────────────────────────
    MAX_SOURCE_BYTES: int = 65536
    MAX_AVATAR_BYTES: int = 5 * 1024 * 1024
    MAX_UPLOAD_BYTES: int = 25 * 1024 * 1024
    STORAGE_DIR: str = "storage"
    STORAGE_BACKEND: str = "local"  # "local" or "s3"
    S3_BUCKET: str = ""
    AWS_REGION: str = "us-east-1"
    S3_PUBLIC_BASE_URL: str = ""
    S3_ENDPOINT_URL: str = ""
    S3_PREFIX: str = ""

    # ── Database Pool & Proxy ─────────────────────────────────────────────────
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10
    TRUST_PROXY_HEADERS: bool = False

    # ── Worker ────────────────────────────────────────────────────────────────
    RECLAIM_ALL_RUNNING_ON_START: bool = False
    EMBEDDED_WORKERS: bool = True

    # ── Problem Import ────────────────────────────────────────────────────────
    IMPORT_CACHE_TTL: int = 3600
    IMPORT_FAILURE_THRESHOLD: int = 3
    IMPORT_COOLDOWN_PERIOD: int = 30

    # ── Email / SMTP ──────────────────────────────────────────────────────────
    # Supports any standard SMTP server (Gmail, Outlook, Zoho, SendGrid, AWS SES …)
    #
    # Gmail (App Password) example:
    #   SMTP_HOST=smtp.gmail.com  SMTP_PORT=587  SMTP_TLS=true  SMTP_SSL=false
    #   SMTP_USER=you@gmail.com   SMTP_PASSWORD=<16-char app password>
    #
    # SendGrid SMTP relay example:
    #   SMTP_HOST=smtp.sendgrid.net  SMTP_PORT=587  SMTP_USER=apikey
    #   SMTP_PASSWORD=<SendGrid API key>
    #
    # Leave blank to run without email (OTP shown in server logs + API response in dev).
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    # "Display Name <address@example.com>" — defaults to SMTP_USER when blank
    SMTP_FROM: str = ""
    # STARTTLS (recommended for port 587)
    SMTP_TLS: bool = True
    # Direct SSL (for port 465) — mutually exclusive with SMTP_TLS
    SMTP_SSL: bool = False

    # ── Computed Properties ───────────────────────────────────────────────────
    @property
    def is_development(self) -> bool:
        return self.ENV.lower() == "development"

    @property
    def smtp_configured(self) -> bool:
        """True when all mandatory SMTP fields are present."""
        return bool(self.SMTP_HOST and self.SMTP_USER and self.SMTP_PASSWORD)

    @property
    def cors_origins(self) -> list[str]:
        origins = [
            o.strip().rstrip("/")
            for o in self.CORS_ORIGINS.split(",")
            if o.strip().rstrip("/")
        ]
        # Dynamically add LAN origins when LAN_HOST is configured so that
        # browsers on the college Wi-Fi are not rejected by CORS.
        if self.LAN_HOST:
            lan_origins = [
                f"http://{self.LAN_HOST}",          # port 80 / Nginx (future)
                f"http://{self.LAN_HOST}:5174",     # Vite frontend (Docker host port)
                f"http://{self.LAN_HOST}:5173",     # Vite frontend (direct)
                f"http://{self.LAN_HOST}:8000",     # Backend direct (WebSocket)
            ]
            for o in lan_origins:
                if o not in origins:
                    origins.append(o)
        return origins

    @property
    def effective_frontend_url(self) -> str:
        """Returns the LAN-accessible frontend URL when LAN_HOST is set,
        otherwise falls back to the configured FRONTEND_URL.
        Used by OAuth callbacks to redirect to the correct origin."""
        if self.LAN_HOST:
            return f"http://{self.LAN_HOST}:5174"
        return self.FRONTEND_URL.rstrip("/")

    @property
    def effective_backend_url(self) -> str:
        """Returns the LAN-accessible backend URL when LAN_HOST is set,
        otherwise falls back to the configured BACKEND_URL.
        Used to build OAuth redirect URIs."""
        if self.LAN_HOST:
            return f"http://{self.LAN_HOST}:8000"
        return self.BACKEND_URL.rstrip("/")


    @property
    def has_external_judge0(self) -> bool:
        """True when JUDGE0_URL points to a non-localhost host."""
        judge_host = urlparse((self.JUDGE0_URL or "").strip()).hostname
        return bool(judge_host and judge_host not in _LOCAL_HOSTS)

    @property
    def effective_use_local_judge(self) -> bool:
        """True when code execution should use the local subprocess executor."""
        if self.is_development:
            return self.USE_LOCAL_JUDGE
        return self.USE_LOCAL_JUDGE and self.ALLOW_LOCAL_JUDGE_IN_PRODUCTION


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    storage_backend = settings.STORAGE_BACKEND.strip().lower()
    if storage_backend not in {"local", "s3"}:
        raise ValueError("STORAGE_BACKEND must be either 'local' or 's3'.")
    if storage_backend == "s3" and not settings.S3_BUCKET.strip():
        raise ValueError("S3_BUCKET must be configured when STORAGE_BACKEND=s3.")
    if not settings.is_development and len(settings.SECRET_KEY.strip()) < 32:
        raise ValueError("SECRET_KEY must be set to at least 32 characters in production.")
    if not settings.is_development and settings.ENABLE_MOCK_OAUTH:
        raise ValueError("ENABLE_MOCK_OAUTH must be disabled outside development.")
    if (
        not settings.is_development
        and settings.USE_LOCAL_JUDGE
        and not settings.ALLOW_LOCAL_JUDGE_IN_PRODUCTION
    ):
        raise ValueError(
            "USE_LOCAL_JUDGE must be disabled outside development unless "
            "ALLOW_LOCAL_JUDGE_IN_PRODUCTION=true is explicitly set."
        )
    if not settings.is_development and settings.RATE_LIMIT_FAIL_OPEN:
        raise ValueError(
            "RATE_LIMIT_FAIL_OPEN must be False outside development for strict enforcement."
        )
    if not settings.is_development:
        redis_host = urlparse(settings.REDIS_URL).hostname
        if not redis_host or redis_host in _LOCAL_HOSTS:
            raise ValueError("REDIS_URL must point to a reachable production Redis service.")
        if not settings.effective_use_local_judge and not settings.has_external_judge0:
            logger.warning(
                "JUDGE0_URL is unset or points to localhost in production; API will boot with "
                "code execution unconfigured. Set JUDGE0_URL to an external Judge0 service, or "
                "explicitly set USE_LOCAL_JUDGE=true and ALLOW_LOCAL_JUDGE_IN_PRODUCTION=true."
            )
    return settings
