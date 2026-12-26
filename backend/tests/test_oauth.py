import pytest
from httpx import AsyncClient
from unittest.mock import patch, MagicMock
from app.services.oauth_service import generate_state


@pytest.mark.asyncio
async def test_oauth_dev_mock_flow(client: AsyncClient):
    # Mock settings to be development and ENABLE_MOCK_OAUTH=True
    mock_settings = MagicMock()
    mock_settings.ENV = "development"
    mock_settings.is_development = True
    mock_settings.ENABLE_MOCK_OAUTH = True
    mock_settings.GITHUB_CLIENT_ID = "real-github-client-id"
    mock_settings.GITHUB_CLIENT_SECRET = "real-github-client-secret"
    mock_settings.API_V1_PREFIX = "/api/v1"
    mock_settings.BACKEND_URL = "http://localhost:8000"
    mock_settings.FRONTEND_URL = "http://localhost:5173"
    mock_settings.effective_backend_url = "http://localhost:8000"
    mock_settings.effective_frontend_url = "http://localhost:5173"
    mock_settings.SECRET_KEY = "test-secret-key-32-chars-minimum!"

    with patch("app.services.oauth_service.settings", mock_settings), \
         patch("app.routers.oauth.settings", mock_settings):
        
        # 1. Authorize redirect
        resp = await client.get("/api/v1/auth/oauth/github/authorize", follow_redirects=False)
        assert resp.status_code == 302
        location = resp.headers.get("Location")
        # Should redirect directly to local callback since it's dev + mock enabled
        assert "/api/v1/auth/oauth/github/callback" in location
        assert "code=mock_code_" in location
        assert "state=" in location

        # 2. Callback landing
        from urllib.parse import urlparse, parse_qs
        parsed = urlparse(location)
        q = parse_qs(parsed.query)
        code = q["code"][0]
        state = q["state"][0]

        resp_callback = await client.get(
            f"/api/v1/auth/oauth/github/callback?code={code}&state={state}",
            follow_redirects=False
        )
        assert resp_callback.status_code in [302, 307]
        frontend_redirect = resp_callback.headers.get("Location")
        assert "http://localhost:5173/auth/callback" in frontend_redirect
        assert "token=" in frontend_redirect
        assert "username=" in frontend_redirect


@pytest.mark.asyncio
async def test_oauth_prod_real_flow(client: AsyncClient):
    # Mock settings to be production and ENABLE_MOCK_OAUTH=False
    mock_settings = MagicMock()
    mock_settings.ENV = "production"
    mock_settings.is_development = False
    mock_settings.ENABLE_MOCK_OAUTH = False
    mock_settings.GITHUB_CLIENT_ID = "real-github-client-id"
    mock_settings.GITHUB_CLIENT_SECRET = "real-github-client-secret"
    mock_settings.API_V1_PREFIX = "/api/v1"
    mock_settings.BACKEND_URL = "http://localhost:8000"
    mock_settings.FRONTEND_URL = "http://localhost:5173"
    mock_settings.effective_backend_url = "http://localhost:8000"
    mock_settings.effective_frontend_url = "http://localhost:5173"
    mock_settings.SECRET_KEY = "test-secret-key-32-chars-minimum!"

    with patch("app.services.oauth_service.settings", mock_settings), \
         patch("app.routers.oauth.settings", mock_settings):
        
        resp = await client.get("/api/v1/auth/oauth/github/authorize", follow_redirects=False)
        assert resp.status_code == 302
        location = resp.headers.get("Location")
        # Should redirect to real github.com oauth page
        assert "github.com/login/oauth/authorize" in location
        assert "client_id=real-github-client-id" in location
        assert "redirect_uri=" in location


