from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import hash_password
from app.main import create_app
from app.models.user import RoleEnum, User
from app.models.user_stats import UserStats
from app.routers import problems as problems_router
from app.services.leaderboard_service import LeaderboardService


@pytest.mark.asyncio
async def test_leaderboard_breaks_score_ties_deterministically(db):
    user_b = User(
        email="zeta@example.com",
        username="zeta_user",
        password_hash=hash_password("Password123!"),
        role=RoleEnum.USER,
        is_active=True,
    )
    user_a = User(
        email="alpha@example.com",
        username="alpha_user",
        password_hash=hash_password("Password123!"),
        role=RoleEnum.USER,
        is_active=True,
    )
    db.add_all([user_b, user_a])
    await db.flush()
    db.add_all([
        UserStats(user_id=user_b.id, total_score=0, total_solved=0),
        UserStats(user_id=user_a.id, total_score=0, total_solved=0),
    ])
    await db.commit()

    redis_stub = AsyncMock()
    redis_stub.get = AsyncMock(return_value=None)
    redis_stub.set = AsyncMock(return_value=True)
    service = LeaderboardService(redis_stub)

    rows = await service.get_all_time_leaderboard(db, limit=10)

    assert [row["username"] for row in rows] == ["alpha_user", "zeta_user"]
    assert [row["rank"] for row in rows] == [1, 2]


@pytest.mark.asyncio
async def test_online_users_reports_exact_zero_when_idle():
    class AllowAllRateLimiter:
        async def check_ip(self, ip_address: str, max_requests: int) -> bool:
            return True

        async def close(self) -> None:
            return None

    app = create_app()
    app.state.rate_limit_service = AllowAllRateLimiter()
    app.state.active_users = {}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/stats/online-users")

    assert response.status_code == 200
    assert response.json() == {"online_users": 0}


def test_dynamic_fallback_problem_stub_removed():
    assert not hasattr(problems_router, "create_dynamic_fallback_problem")
