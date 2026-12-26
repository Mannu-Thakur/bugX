"""Tests for Run (2 normal + 2 hidden) and Submit (2 normal + 15 hidden edge) test suites."""
import uuid
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.controllers.problem_controller import ProblemController
from app.controllers.submission_controller import SubmissionController
from app.models.problem import DifficultyEnum, Problem
from app.models.problem_template import ArgStyleEnum, ProblemTemplate
from app.models.submission import Submission, SubmissionStatus
from app.models.submission_result import SubmissionResult
from app.models.test_case import TestCase as ProblemTestCase
from app.models.user import User
from app.services.google_importer import GoogleImporter
from app.services.judge_service import JudgeService
from app.services.parsers.gfg_parser import GFGParser
from app.services.parsers.leetcode_parser import LeetCodeParser
from app.services.seed_test_cases import SEED_TEST_CASE_SUITES
from app.services.seeder_service import BASE_SEED_PROBLEMS, seed_problems, sync_seed_test_cases


def _make_fake_judge(output_by_stdin: dict[str, dict]):
    client = AsyncMock()

    async def execute(*, language, source_code, stdin, time_limit_ms, memory_limit_kb, client=None):
        if stdin in output_by_stdin:
            return output_by_stdin[stdin]
        return {"status": {"id": 3, "description": "Accepted"}, "stdout": "0", "stderr": "", "time": "0.01", "memory": 100}

    client.execute = AsyncMock(side_effect=execute)
    return client


async def _create_user_and_problem(db):
    user = User(
        id=uuid.uuid4(),
        email=f"{uuid.uuid4().hex}@example.com",
        username=f"u_{uuid.uuid4().hex[:8]}",
        password_hash="hashed",
        is_active=True,
    )
    db.add(user)

    cases = []
    for idx in range(17):
        cases.append(ProblemTestCase(
            id=uuid.uuid4(),
            input=str(idx),
            expected_output=str(idx * 10),
            is_sample=(idx < 2),
            include_in_run=(idx < 4),
            order_index=idx,
            weight=1,
        ))

    problem = Problem(
        id=uuid.uuid4(),
        slug=f"edge-suite-{uuid.uuid4().hex[:8]}",
        title="Edge Suite Test",
        description="Test problem",
        difficulty=DifficultyEnum.EASY,
        time_limit_ms=2000,
        memory_limit_kb=262144,
        score_base=3,
        is_published=True,
        is_public=True,
        templates=[
            ProblemTemplate(
                language="python",
                template_code="def solve(x: int) -> int:\n    pass",
                function_name="solve",
                arg_style=ArgStyleEnum.single,
            )
        ],
        test_cases=cases,
    )
    db.add(problem)
    await db.commit()
    return user, problem


@pytest.mark.asyncio
async def test_run_executes_two_normal_and_two_hidden_without_leaking(db):
    user, problem = await _create_user_and_problem(db)

    # Problem detail exposes ONLY the 2 normal sample test cases
    detail = await ProblemController(db).get_problem(problem.slug, user)
    assert len(detail["sample_test_cases"]) == 2
    assert all(tc.is_sample for tc in detail["sample_test_cases"])

    sub = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=True,
    )
    db.add(sub)
    await db.commit()

    outputs = {
        str(i): {"status": {"id": 3, "description": "Accepted"}, "stdout": str(i * 10), "stderr": "", "time": "0.01", "memory": 128}
        for i in range(17)
    }
    await JudgeService(_make_fake_judge(outputs)).run(db, sub.id)
    await db.commit()

    await db.refresh(sub)
    assert sub.status == SubmissionStatus.SAMPLE_PASSED
    assert sub.passed_count == 4
    assert sub.total_count == 4

    results = await SubmissionController.get_results(db, sub.id, user)
    assert len(results) == 4
    assert [r["is_sample"] for r in results] == [True, True, False, False]
    # Normal cases reveal I/O
    assert results[0]["test_case_input"] == "0"
    assert results[1]["test_case_input"] == "1"
    # Hidden Run cases NEVER reveal I/O
    for r in results[2:]:
        assert r["test_case_input"] is None
        assert r["expected_output"] is None
        assert r["stdout"] is None
        assert r["stderr"] is None