@pytest.mark.asyncio
async def test_oauth_prod_rejects_mock_code(client: AsyncClient):
    # Mock settings to be production and ENABLE_MOCK_OAUTH=False
    mock_settings = MagicMock()
    mock_settings.ENV = "production"
    mock_settings.is_development = False
    mock_settings.ENABLE_MOCK_OAUTH = False
    mock_settings.GITHUB_CLIENT_ID = "real-github-client-id"
    mock_settings.GITHUB_CLIENT_SECRET = "real-github-client-secret"
    mock_settings.API_V1_PREFIX = "/api/v1"
    mock_settings.BACKEND_URL = "http://localhost:8000"
    mock_settings.FRONTEND_URL = "http://localhost:5173"
    mock_settings.effective_backend_url = "http://localhost:8000"
    mock_settings.effective_frontend_url = "http://localhost:5173"
    mock_settings.SECRET_KEY = "test-secret-key-32-chars-minimum!"

    with patch("app.services.oauth_service.settings", mock_settings), \
         patch("app.routers.oauth.settings", mock_settings):
        
        state = generate_state()
        
        with patch("app.services.oauth_service._exchange_code", side_effect=Exception("Attempted real code exchange")) as mock_exchange:
            resp = await client.get(
                f"/api/v1/auth/oauth/github/callback?code=mock_code_1234&state={state}",
                follow_redirects=False
            )
            mock_exchange.assert_called_once_with("github", "mock_code_1234")
            assert resp.status_code in [302, 307]
            location = resp.headers.get("Location")
            assert "error=" in location


def test_settings_startup_validation():
    from app.core.config import get_settings
    # Clear settings lru cache before loading new settings envs
    get_settings.cache_clear()
    
    with patch.dict("os.environ", {
        "ENV": "production",
        "ENABLE_MOCK_OAUTH": "true",
        "SECRET_KEY": "test-secret-key-32-chars-minimum!"
    }):
        with pytest.raises(ValueError, match="ENABLE_MOCK_OAUTH must be disabled outside development"):
            get_settings()
            
    # Clear again to ensure clean state for other parts
    get_settings.cache_clear()


def test_effective_urls_strip_trailing_slash():
    from app.core.config import Settings

    s = Settings(
        FRONTEND_URL="https://bugx.vercel.app/",
        BACKEND_URL="https://bugx-api.onrender.com///",
        CORS_ORIGINS="https://bugx.vercel.app/, http://localhost:5173/ , ,",
        LAN_HOST="",
    )
    assert s.effective_frontend_url == "https://bugx.vercel.app"
    assert s.effective_backend_url == "https://bugx-api.onrender.com"
    assert s.cors_origins == ["https://bugx.vercel.app", "http://localhost:5173"]


def test_build_async_connect_args_for_transaction_pooler():
    from app.core.database import _build_async_connect_args

    pooler = _build_async_connect_args(
        "postgresql+asyncpg://user:pass@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?ssl=require"
    )
    assert pooler["timeout"] == 10
    assert pooler["statement_cache_size"] == 0
    assert pooler["prepared_statement_cache_size"] == 0
    assert pooler["prepared_statement_name_func"]() == ""

    direct = _build_async_connect_args(
        "postgresql+asyncpg://user:pass@db.example.supabase.co:5432/postgres"
    )
    assert direct == {"timeout": 10}


