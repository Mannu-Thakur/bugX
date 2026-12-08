# Stability, Lint & Test Suite Fixes (2026-12-07)

**Commit:** `01e7c3a` (`main` → `origin/main`)  
**Scope:** 30 files modified (`+178 / -104` lines) without altering database schemas, REST/WebSocket contracts, or deployment topology.

---

## 1. Backend Fixes

### 1.1 Battle History Scoring Query Crash
- **File:** [scoring_service.py](../../backend/app/services/scoring_service.py)
- **Root Cause:** `ScoringService.persist_battle_history` executed `select(Problem.id, Problem.points).where(Problem.id.in_(problem_uuids))`. Because `Problem.points` in [problem.py](../../backend/app/models/problem.py) is a Python `@property` rather than a SQLAlchemy column or `@hybrid_property`, SQLAlchemy raised `sqlalchemy.exc.ArgumentError` whenever a battle finished.
- **Fix:** Query `Problem.id, Problem.difficulty` (guarded by `if problem_uuids:`) and compute points in Python using `DIFFICULTY_POINTS`.

### 1.2 Backend Test Suite Alignment & Warning Cleanup
- [test_battle.py](../../backend/tests/test_battle.py): Updated `test_battle_lifecycle` to match server-authoritative `BattleUpdateRequest` (removed client-supplied `score`/`solved`/`attempts` from `/battle/{id}/update` payload and set `p0.attempts = 2` in the simulated server callback).
- [test_multi_problem_battle.py](../../backend/tests/test_multi_problem_battle.py): Activated the battle (`status = "active"`, `start_time` set) before calling `/battle/{id}/update`, and updated `test_multi_problem_battle_concede_and_broadcast` to assert that client-supplied `solved`/`score` values cannot spoof server state.
- [test_oauth.py](../../backend/tests/test_oauth.py): Added `effective_backend_url` and `effective_frontend_url` properties on `mock_settings` to match `app/routers/oauth.py` and `app/services/oauth_service.py`.
- [test_health.py](../../backend/tests/test_health.py): Mocked `_check_database` and `app.state.rate_limit_service` in `test_health_returns_dependency_statuses` so the unit test runs reliably without live Docker Postgres/Redis containers.
- [test_stress_and_performance.py](../../backend/tests/test_stress_and_performance.py): Assigned `mock_session.add = MagicMock()` on mocked `AsyncSession` instances so synchronous `session.add(...)` calls do not emit `RuntimeWarning: coroutine 'AsyncMockMixin._execute_mock_call' was never awaited`.

---

## 2. Infrastructure & Dependency Hygiene

- [docker-compose.yml](../../docker-compose.yml): Added `EMBEDDED_WORKERS: "false"` to the `api` and `worker` service environments so multi-container Docker Compose runs use only the dedicated `worker` and `import-worker` containers rather than launching duplicate embedded workers inside `api` (single-service Render deployments keep `EMBEDDED_WORKERS: "true"` via `render.yaml`).
- [requirements.txt](../../backend/requirements.txt): Added `aiosqlite` so `pytest` runs out of the box with the in-memory SQLite async test fixture in `tests/conftest.py`.

---

## 3. Frontend Fixes

### 3.1 Relative WebSocket URL Resolution
- **Files:** [env.ts](../../frontend/src/shared/config/env.ts), [battleSocket.ts](../../frontend/src/features/battle/services/battleSocket.ts), [SettingsModal.tsx](../../frontend/src/shared/ui/layout/SettingsModal.tsx)
- **Root Cause:** When `VITE_API_URL=/api/v1` (the default in `frontend/.env` and `docker-compose.yml`), stripping `https?://` and taking the first `/` segment yielded an empty host (`ws:///api/v1/...`).
- **Fix:** Added `ENV.getWsUrl(path)` in `env.ts` to derive `ws(s)://${window.location.host}${basePath}${path}` when `ENV.API_URL` is relative, and `ws(s)://${parsed.host}${basePath}${path}` when `ENV.API_URL` is absolute (Render/LAN). Updated both `BattleSocketService` and `SettingsModal` to use `ENV.getWsUrl(...)`.

