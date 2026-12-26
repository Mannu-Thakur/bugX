import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.mark.asyncio
async def test_health_returns_dependency_statuses(monkeypatch):
    class HealthyRateLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return True

        async def ping(self) -> bool:
            return True

        async def close(self) -> None:
            return None

    async def fake_check_database() -> str:
        return "ok"

    monkeypatch.setattr("app.routers.health._check_database", fake_check_database)

    app = create_app()
    app.state.rate_limit_service = HealthyRateLimiter()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] in {"ok", "degraded"}
    assert body["db"] in {"ok", "error"}
    assert body["redis"] in {"ok", "error"}


@pytest.mark.asyncio
async def test_ip_rate_limit_returns_429_when_exceeded():
    class DenyAllRateLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return False

        async def ping(self) -> bool:
            return True

        async def close(self) -> None:
            return None

    app = create_app()
    app.state.rate_limit_service = DenyAllRateLimiter()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 429
    assert response.json() == {
        "detail": "Too many requests",
        "code": "RATE_LIMIT",
    }


@pytest.mark.asyncio
async def test_health_returns_503_when_redis_ping_false(monkeypatch):
    class UnhealthyRedisLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return True

        async def ping(self) -> bool:
            return False

        async def close(self) -> None:
            return None

    async def fake_check_database() -> str:
        return "ok"

    monkeypatch.setattr("app.routers.health._check_database", fake_check_database)

    app = create_app()
    app.state.rate_limit_service = UnhealthyRedisLimiter()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["db"] == "ok"
    assert body["redis"] == "error"
    assert "judge0" in body


@pytest.mark.asyncio
async def test_health_ok_when_prod_judge0_unconfigured(monkeypatch):
    from types import SimpleNamespace

    class HealthyRateLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return True

        async def ping(self) -> bool:
            return True

        async def close(self) -> None:
            return None

    async def fake_check_database() -> str:
        return "ok"

    fake_settings = SimpleNamespace(
        is_development=False,
        effective_use_local_judge=False,
        has_external_judge0=False,
        USE_LOCAL_JUDGE=False,
        JUDGE0_URL="http://localhost:2358",
        API_V1_PREFIX="/api/v1",
        MAX_REQUESTS_PER_MINUTE_IP=100,
    )

    monkeypatch.setattr("app.routers.health._check_database", fake_check_database)
    monkeypatch.setattr("app.routers.health.get_settings", lambda: fake_settings)

    app = create_app()
    app.state.rate_limit_service = HealthyRateLimiter()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["db"] == "ok"
    assert body["redis"] == "ok"
    assert body["judge0"] == "unconfigured"