@pytest.mark.asyncio
async def test_run_does_not_leak_hidden_runtime_stderr_in_error_message(db):
    user, problem = await _create_user_and_problem(db)
    sub = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=True,
    )
    db.add(sub)
    await db.commit()

    outputs = {
        "0": {"status": {"id": 3, "description": "Accepted"}, "stdout": "0", "stderr": "", "time": "0.01", "memory": 100},
        "1": {"status": {"id": 3, "description": "Accepted"}, "stdout": "10", "stderr": "", "time": "0.01", "memory": 100},
        "2": {"status": {"id": 11, "description": "Runtime Error"}, "stdout": "", "stderr": "ZeroDivisionError: secret_hidden_input=2", "time": "0.01", "memory": 100},
        "3": {"status": {"id": 3, "description": "Accepted"}, "stdout": "30", "stderr": "", "time": "0.01", "memory": 100},
    }
    await JudgeService(_make_fake_judge(outputs)).run(db, sub.id)
    await db.commit()

    await db.refresh(sub)
    assert sub.status == SubmissionStatus.RUNTIME_ERROR
    assert sub.error_message is None  # Must not leak hidden case stderr

    results = await SubmissionController.get_results(db, sub.id, user)
    assert len(results) == 4
    assert results[2]["passed"] is False
    assert results[2]["is_sample"] is False
    assert results[2]["is_first_failing_hidden"] is True
    assert results[2]["stderr"] is None


@pytest.mark.asyncio
async def test_submit_enforces_all_15_hidden_edge_cases(db):
    user, problem = await _create_user_and_problem(db)

    # Passes 2 normal + 2 hidden Run cases (4/4), fails the 17th submit-only hidden edge case
    outputs = {
        str(i): {"status": {"id": 3, "description": "Accepted"}, "stdout": str(i * 10), "stderr": "", "time": "0.01", "memory": 128}
        for i in range(17)
    }
    outputs["16"] = {"status": {"id": 3, "description": "Accepted"}, "stdout": "WRONG", "stderr": "", "time": "0.01", "memory": 128}

    sub_fail = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=False,
    )
    db.add(sub_fail)
    await db.commit()

    await JudgeService(_make_fake_judge(outputs)).run(db, sub_fail.id)
    await db.commit()
    await db.refresh(sub_fail)

    assert sub_fail.status == SubmissionStatus.WRONG_ANSWER
    assert sub_fail.passed_count == 16
    assert sub_fail.total_count == 17

    results_fail = await SubmissionController.get_results(db, sub_fail.id, user)
    assert len(results_fail) == 17
    assert sum(1 for r in results_fail if r["is_sample"]) == 2
    assert sum(1 for r in results_fail if not r["is_sample"]) == 15
    assert results_fail[16]["is_first_failing_hidden"] is True
    assert results_fail[16]["test_case_input"] is None

    # Now all 17 pass -> ACCEPTED
    outputs["16"]["stdout"] = "160"
    sub_pass = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=False,
    )
    db.add(sub_pass)
    await db.commit()

    await JudgeService(_make_fake_judge(outputs)).run(db, sub_pass.id)
    await db.commit()
    await db.refresh(sub_pass)

    assert sub_pass.status == SubmissionStatus.ACCEPTED
    assert sub_pass.passed_count == 17
    assert sub_pass.total_count == 17


@pytest.mark.asyncio
async def test_seed_problems_creates_2_normal_2_run_hidden_and_15_total_hidden(db):
    await seed_problems(db)
    await db.commit()

    res = await db.execute(select(Problem).options(selectinload(Problem.test_cases)))
    problems = res.scalars().all()
    assert len(problems) == len(BASE_SEED_PROBLEMS)

    for p in problems:
        samples = [tc for tc in p.test_cases if tc.is_sample]
        hidden = [tc for tc in p.test_cases if not tc.is_sample]
        run_cases = [tc for tc in p.test_cases if tc.is_sample or tc.include_in_run]
        assert len(samples) == 2, f"{p.slug} expected 2 samples"
        assert len(hidden) == 15, f"{p.slug} expected 15 hidden edge cases"
        assert len(run_cases) == 4, f"{p.slug} expected 4 run cases"
        assert len(p.test_cases) == 17, f"{p.slug} expected 17 total cases"


