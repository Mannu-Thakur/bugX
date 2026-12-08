import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.controllers.submission_controller import SubmissionController
from app.models.submission import SubmissionStatus
from app.models.user import RoleEnum, User
from app.models.user_stats import UserStats
from app.schemas.submission import SubmissionCreate
from app.services.seeder_service import seed_admin_user


class _ScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


def _build_submission_create_mocks(monkeypatch, is_development: bool):
    settings = SimpleNamespace(is_development=is_development, MAX_SUBMISSIONS_PER_MINUTE=30, MAX_SOURCE_BYTES=65536)
    monkeypatch.setattr("app.controllers.submission_controller.get_settings", lambda: settings)

    async def allow_submit(self, user_id: str, max_requests: int) -> bool:
        return True

    monkeypatch.setattr("app.controllers.submission_controller.RateLimitService.check_submit", allow_submit)

    problem = SimpleNamespace(id=uuid.uuid4(), is_published=True, is_public=True)
    template = SimpleNamespace(problem_id=problem.id, language="python", arg_style="positional")
    submission = SimpleNamespace(
        id=uuid.uuid4(),
        status=SubmissionStatus.PENDING,
        error_message=None,
    )

    session = AsyncMock()
    session.execute = AsyncMock(side_effect=[_ScalarResult(problem), _ScalarResult(template)])

    create_submission = AsyncMock(return_value=submission)
    monkeypatch.setattr("app.controllers.submission_controller.SubmissionRepo.create", create_submission)

    redis_client = AsyncMock()
    redis_client.lpush = AsyncMock(side_effect=ConnectionError("Redis offline"))

    user = SimpleNamespace(id=uuid.uuid4(), username="alice", role=RoleEnum.USER)
    payload = SubmissionCreate(
        problem_id=problem.id,
        language="python",
        source_code="def twoSum(nums, target):\n    return [0, 1]",
        run_samples_only=True,
    )
    return session, redis_client, user, payload, submission


@pytest.mark.asyncio
async def test_submission_create_runs_inline_in_dev_when_redis_unavailable(monkeypatch):
    session, redis_client, user, payload, submission = _build_submission_create_mocks(
        monkeypatch,
        is_development=True,
    )
    scheduled_ids: list[uuid.UUID] = []
    monkeypatch.setattr(
        "app.controllers.submission_controller._schedule_local_submission_execution",
        lambda submission_id: scheduled_ids.append(submission_id),
    )

    result = await SubmissionController.create(session, redis_client, user, payload)

    assert result == {"id": submission.id, "status": SubmissionStatus.PENDING}
    assert scheduled_ids == [submission.id]


@pytest.mark.asyncio
async def test_submission_create_raises_503_outside_dev_when_redis_unavailable(monkeypatch):
    session, redis_client, user, payload, submission = _build_submission_create_mocks(
        monkeypatch,
        is_development=False,
    )

    with pytest.raises(HTTPException) as exc_info:
        await SubmissionController.create(session, redis_client, user, payload)

    assert exc_info.value.status_code == 503
    assert submission.status == SubmissionStatus.RUNTIME_ERROR
    assert session.commit.await_count == 2


@pytest.mark.asyncio
async def test_seed_admin_user_creates_and_remains_idempotent(db):
    settings = SimpleNamespace(
        SEED_ADMIN_EMAIL="admin@bugx.local",
        SEED_ADMIN_USERNAME="admin_seed",
        SEED_ADMIN_PASSWORD="StrongPassword123!",
    )

    await seed_admin_user(db, settings)
    await seed_admin_user(db, settings)
    await db.commit()

    user_count = await db.scalar(
        select(func.count(User.id)).where(User.email == "admin@bugx.local")
    )
    admin = await db.scalar(select(User).where(User.email == "admin@bugx.local"))
    stats = await db.scalar(select(UserStats).where(UserStats.user_id == admin.id))

    assert user_count == 1
    assert admin is not None
    assert admin.role == RoleEnum.ADMIN
    assert stats is not None