def test_production_settings_judge0_and_alembic_derivation():
    from app.core.config import Settings, get_settings

    # Unset ALEMBIC_DATABASE_URL derives from non-localhost DATABASE_URL and rewrites ssl -> sslmode
    s = Settings(
        ENV="production",
        SECRET_KEY="x" * 40,
        DATABASE_URL="postgresql+asyncpg://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?ssl=require",
        ALEMBIC_DATABASE_URL="",
        REDIS_URL="rediss://default:p@redis.example.com:6379",
        JUDGE0_URL="http://localhost:2358",
        USE_LOCAL_JUDGE=False,
        ALLOW_LOCAL_JUDGE_IN_PRODUCTION=False,
        RATE_LIMIT_FAIL_OPEN=False,
        ENABLE_MOCK_OAUTH=False,
    )
    assert s.ALEMBIC_DATABASE_URL.startswith("postgresql+psycopg2://")
    assert "sslmode=require" in s.ALEMBIC_DATABASE_URL
    assert not s.has_external_judge0
    assert not s.effective_use_local_judge

    # Production boots cleanly with unconfigured Judge0 (degraded judge instead of crash loop)
    get_settings.cache_clear()
    with patch.dict("os.environ", {
        "ENV": "production",
        "SECRET_KEY": "x" * 40,
        "REDIS_URL": "rediss://default:p@redis.example.com:6379",
        "JUDGE0_URL": "http://localhost:2358",
        "USE_LOCAL_JUDGE": "false",
        "ALLOW_LOCAL_JUDGE_IN_PRODUCTION": "false",
        "RATE_LIMIT_FAIL_OPEN": "false",
        "ENABLE_MOCK_OAUTH": "false",
    }, clear=False):
        loaded = get_settings()
        assert not loaded.has_external_judge0
        assert not loaded.effective_use_local_judge

    # USE_LOCAL_JUDGE=true outside dev still requires explicit opt-in flag
    get_settings.cache_clear()
    with patch.dict("os.environ", {
        "ENV": "production",
        "SECRET_KEY": "x" * 40,
        "REDIS_URL": "rediss://default:p@redis.example.com:6379",
        "USE_LOCAL_JUDGE": "true",
        "ALLOW_LOCAL_JUDGE_IN_PRODUCTION": "false",
        "RATE_LIMIT_FAIL_OPEN": "false",
        "ENABLE_MOCK_OAUTH": "false",
    }, clear=False):
        with pytest.raises(ValueError, match="ALLOW_LOCAL_JUDGE_IN_PRODUCTION"):
            get_settings()

    # With explicit opt-in flag, effective_use_local_judge is True
    get_settings.cache_clear()
    with patch.dict("os.environ", {
        "ENV": "production",
        "SECRET_KEY": "x" * 40,
        "REDIS_URL": "rediss://default:p@redis.example.com:6379",
        "USE_LOCAL_JUDGE": "true",
        "ALLOW_LOCAL_JUDGE_IN_PRODUCTION": "true",
        "RATE_LIMIT_FAIL_OPEN": "false",
        "ENABLE_MOCK_OAUTH": "false",
    }, clear=False):
        loaded = get_settings()
        assert loaded.effective_use_local_judge

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_oauth_rejects_deactivated_user(client: AsyncClient, db):
    from app.models.user import RoleEnum, User

    deactivated = User(
        email="deactivated-oauth@example.com",
        username="deactivated_oauth",
        password_hash=None,
        role=RoleEnum.USER,
        oauth_provider="github",
        oauth_id="gh-deactivated-1",
        is_active=False,
    )
    db.add(deactivated)
    await db.commit()

    mock_settings = MagicMock()
    mock_settings.ENV = "production"
    mock_settings.is_development = False
    mock_settings.ENABLE_MOCK_OAUTH = False
    mock_settings.GITHUB_CLIENT_ID = "real-github-client-id"
    mock_settings.GITHUB_CLIENT_SECRET = "real-github-client-secret"
    mock_settings.API_V1_PREFIX = "/api/v1"
    mock_settings.effective_backend_url = "https://bugx-api.onrender.com"
    mock_settings.effective_frontend_url = "https://bugx.vercel.app"
    mock_settings.SECRET_KEY = "test-secret-key-32-chars-minimum!"

    profile = {
        "email": "deactivated-oauth@example.com",
        "name": "deactivated_oauth",
        "picture": None,
        "provider_id": "gh-deactivated-1",
    }

    with patch("app.services.oauth_service.settings", mock_settings), \
         patch("app.routers.oauth.settings", mock_settings), \
         patch("app.services.oauth_service._exchange_code", return_value="fake-token"), \
         patch("app.services.oauth_service._fetch_user_profile", return_value=profile):
        state = generate_state()
        resp = await client.get(
            f"/api/v1/auth/oauth/github/callback?code=valid_code&state={state}",
            follow_redirects=False,
        )
        assert resp.status_code in [302, 307]
        location = resp.headers.get("Location")
        assert "error=" in location
        assert "token=" not in location
        assert "deactivated" in location.lower()


@pytest.mark.asyncio
async def test_import_job_manager_redis_cooldown():
    from app.services.import_job_manager import ImportJobManager

    ImportJobManager._redis_backoff_until = 0.0
    ImportJobManager._redis_unavailable_logged = False
    mock_redis = MagicMock()
    mock_redis.brpop.side_effect = ConnectionError("redis down")

    async def _noop():
        return None

    mock_redis.aclose = _noop

    with patch("app.services.import_job_manager.IS_TESTING", False), \
         patch.object(ImportJobManager, "_get_redis", return_value=mock_redis) as mock_get:
        assert await ImportJobManager.dequeue_import(timeout=1) is None
        assert await ImportJobManager.dequeue_import(timeout=1) is None
        # Second call during cooldown skips Redis immediately
        assert mock_get.call_count == 1

    ImportJobManager._redis_backoff_until = 0.0
    ImportJobManager._redis_unavailable_logged = False