@pytest.mark.asyncio
async def test_sync_seed_test_cases_preserves_ids_and_is_idempotent(db):
    # Create legacy two-sum with only 4 test cases (1 sample + 3 hidden)
    user = User(
        id=uuid.uuid4(),
        email="legacy@example.com",
        username="legacy_user",
        password_hash="hashed",
        is_active=True,
    )
    db.add(user)

    tc0 = ProblemTestCase(id=uuid.uuid4(), input="[[2, 7, 11, 15], 9]", expected_output="[0, 1]", is_sample=True, include_in_run=False, order_index=0, weight=1)
    tc1 = ProblemTestCase(id=uuid.uuid4(), input="[[3, 2, 4], 6]", expected_output="[1, 2]", is_sample=False, include_in_run=False, order_index=1, weight=1)
    tc2 = ProblemTestCase(id=uuid.uuid4(), input="[[3, 3], 6]", expected_output="[0, 1]", is_sample=False, include_in_run=False, order_index=2, weight=1)
    tc3 = ProblemTestCase(id=uuid.uuid4(), input="[[1, 5, 8, 3], 11]", expected_output="[2, 3]", is_sample=False, include_in_run=False, order_index=3, weight=1)
    original_ids = {0: tc0.id, 1: tc1.id, 2: tc2.id, 3: tc3.id}

    prob = Problem(
        id=uuid.uuid4(),
        slug="two-sum",
        title="Two Sum",
        description="Two sum",
        difficulty=DifficultyEnum.EASY,
        is_published=True,
        test_cases=[tc0, tc1, tc2, tc3],
    )
    db.add(prob)
    await db.flush()

    old_sub = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=prob.id,
        language="python",
        source_code="pass",
        status=SubmissionStatus.ACCEPTED,
        passed_count=4,
        total_count=4,
        run_samples_only=False,
    )
    db.add(old_sub)
    await db.flush()
    db.add(SubmissionResult(
        id=uuid.uuid4(),
        submission_id=old_sub.id,
        test_case_id=tc1.id,
        passed=True,
        runtime_ms=10,
        memory_kb=0,
    ))
    await db.commit()

    # Run sync twice to verify upgrade + idempotency
    await sync_seed_test_cases(db)
    await db.commit()
    await sync_seed_test_cases(db)
    await db.commit()

    res = await db.execute(select(Problem).where(Problem.slug == "two-sum").options(selectinload(Problem.test_cases)))
    updated = res.scalar_one()
    by_idx = {tc.order_index: tc for tc in updated.test_cases}
    assert len(by_idx) == 17
    for idx, orig_id in original_ids.items():
        assert by_idx[idx].id == orig_id
    assert sum(1 for tc in updated.test_cases if tc.is_sample) == 2
    assert sum(1 for tc in updated.test_cases if not tc.is_sample and tc.include_in_run) == 2
    assert sum(1 for tc in updated.test_cases if not tc.is_sample) == 15


@pytest.mark.asyncio
async def test_curated_google_problems_have_2_plus_15_suites(db):
    for slug in ("fruit-into-baskets", "decode-string", "license-key-formatting", "unique-email-addresses"):
        prob = await GoogleImporter._import_curated_problem(db, slug)
        assert prob is not None
        assert len(prob.test_cases) == 17
        assert sum(1 for tc in prob.test_cases if tc.is_sample) == 2
        assert sum(1 for tc in prob.test_cases if not tc.is_sample) == 15
        assert sum(1 for tc in prob.test_cases if tc.is_sample or tc.include_in_run) == 4


def test_external_parsers_mark_hidden_run_cases():
    lc_dto = LeetCodeParser.parse_question_data("sample-lc", {
        "title": "Sample LC",
        "difficulty": "Easy",
        "content": "<p><strong>Output:</strong> 2</p><p><strong>Output:</strong> 4</p>",
        "exampleTestcases": "1\n2",
        "codeSnippets": [{"lang": "Python3", "langSlug": "python3", "code": "class Solution:\n    def f(self, x: int) -> int:\n        pass"}],
        "topicTags": [],
    })
    assert sum(1 for tc in lc_dto["test_cases"] if tc["is_sample"]) == 2
    assert sum(1 for tc in lc_dto["test_cases"] if not tc["is_sample"] and tc["include_in_run"]) == 2

    gfg_dto = GFGParser.parse_question_data("sample-gfg", {
        "problem_name": "Sample GFG",
        "problem_level_text": "Easy",
        "problem_question": "<pre>Input: x = 1\nOutput: 2</pre><pre>Input: x = 2\nOutput: 4</pre>",
        "tags": {"topic_tags": [], "company_tags": []},
        "extra": {"initial_user_func": {"python3": {"user_code": "class Solution:\n    def f(self, x):\n        pass"}}},
    })
    assert sum(1 for tc in gfg_dto["test_cases"] if tc["is_sample"]) == 2
    assert sum(1 for tc in gfg_dto["test_cases"] if not tc["is_sample"] and tc["include_in_run"]) == 2