### 3.2 React Hooks & StrictMode Correctness
- [InterviewScreen.tsx](../../frontend/src/features/interview/screens/InterviewScreen.tsx): Moved `sessionRef` and its `useEffect` above `if (!session) return null;` to satisfy `react-hooks/rules-of-hooks`, and replaced `any` with `InterviewReport` and `unknown`.
- [useSpeechRecognition.ts](../../frontend/src/features/interview/useSpeechRecognition.ts) & [AnswerInput.tsx](../../frontend/src/features/interview/components/AnswerInput.tsx): Added an optional `onFinalTranscript` callback to `useSpeechRecognition` and removed the `useEffect` in `AnswerInput` that called `resetTranscript()` inside a `setAnswerText` updater function (fixing React 19 StrictMode double-appends and `react-hooks/set-state-in-effect`).
- [InterviewTimer.tsx](../../frontend/src/features/interview/components/InterviewTimer.tsx): Removed `setSeconds(0)` inside `useEffect` and moved `onTick` out of the `setSeconds` updater into an `onTickRef` invoked by the `setInterval` callback, deriving `displaySeconds = isActive ? seconds : 0`.
- [XContext.tsx](../../frontend/src/features/x/XContext.tsx): Added `conversationsRef` and `activeConversationIdRef` to keep `[problemSlug]` effect reads fresh without triggering dependency loops, and annotated intentional state-sync effects while preserving `_coach_:` namespace isolation.

### 3.3 Type Safety & ESLint Cleanup
- **Regex & Control Characters:**
  - [EditProfileModal.tsx](../../frontend/src/features/auth/ui/EditProfileModal.tsx), [ConnectedPlatforms.tsx](../../frontend/src/features/profile/ui/ConnectedPlatforms.tsx): Removed unnecessary `\?` escape inside `[?#]`.
  - [XMessageList.tsx](../../frontend/src/features/x/XMessageList.tsx): Replaced `\x00M\x00` math placeholder with Unicode Private Use sentinel `\uE000M\uE000` to eliminate `no-control-regex` errors.
- **Type Annotations (`no-explicit-any` → concrete/unknown types):**
  - [BattleProblemPanel.tsx](../../frontend/src/features/battle/components/BattleProblemPanel.tsx) (`User | null`), [BattleArenaPage.tsx](../../frontend/src/features/battle/pages/BattleArenaPage.tsx) (`sample_test_cases` item shape), [InterviewModal.tsx](../../frontend/src/features/interview/InterviewModal.tsx) (`unknown` catch), [CodeEditor.tsx](../../frontend/src/features/problems/components/CodeEditor.tsx) (`Parameters<OnMount>[0]` and inferred selection event), [ResumePreviewPage.tsx](../../frontend/src/features/resume/ResumePreviewPage.tsx) (`unknown` catch).
- **Dead Assignments, Unused Parameters, Dependencies & Empty Catches:**
  - [useInterviewAI.ts](../../frontend/src/features/interview/useInterviewAI.ts), [ProblemDetailPage.tsx](../../frontend/src/features/problems/ProblemDetailPage.tsx), [useXChat.ts](../../frontend/src/features/x/useXChat.ts): Removed unused initial variable assignments (`no-useless-assignment`).
  - [AlgorithmVisualizer.tsx](../../frontend/src/features/problems/components/AlgorithmVisualizer.tsx): Removed unused `_compact` parameters on `renderStackCanvas`, `renderQueueCanvas`, `renderFibCanvas`, and replaced the stale `exhaustive-deps` suppression with a targeted `set-state-in-effect` comment on `initLLSimulation`.
  - [SplitPane.tsx](../../frontend/src/features/problems/components/SplitPane.tsx): Added missing `id` dependency to the drag-listener `useEffect`.
  - [api.ts](../../frontend/src/shared/lib/api.ts): Cleaned up unused `catch (e)` bindings and documented the unload `catch` block.

---

## 4. Verification Summary

| Check | Result | Notes |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **Pass** | Exit code `0` |
| `npm run lint` (`eslint .`) | **Pass** | `0` errors, `0` warnings (down from 31 errors, 3 warnings) |
| `npm run build` (`tsc -b && vite build`) | **Pass** | Built in `2.95s` |
| `pytest` (targeted fixed files) | **16 passed** | `test_battle.py`, `test_multi_problem_battle.py`, `test_oauth.py`, `test_health.py`, `test_stress_and_performance.py` |
| `pytest` (full suite) | **161 passed, 3 failed** | Remaining 3 failures are host Windows `javac.exe` 30s compile timeouts (`test_local_executor_java`, `test_end_to_end_java_debug_mode`, `test_end_to_end_java_node_serialization`) |

---

## 5. Remaining Non-Blocking Follow-Ups

- Point host `JAVA_HOME`/`PATH` to a direct JDK `bin/` (instead of `Oracle\Java\javapath`) or run Java execution via Docker/Judge0 if local Java tests are needed on Windows.
- Keep `backend/docker-compose.yml` synchronized with the root `docker-compose.yml` or deprecate the duplicate file.
- Consider pinning production dependency versions in `backend/requirements.txt` and updating `caniuse-lite` (`npx update-browserslist-db@latest`) in `frontend/`.