def test_seed_suites_structure_and_uniqueness():
    assert len(SEED_TEST_CASE_SUITES) == 21
    for slug, cases in SEED_TEST_CASE_SUITES.items():
        assert len(cases) == 17, slug
        assert len({c["input"] for c in cases}) == 17, f"duplicate input in {slug}"
        assert sum(1 for c in cases if c["is_sample"]) == 2, slug
        assert sum(1 for c in cases if not c["is_sample"] and c["include_in_run"]) == 2, slug
        assert sum(1 for c in cases if not c["is_sample"]) == 15, slug


@pytest.mark.asyncio
async def test_judge_status_priority_and_no_hidden_stderr_leak(db):
    user, problem = await _create_user_and_problem(db)
    sub = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=True,
    )
    db.add(sub)
    await db.commit()

    # Case 0 (sample): TLE with stderr; Case 2 (hidden): RUNTIME_ERROR with secret stderr.
    # Verdict must upgrade TLE -> RUNTIME_ERROR without keeping TLE message or leaking hidden stderr.
    outputs = {
        "0": {"status": {"id": 5, "description": "Time Limit Exceeded"}, "stdout": "", "stderr": "sample timeout", "time": "2.0", "memory": 100},
        "1": {"status": {"id": 3, "description": "Accepted"}, "stdout": "10", "stderr": "", "time": "0.01", "memory": 100},
        "2": {"status": {"id": 11, "description": "Runtime Error"}, "stdout": "", "stderr": "secret_hidden_crash", "time": "0.01", "memory": 100},
        "3": {"status": {"id": 3, "description": "Accepted"}, "stdout": "30", "stderr": "", "time": "0.01", "memory": 100},
    }
    await JudgeService(_make_fake_judge(outputs)).run(db, sub.id)
    await db.commit()
    await db.refresh(sub)

    assert sub.status == SubmissionStatus.RUNTIME_ERROR
    assert sub.error_message is None

    # Now case 3 hits COMPILE_ERROR -> verdict upgrades to COMPILE_ERROR and exposes compile error
    sub2 = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        language="python",
        source_code="def solve(x):\n    return x * 10",
        status=SubmissionStatus.RUNNING,
        run_samples_only=True,
    )
    db.add(sub2)
    await db.commit()
    outputs["3"] = {"status": {"id": 6, "description": "Compilation Error"}, "stdout": "", "stderr": "SyntaxError: invalid syntax", "time": "0.0", "memory": 0}
    await JudgeService(_make_fake_judge(outputs)).run(db, sub2.id)
    await db.commit()
    await db.refresh(sub2)

    assert sub2.status == SubmissionStatus.COMPILE_ERROR
    assert sub2.error_message == "SyntaxError: invalid syntax"


@pytest.mark.asyncio
async def test_startup_ensure_helpers_use_nested_savepoints():
    from contextlib import asynccontextmanager
    from app.main import _ensure_battle_columns, _ensure_problem_columns, _ensure_test_case_columns

    nested_calls = 0

    class FakeConn:
        async def run_sync(self, fn):
            # Return non-empty existing columns missing the target columns
            name = getattr(fn, "__name__", "")
            if name == "existing_battle_cols":
                return {"id"}
            if name == "existing_battle_player_cols":
                return {"id"}
            if name == "existing_submission_cols":
                return {"id"}
            if name == "existing_cols":
                return {"id"}
            return None

        @asynccontextmanager
        async def begin_nested(self):
            nonlocal nested_calls
            nested_calls += 1
            yield

        async def execute(self, stmt):
            raise RuntimeError("duplicate column race")

    conn = FakeConn()
    await _ensure_battle_columns(conn)
    await _ensure_problem_columns(conn)
    await _ensure_test_case_columns(conn)
    # 3 battle/submission ALTERs + 2 problem ALTERs + 1 UserFile create + 1 test_cases ALTER
    assert nested_calls == 7
