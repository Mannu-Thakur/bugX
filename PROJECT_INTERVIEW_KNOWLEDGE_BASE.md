# bugX — Project Interview Knowledge Base

> **Purpose:** Give an AI assistant enough grounded context to answer interview questions and follow-ups about this repository without inventing capabilities, implementation details, traffic numbers, or production guarantees.
>
> **Source audit:** 2026-10-19, repository checkout in this workspace. This is a code and configuration review. It does not prove that a hosted deployment is live, healthy, secure, or load-tested.
>
> **How to keep this file trustworthy:** Refresh it after meaningful code or deployment changes. Source code and current configuration take precedence over older planning documents and marketing copy in README.md.

## Instructions for an AI assistant using this file

Use this document as project context, not as permission to make up missing facts.

1. Answer the interview question directly, then explain the mechanism and the relevant trade-off.
2. Preserve the labels **implemented in source**, **configuration-dependent**, **browser-local**, **UI-only**, and **not verified**. A feature in the source is not proof that its external provider or production deployment is working.
3. Do not invent benchmarks, supported-user counts, uptime, latency, test results, customer usage, security certification, or deployment health. No capacity number was measured in this audit.
4. When the source and README or planning docs disagree, use the current source behavior described here and call out the documentation drift if it matters to the answer.
5. If a question asks for a design decision, distinguish a decision recorded in the repository from a reasoned explanation inferred from the implementation. The comparison document and backend overview record some stack rationale; other trade-off explanations here are engineering analysis.
6. If a question asks about an unimplemented or unknown capability, say so plainly, then offer a possible design as a **proposed next step**, not as an existing feature.
7. Be especially careful with code execution, AI provider keys, hidden tests, OAuth, battle integrity, and production configuration. Their source-level boundaries and current limitations are described below.
8. Use repository-relative source pointers when citing evidence. Do not claim a source audit is an end-to-end browser, provider, deployment, security, or load test.

## 1. Project identity and concise explanations

### What bugX is

bugX is a browser-based coding practice and interview-preparation platform. A user can browse a problem catalog, write a solution in a Monaco editor, run sample tests, submit against the full stored test set, track accepted solutions and progress, and use learning and competition features such as algorithm visualizations, mock interviews, and coding battles.

The product combines a React and TypeScript single-page application with a Python FastAPI API, PostgreSQL persistence, Redis-backed rate limits and job queues, background workers, and a Judge0-compatible code execution path. Some AI experiences call model providers directly from the browser using a user's provider key. Resume analysis is a separate backend endpoint that can use a server-side OpenRouter key or a local rule-based fallback.

### 30-second interview answer

> “bugX is a full-stack coding practice platform. The React and TypeScript frontend gives users a problem browser and Monaco coding workspace. The FastAPI backend handles accounts, catalog data, submissions, scoring, profiles, and battles. A submission is stored first, queued through Redis, executed by a worker through Judge0 or the configured local runner, and then recorded with per-test results and progress. I also built learning surfaces such as an algorithm visualizer, AI-assisted coaching and mock interviews, problem importing, analytics, and multiplayer battles. The main engineering trade-off is that the asynchronous architecture is in place, but execution isolation, distributed state, provider configuration, and production capacity need to be treated as deployment concerns rather than assumed guarantees.”

### One-minute interview answer

> “The main workflow is a coding judge. Users browse public problems and see only sample tests. They submit code in a language for which that problem has a stored template. The API validates the account, problem visibility, template, source-size limit, and submit rate limit, persists a PENDING submission, and puts its ID on a Redis list. A worker claims the row by changing PENDING to RUNNING, wraps the function-style solution with a generated input/output harness, runs either sample tests or the full set, compares structured outputs, stores test results, and updates scores and progress. The browser polls the submission endpoint for the terminal state.
>
> “The data model is relational because users, problems, templates, test cases, submissions, per-test results, and progress have clear relationships and uniqueness constraints. PostgreSQL is the runtime database, Redis supports queueing, rate limits, caches, and battle events, and Judge0 is intended to be the isolation boundary for untrusted code. The repository also includes battles, imports from coding platforms, daily challenges, analytics, an algorithm visualizer, a browser-based AI assistant and interview simulator, and resume analysis. The important caveat is that the checked-in Render manifest still selects development settings and local subprocess execution, so the source architecture should not be presented as production-secure until deployment settings and isolation are corrected and verified.”

### Product goal and user problem

- **Users:** learners preparing for coding interviews and people practicing data structures and algorithms.
- **Problem addressed:** a conventional problem list and code editor do not by themselves provide feedback, progress history, structured practice, external problem discovery, or social competition.
- **Product approach:** combine problem practice, automated execution and comparison, progress tracking, visual learning, AI-assisted explanations, and timed battles in one application.
- **What makes the project technically interesting:** async submission processing, a language-independent JSON test contract, generated language harnesses, relational progress and scoring, Redis-backed background work, WebSockets, third-party provider integration, and the gap between local/demo configuration and safe public deployment.

## 2. Capability and maturity map

Status describes this checkout, not a hosted environment.

| Area | Status in this repository | What can be said accurately |
|---|---|---|
| Problem catalog and solve page | Implemented in source | Public listing, search/filter/sort, problem detail, sample tests, language templates, Monaco editor, Run and Submit buttons |
| Code execution | Implemented with two configuration paths | Judge0 client and local subprocess executor exist. The current Render manifest selects local subprocess execution. Local execution is not a safe sandbox for arbitrary public code. |
| Submission queue and worker | Implemented in source | Redis list queue, background worker, conditional PENDING-to-RUNNING update, result persistence, stale RUNNING reclaim when a worker starts |
| Account and roles | Implemented in source | Password registration/login, bearer JWT, USER and ADMIN roles, optional Google/GitHub/LinkedIn OAuth |
| Problem import | Implemented; upstream-dependent | LeetCode and GeeksforGeeks search/import paths, parsers, validation, caches, and background jobs; a Google-prefixed path uses curated mappings and delegates to the importer |
| Scoring and progress | Implemented in source, with documentation drift | Full accepted submissions receive a difficulty-based 3/6/10 score. The current calculation does not use stored score_base or runtime_bonus_max values. |
| Companies and topics | Backend implemented | Catalog APIs and problem filters exist. Do not imply every catalog API has its own dedicated frontend route. |
| Daily challenge | Implemented and feature-gated | Deterministic daily selection from published problems, using the UTC date and current sorted catalog |
| Analytics and profile | Implemented and feature-gated in parts | Profile stats, activity, personal analytics, public-profile API/page, connected platform stats |
| Coding battles | Implemented in source; scaling and integrity limits apply | Authenticated rooms, participant state, WebSockets, submission-backed scoring, history, and Redis Pub/Sub for some events |
| Algorithm visualizer | Implemented in browser | Linked-list reversal, binary search, bubble/merge/quick sort, stack/queue operations, Fibonacci DP; step, play, speed, and input controls |
| X AI assistant and AI Coach | Implemented in browser; provider-key-dependent | Streaming chat, model selection, contextual coach prompts, conversation history in browser storage, and an Apply Code UI action |
| Mock interview simulator | Implemented in browser; provider-key-dependent | Generates questions, evaluates answers, adapts follow-ups, stores sessions locally, and creates a report; this is not a verified hiring assessment |
| Resume analyzer | Implemented; AI configuration-dependent | PDF/text upload to a backend endpoint; OpenRouter analysis if a key is configured, otherwise a heuristic rule engine |
| Coding-profile print/export | Implemented and feature-gated | The resume page can print/save a profile view built from bugX stats and submissions |
| User file uploads | Implemented in source | Authenticated private study-file storage and public avatar files on the application filesystem |
| Forum, friends, notifications, roadmap, collections, similar-problem recommendations | Not evidenced as working product features | Feature-flag names exist, but the corresponding flags are not used by the current frontend source found in this audit |
| Production readiness and scale | Not verified; important release gaps exist | No live deployment, security review, browser end-to-end run, or load benchmark was performed for this document |

### Features that are configuration-dependent

- Google, GitHub, and LinkedIn OAuth need valid provider credentials and matching callback URLs.
- The backend resume analyzer's LLM path needs OPENROUTER_API_KEY or a user key passed to the endpoint. The current resume page does not pass a user key.
- X AI, the AI Coach, mock interviews, and AI battle report cards need a usable provider key and a provider that accepts the browser request. Most of these requests are made from the browser.
- SMTP password reset needs SMTP host, username, and password. Without it, development behavior can expose an OTP in the response and logs.
- Judge0 mode needs a reachable Judge0 server and at least one available Judge0 worker.
- Frontend feature flags are compile-time Vite variables. The default is false. The root Docker Compose file sets only selected flags.
- Redis availability changes queue delivery, rate-limit behavior, logout token revocation, import job status, caches, and cross-process battle event delivery.

### Feature flags present versus used

The frontend defines flags in frontend/src/shared/config/features.ts. In current source, these are referenced by UI:

- DAILY_CHALLENGE
- ANALYTICS
- PUBLIC_PROFILES
- RESUME_EXPORT

The resume flag gates the resume page as a whole, including its upload analyzer and print view. Flags for topic mastery, badges, rating graph, similar problems, collections, roadmaps, company prep, visualizer, forum, friends, community challenges, and notifications are defined but were not found in active UI use. The visualizer route exists independently of the VISUALIZER flag. A defined flag does not prove that a feature is implemented or gated.

## 3. Architecture

### High-level component diagram

~~~mermaid
flowchart LR
  Browser[React and TypeScript SPA]
  API[FastAPI API]
  DB[(PostgreSQL)]
  Redis[(Redis)]
  Worker[Submission and import workers]
  Judge[Judge0-compatible execution]
  Local[Local subprocess runner]
  Providers[External AI providers]
  Scrapers[LeetCode and GFG endpoints]
  Storage[Application filesystem]

  Browser -->|REST and polling| API
  Browser <-->|WebSocket| API
  API <--> DB
  API <--> Redis
  Worker <--> Redis
  Worker <--> DB
  Worker --> Judge
  Worker --> Local
  Browser -->|X and interview provider requests| Providers
  API -->|Resume analysis when configured| Providers
  API --> Scrapers
  API --> Storage
~~~

The diagram shows source-level connections. It does not imply that all integrations are configured in a deployed environment.

### Repository layout

| Path | Responsibility |
|---|---|
| frontend/src/app | Providers, routing, query client |
| frontend/src/features/problems | Problem list/detail, editor, test results, hints, submission history |
| frontend/src/features/x and frontend/src/features/coach | Browser AI panel, model/provider settings, coach prompts |
| frontend/src/features/interview | Mock interview, local session state, questions, evaluations, report |
| frontend/src/features/battle | Battle pages, WebSocket client, timers, result UI |
| frontend/src/features/profile and analytics | User/public profiles, charts, stats |
| frontend/src/features/admin | Problem CRUD/import UI |
| frontend/src/pages/VisualizerPage.tsx | Standalone algorithm visualizer page |
| backend/app/routers | HTTP and WebSocket endpoints |
| backend/app/controllers | Use-case coordination |
| backend/app/services | Auth, judge, wrapper, scoring, imports, resume, analytics, uploads |
| backend/app/repositories | SQL query access |
| backend/app/models and backend/app/schemas | Database entities and Pydantic request/response types |
| backend/app/workers | Submission and problem-import consumers |
| backend/alembic | Database migrations |
| docker-compose.yml and backend/docker-compose.yml | Container topologies |
| render.yaml and frontend/vercel.json | Deployment manifests and frontend rewrites |
| docs | Product requirements and older phased implementation plans |

### Technology stack: what, why, and trade-offs

Recorded rationale is available in docs/comparison/mern-vs-fastapi.md and docs/backend/00-overview.md. For other rows, the “why it fits” column is a reasoned explanation based on the implementation, not a claim that the author recorded that exact decision.

| Technology | How bugX uses it | Why it fits | Trade-off or boundary |
|---|---|---|---|
| React 19 and TypeScript | SPA pages, feature modules, forms, charts, editor controls | Interactive UI with component reuse and typed API-facing structures | Browser behavior and local storage are client-side; this does not replace backend authorization |
| Vite 8 | Frontend development server and production build | Fast SPA development/build and a small deployable frontend | Build-time environment values must be set correctly; Vite development proxies are not production API services |
| React Router 7 | URL routes for problem, profile, battle, admin, interview, visualizer, and other pages | Directly maps product surfaces to routes and supports lazy loading | Some APIs and flags exist without matching product routes or active UI |
| TanStack Query 5 | Server data queries, polling, invalidation | Handles request lifecycle and repeated polling in the frontend | Correct cache invalidation still depends on each feature invalidating the right query keys |
| Monaco Editor | In-browser source editing | Familiar coding-editor UX and language-aware editor controls | Editor support does not mean every problem has a template for every language |
| Tailwind CSS 3 | Utility-based styling and themes | Rapid design iteration and reusable design tokens | UI polish does not establish accessibility or cross-browser test coverage |
| FastAPI and Python | REST/WebSocket API, auth dependencies, validation, OpenAPI docs, services | Recorded reasons: async APIs, automatic OpenAPI docs, rapid development | Async endpoints can still block if they call synchronous work; the local executor does blocking subprocess operations |
| SQLAlchemy 2 async | Runtime ORM, relationships, repository queries | Clear relational models and async DB operations | Async database access does not make external synchronous work or long transactions non-blocking |
| PostgreSQL | Users, problems, test cases, submissions, scores, battles, profiles | Recorded rationale: relational joins, constraints, and transactions for scoring/progress | Database indexes, pool sizes, backups, migrations, and connection limits still need operational tuning |
| asyncpg and psycopg2 | asyncpg for runtime SQLAlchemy; psycopg2 for Alembic migrations | Separate async runtime and sync migration driver | Both DSNs must point at the same database and be configured consistently |
| Alembic | Schema revision history; Docker command applies upgrades | Repeatable schema changes separate from application queries | Startup also contains manual “ensure columns” logic; migration discipline should remain the source of schema truth |
| Redis | Submission/import lists, rate-limit counters, caches, token blocklist, battle Pub/Sub | Simple shared ephemeral coordination for a small application | List queues have no explicit acknowledgement/dead-letter workflow; Redis loss can lose queued work and state |
| Judge0-compatible service | Runs generated submissions in a separate code-execution service when USE_LOCAL_JUDGE is false | Moves untrusted code away from the web API process and offers language runtimes | It is a dependency with its own server, worker pool, database, Redis, capacity, language IDs, and security configuration |
| LocalExecutor | Runs Python, JavaScript, C++, and Java in subprocesses | Convenient local/demo fallback when Judge0 is unavailable or not deployed | Not a safe multi-tenant sandbox; memory limit is not enforced and host/container access is not isolated |
| JSON problem contract and generated wrappers | Parse JSON test input, convert it to function arguments/data structures, call solution, serialize result | Reuses one test-case format across supported language templates | Signature parsing and serializer behavior are custom code and can fail for unsupported types/signatures |
| HTTPX | Backend outbound calls to Judge0, OAuth providers, and platform statistics | Shared async HTTP client library | Third-party rate limits and schema changes remain outside bugX control |
| Redis lists and async workers | Worker processes consume submission_queue and import_queue | Keeps long-running work outside the normal request response path | Popped jobs are not acknowledged; embedded worker defaults and standalone workers can overlap |
| Browser model-provider calls | X and interviews make provider requests from the frontend | BYOK avoids routing every chat through the bugX backend and lets users choose a model | API keys and conversation data are exposed to browser JavaScript and the chosen provider; provider availability/CORS/rates apply |
| OpenRouter | Optional backend resume-analysis LLM and one option in browser X | One API gateway can expose multiple model choices | Requires a valid key, model availability, billing/quota, and safe handling of uploaded resume text |
| pypdf | Extracts text from PDF resumes | Lightweight text extraction without a separate OCR service | Scanned/image-only PDFs are not OCRed and can fail text extraction |
| Docker Compose | Local multi-service setup including PostgreSQL, Redis, API, workers, frontend, Judge0 stack | Reproducible local topology and service names | Compose defaults are development values; Judge0 containers are privileged and local runner settings are not public-production hardening |
| Vercel and Render manifests | Vercel rewrites frontend paths; Render describes an API and database service | Separate static frontend and API hosting | Manifest settings are not proof of a healthy current deployment; render.yaml currently has development and local-judge settings |
| Filesystem storage | Avatar and study-file bytes under backend storage directory | Simple local persistence without a new storage service | Ephemeral deployment disks lose files on redeploy unless a persistent volume is attached; multiple instances do not share local files |

### Why a relational database?

The repository records this reason directly: bugX data has relationships and consistency rules. A user owns submissions and progress; submissions refer to a problem and result rows; a problem owns templates and test cases; unique constraints prevent duplicate per-user progress and duplicate per-submission test results. Score recomputation and first-solve tracking benefit from database transactions and PostgreSQL row locks.

MongoDB could represent this domain, but related entities and aggregate consistency would require additional discipline. The documented stack comparison says PostgreSQL is the more direct fit for the current model and scoring workflow.

### Why use a queue and worker?

Code execution and external imports take longer and can fail independently of a normal API request. The API persists the request and returns a submission or job ID, while a worker consumes the task and the frontend polls for status. This provides a path to control concurrency and keep request handlers from waiting on every full judge operation.

The current implementation is an initial queue design rather than a complete durable job platform. It uses Redis lists with BRPOP; it does not implement explicit acknowledgement, dead-letter queues, retry counts, periodic stale-job scanning, or a transactional outbox.

## 4. Core coding workflow

### From editor to verdict

1. The browser fetches problem detail. The detail response includes problem text, stored language templates, and sample tests. Hidden test input is not part of normal problem detail.
2. A signed-in user chooses a language and code. The page's Run action posts a submission with run_samples_only set to true. Submit posts run_samples_only set to false.
3. The API applies the user submit rate limit, checks source length against MAX_SOURCE_BYTES, confirms the problem is visible to that user, and verifies a matching problem template exists. A battle submission also checks battle state and participant membership.
4. The API creates and commits a PENDING database row, then pushes a JSON submission ID onto the Redis list named submission_queue.
5. A worker blocks on BRPOP. It loads the row and atomically changes PENDING to RUNNING so competing workers do not both claim the same row.
6. JudgeService loads the problem, template, and the relevant ordered test cases. A sample Run selects only sample tests; a full Submit selects all tests.
7. CodeWrapperService generates a language-specific harness using the stored function name, argument style, and parsed solution signature. Inputs and outputs are serialized as JSON. The wrapper includes special conversions for linked-list and tree-like node structures in supported languages.
8. Judge0Client executes the wrapped code. When USE_LOCAL_JUDGE is true, the same client calls LocalExecutor instead of HTTP Judge0.
9. JudgeService stores one SubmissionResult per test case, captures output/error/runtime/memory fields, compares the output, and writes a terminal status.
10. For a full accepted submit, ScoringService assigns the difficulty score, updates per-user progress and aggregate stats, recomputes totals, updates acceptance rate, and invalidates leaderboard cache keys.
11. The browser polls the submission endpoint and then requests result rows. The owner can see sample details and currently the first failing hidden case details; other hidden test values are withheld.

### Submission statuses

| Status | Meaning in the current implementation |
|---|---|
| PENDING | Row saved and waiting for a worker |
| RUNNING | A worker claimed it |
| SAMPLE_PASSED | All selected sample tests passed; this is not a full accepted solve and does not earn score |
| ACCEPTED | A full non-sample-only run passed every test |
| WRONG_ANSWER | Code executed but at least one output did not compare equal |
| TIME_LIMIT | Judge reports timeout |
| COMPILE_ERROR | Compilation or recognized syntax/indentation error |
| RUNTIME_ERROR | Runtime/judge/wrapper/internal execution error |
| MEMORY_LIMIT | Judge status or message was mapped to memory limit; reliability depends on runner response |

### Input/output and comparison

- Stored test input and expected output are text fields, normally JSON strings for wrapper-style problems.
- OutputCompareService first attempts JSON parsing. It performs recursive type-aware comparison for structures and a floating-point comparison with relative and absolute tolerance of 1e-5.
- Lists are order-sensitive in strict mode. An order_agnostic comparison mode sorts nested values; legacy slug keywords also enable order-agnostic comparison for certain problem names.
- If JSON parsing fails, comparison falls back to stripped text equality.
- The judge computes passed_count and passed_weight. Scoring still requires ACCEPTED and a full pass; weights do not currently create partial credit.
- A mismatch in the test data, function signature, output representation, or custom comparator can look like a wrong answer even if the algorithm is sound. Admin-authored test cases and templates are part of judge correctness.

### What languages are supported?

The frontend language selector and Judge0 client contain Python, JavaScript, C++, and Java support. LocalExecutor also contains branches for these four. The precise language set for a problem is narrower: submission validation requires a stored ProblemTemplate for that problem/language pair. Imported and custom problems may not have every template.

The old requirements and phase docs say only Python and JavaScript; current code and templates also support C++ and Java. This is documentation drift.

### Scoring behavior: use the source, not the old plan

The current scoring implementation returns fixed scores based on difficulty:

- EASY: 3
- MEDIUM: 6
- HARD: 10

It returns zero unless status is ACCEPTED, all test weight passed, and total weight is nonzero. Sample-only runs are skipped by the scoring worker. There is no partial credit.

The database and API schemas still carry score_base and runtime_bonus_max fields, and older docs mention base score plus runtime bonus. Current ScoringService.calculate_score does not receive or use those values. Problem response schemas also normalize the displayed score_base by difficulty. Do not claim runtime bonuses or configurable per-problem score bases are currently used by the full submission scorer.

Battle scoring is a distinct calculation. Accepted battle submissions can earn the problem's fixed difficulty points plus a time-left bonus, reduced by an attempt penalty. The battle result is not the same as the normal practice score.

### Important Run-button correction

The backend submission schema accepts problem ID, language, source code, run_samples_only, and optional battle ID. It does not accept arbitrary custom test input. The visible custom case text area in TestCasePanel.tsx currently manages local component state and labels the input as for local Run, but the ProblemDetailPage Run handler posts only run_samples_only=true. The server therefore runs stored sample cases. Do not claim the current editor sends user-entered custom input to a local code runner unless that behavior is implemented later.

### Judging and queue failure behavior

- If Redis accepts a submission ID, a worker must consume it. If the worker is down, the row remains queued or pending.
- If Redis enqueue fails at API submission time, the controller schedules an in-process background asyncio task as a fallback. This returns quickly, but the task is not durable and is lost if that API process exits.
- If the worker dies after taking a job, Redis has no explicit acknowledgement or retry record. A RUNNING row older than 10 minutes is reset and requeued when a worker starts; this reclaim runs at worker startup, not as a periodic loop.
- The worker resets result rows before judging so a reclaimed run does not duplicate per-test records. It conditionally claims PENDING submissions to reduce duplicate execution.
- Full test cases are submitted using asyncio.gather in the judge service, so a single large test set can fan out to many concurrent executions. This can increase pressure on Judge0 or the local runner.
- In the root and backend Compose configurations, Redis has no configured persistence volume. A Redis restart can lose queue items and transient state.
- The source includes both embedded workers in the API lifecycle and standalone worker services. EMBEDDED_WORKERS defaults true and Compose does not consistently turn it off while also starting a standalone worker; operators should choose and document one mode.

## 5. Accounts, roles, profiles, and files

### Password and token flow

- Registration accepts email, username, and password. Username is 3–50 characters and limited to letters, digits, underscore, and hyphen. Password must be at least 8 characters and contain at least one letter and one digit.
- Passwords are hashed with bcrypt. Login accepts an email or username in the request's email field.
- Auth uses signed HS256 JWT access tokens. There is no refresh-token flow.
- The token lifetime differs by path: registration uses the configured default (1440 minutes unless changed); password login uses two hours when remember is false and 30 days when remember is true.
- The frontend stores a remembered token in localStorage and a non-remembered token in sessionStorage.
- Logout attempts to put the token into a Redis blocklist until expiry. If Redis is unavailable, logout is best effort and the token remains usable until expiration.
- Protected endpoints reload the user from the database and check active status. ADMIN checks compare the user's database role.

### OAuth

The source supports Google, GitHub, and LinkedIn authorization-code flows. The code creates an HMAC-signed state value with a timestamp/nonce and checks a 10-minute expiry. Provider credentials and registered callback URLs are configuration requirements. A missing provider secret results in a configuration error.

The current callback redirects to the frontend with the JWT in query parameters. Treat that as a security-hardening item because URLs can be copied, logged, or retained in browser history. Mock OAuth exists only behind a development setting; config validation is intended to reject it outside development.

### Profile and privacy

- User fields include public profile data and external platform handles/URLs.
- Authenticated endpoints expose the caller's own stats, submissions, files, profile edits, and platform-stats retrieval.
- Public profile lookup is by username and returns selected profile data, stats, recent submissions, and external platform stats. The frontend page is gated by PUBLIC_PROFILES.
- Profile platform integration fetches public data from LeetCode, Codeforces, and GeeksforGeeks. It is not an OAuth authorization to those platforms. The implementation uses their APIs/pages and an in-process 15-minute cache; upstream changes, blocking, or rate limits can break it.
- Uploaded avatars are stored under the public uploads directory and served as static files. Study files are stored under a private per-user path and downloaded only after an ownership check. Both are filesystem-backed.
- Study file categories currently allow dbms, sql, os, cn, oop, and dsa. The configured default max user-file upload is 25 MiB; avatar limit is 5 MiB. Resume analysis has its own 10 MiB limit.

### Admin provisioning

Admin routes are protected by the ADMIN role. Current registration always creates USER. backend/.env.example has SEED_ADMIN_* example variables, but no active source use or checked-in seed-admin script was found in this audit; backend/scripts contains the rescore utility, not an admin bootstrap. A deployment needs a deliberate, secure way to provision its first administrator.

## 6. Problem catalog and imports

### Catalog features

- Public problem list supports pagination, difficulty, tag, title/search, sort, company, topic, source, solved, and bookmarked filters.
- The API's list limit defaults to 20 and is capped at 100.
- Problem detail includes description, hints when present, tags, language templates, sample tests, time/memory metadata, and user status when the caller is authenticated.
- Tags, company and topic associations are relational.
- Signed-in users can bookmark problems, retrieve best/last submissions, and filter by user progress.
- Admins can create and update problem records and templates. The admin UI includes problem editing/import tools.
- Problem visibility uses publication/public flags and user associations. Imported problems are marked non-public and associated with the importing user.

### Import flow

The import service can resolve LeetCode and GeeksforGeeks URLs, slugs, or search terms. It expands query variants, searches sources, ranks candidate matches, parses source pages/APIs, validates the result, builds language templates/test cases, stores aliases, and records import metrics. Cache, parser, ranking, circuit-breaker, and error-handling code is present.

The API supports direct synchronous import and an optional background mode. Background jobs are stored in Redis for 24 hours and consumed from import_queue. When Redis fails, an in-memory job dictionary/list is used; that fallback is local to a process and is not shared durably with a separate worker.

The Google-prefixed route is not a general Google Problems API integration. It first checks a curated set of mappings and then delegates to the LeetCode/GeeksforGeeks-oriented importer. Do not claim official Google API ingestion.

### Import failure cases

- Upstream blocks or changes HTML/JSON: return provider/parser/validation failure; keep the local catalog usable.
- Candidate ambiguity: the API can return 409 with candidates.
- No match: return not found.
- Provider outage: return 503 for provider/network errors.
- Background worker or Redis missing: jobs remain pending or a process-local fallback becomes invisible to a different worker.
- Imported test cases/templates can be incomplete or wrong; they require validation before being treated as canonical judge content.

## 7. Battles and real-time behavior

### Battle lifecycle

- Authenticated user creates a pending room with catalog problems or custom problems.
- Players join while status is pending and the configured maximum has not been reached.
- The host starts a five-second countdown; clients fetch room state and connect to the battle WebSocket.
- Players submit code through the normal submissions endpoint with battle_id. The backend verifies that the user is a participant, and full accepted submissions update battle progress and score.
- For rooms with up to two players, any player marked solved can finish the battle. For more than two players, the current rule waits for all players to solve or the time limit to expire.
- Battle history is stored when a battle finishes. The room endpoint performs time-limit finishing when a client polls after the limit; there is no separate scheduler shown here.

### Real-time transport

- Battle sockets authenticate using a JWT passed in the WebSocket query string and require participant membership.
- The frontend reconnects after disconnect and sends a ping every 15 seconds.
- A process-local ConnectionManager holds active sockets. Redis subscribes to battle_events and can relay scorer events to local sockets, which helps selected event paths cross API instances.
- Several battle endpoints also broadcast directly through the local manager. Not every join/start/state event is published to Redis, so the current multi-instance synchronization is partial. WebSocket manager state itself is not shared.
- If the socket is down, the room API can provide snapshots and clients can reconnect. Cross-instance room events can be missed until a later snapshot.
- The separate online-user count also uses process-local maps and should not be treated as a global exact metric behind multiple API replicas.

### Battle integrity and scale caveats

- The API request model allows max_players from 2 through 200. That is an accepted input range, not a verified capacity promise. The README's earlier “up to 20” statement does not match this backend validator.
- BattleUpdateRequest contains score and solved fields, and the update route persists supplied values for the authenticated participant. The route checks identity but does not independently derive those fields from a judged accepted submission. Treat this as a source-level integrity gap for competitive scoring.
- A higher player count increases WebSocket fanout and state updates. No room-size benchmark was run.
- Starting multiple API processes requires publishing every cross-node room event or using a shared room-state/event system; current local manager broadcasts are insufficient by themselves.

## 8. AI, coaching, interview simulation, and resume analysis

### X — general AI chat

- X is implemented in the frontend, not as a general backend AI-chat API.
- The frontend lists providers/models such as OpenAI-compatible services, Anthropic, OpenRouter, and others. Availability and model identifiers can change independently.
- Requests stream provider responses through fetch and parse streaming data in the browser. Vercel and Vite development configs rewrite /proxy paths to provider hosts; those rewrites do not add server-side secrets.
- User API keys are stored in browser localStorage and sent in provider requests. Chat conversations, rules, custom commands, selected model, and related UI state are also browser-local.
- The provider file contains placeholder platform keys. XContext can return a “platform” sentinel for models marked platform-free, but the checked-in rewrites only forward requests and do not inject a real provider secret. Unless a valid key is configured by the user or deployment code is added, a placeholder/sentinel key will not authenticate.
- Some provider requests try the provider's direct endpoint if the rewrite fails, and OpenRouter can be given alternative models. This is best-effort fallback, not a general guarantee that a request will succeed.
- X can render Markdown/code/math in the frontend and has an Apply Code action that updates the editor through a browser event. AI-generated code is a suggestion and must still be reviewed and judged.

### AI Coach

Coach modes provide prompt templates for a concise hint, intuition, high-level approach, edge cases, complexity, and debugging reasoning. The Coach shares the X chat execution path and uses current problem title/statement/constraints, code, language, sample input, and detected compiler/runtime errors as prompt context.

The coach is an LLM prompt workflow. It is not a deterministic algorithm evaluator, static analyzer, or verified answer key. Provider cost, latency, quality, privacy, and rate limits apply. Prompts/code are sent to the selected provider; the conversation is stored in browser state.

### Mock interview

- Interview flow uses the currently selected X model/provider and the effective provider key.
- It asks the model to generate questions based on problem and solution context, evaluate typed/voice answers, adapt follow-up difficulty, and generate a report.
- Interview sessions and reports are persisted in localStorage, capped to the latest 50 sessions by the context implementation.
- Speech recognition depends on the browser's Web Speech API and user/device support.
- If AI evaluation fails, the UI can insert a placeholder 5/10 evaluation. If report generation fails, the UI can create a hard-coded fallback report with a score of 75.
- Badges are derived in the frontend from model-produced scores and session settings. The report screen can render a downloadable visual certificate, but there is no backend verification or cryptographic credential. Do not call it an accredited or independently verified certificate.
- The result is practice feedback, not objective hiring assessment. Model-generated scores are subjective and can be inconsistent.

### Resume analysis versus profile export

The /resume page combines two different functions:

1. **Resume upload analysis:** frontend sends the file and target role to POST /api/v1/resume/analyze. Backend caps the file at 10 MiB, extracts PDF text using pypdf, and otherwise tries UTF-8 decoding. Image-only/scanned PDFs are not OCRed. The service sends up to the first 4,000 characters to OpenRouter when a server or endpoint key is available.
2. **Rule fallback:** if no LLM key is available or the LLM call fails, a deterministic text heuristic calculates keyword/verb/metric-based scores and generates suggestions. It is not a commercial ATS benchmark. One fallback rewrite template inserts a “35%” metric, which is not evidence about the candidate and must not be copied as a factual achievement.
3. **Profile print/export:** a separate view uses bugX account stats and submissions, then calls the browser print flow to save a profile PDF. It is not the same as the uploaded resume analysis.

The upload bytes are passed into analysis and are not written to the user-file storage path in the endpoint shown. With an OpenRouter key, extracted resume text is sent to that external provider. The page is gated by RESUME_EXPORT, so the upload analyzer may also appear disabled when this flag is false.

### AI privacy answer

> “The normal X and interview flows run in the browser with a provider key stored in localStorage, so prompt/code/answer content goes from the browser to the selected LLM provider. Resume analysis is different: the frontend uploads the file to the FastAPI endpoint, which extracts text and may send a bounded excerpt to OpenRouter using a server key. X chat history and mock interview history are local browser data; they are not backed by an application conversation table in this repository. I would explain these boundaries before claiming server-side privacy controls.”

## 9. Analytics, leaderboards, daily challenge, and visualizer

### Progress data

- Full submissions update UserProblemProgress and UserStats.
- Progress records track solved, attempt count, best submission, best score, and latest attempt.
- User stats store solved counts by difficulty, total score, streak, best streak, and last activity date.
- Streak updates use the UTC date when a full accepted submission is scored.
- Acceptance rate is recomputed from full, non-sample submissions.

### Leaderboards

- The API supports all-time and weekly periods.
- All-time ranking uses user_stats.total_score and total_solved as a tie-break.
- Weekly ranking aggregates each user's best score per problem over the last seven days.
- Leaderboard Redis cache TTL is 60 seconds; scoring deletes the all-time and weekly cache keys after updating.
- The cache keys are period-specific but not limit-specific. A cached response can therefore reflect the limit from the earlier request.
- The current leaderboard does not rank by battle wins or active streaks. README claims about those ranking dimensions exceed the current leaderboard route/service.

### Analytics and online counts

- Stats overview includes published catalog totals, problem difficulty distribution, source distribution, company/topic distribution, recent problems, and signed-in user's solved/bookmarked counts.
- The personal analytics page uses user statistics/submission history and is feature-gated.
- Overview stats use Redis caching with a one-hour TTL and invalidation on progress/bookmark updates.
- Online-user tracking is based on HTTP X-Session-ID activity refreshed by a middleware map and WebSocket session IDs. It is per application process and returns at least 1. It is a UX indicator, not billing-grade presence or a globally consistent active-user metric.

### Daily challenge

The daily endpoint sorts published problems by created_at and chooses an index from SHA-256 of the current UTC date modulo the current number of published problems. All users normally see the same choice that day. There is no scheduled daily row or immutable daily-challenge record; changing the published problem pool can change the modulo result during that UTC day. Authenticated status checks whether the user accepted the selected problem today and whether it has ever been solved.

### Algorithm visualizer

The standalone Visualizer and embedded problem-page panel are browser-side simulations. The current selection includes linked-list reversal, binary search, bubble sort, merge sort, quick sort, stack operations, queue operations, and Fibonacci dynamic programming. Users can change supported inputs and step/play through recorded states.

The README lists selection sort and insertion sort as well; those were not present in the current dropdown inspected for this audit. Avoid claiming those algorithms without rechecking the source.

## 10. Data model and ownership boundaries

| Entity/table | Role |
|---|---|
| users | Identity, password/OAuth fields, role, profile URLs and metadata |
| user_stats | Aggregate solve counts, total score, streaks |
| problems | Problem metadata, difficulty, visibility, judge limits, source and comparison mode |
| problem_templates | Per-problem/per-language starter code, function name, argument style |
| test_cases | Ordered inputs, expected outputs, sample flag and weight |
| tags, topics, companies | Taxonomy and interview/company grouping |
| submissions | User source code, status, runtime/memory, score, problem, optional battle |
| submission_results | Per-test pass/output/error/runtime/memory; unique per submission and test case |
| user_problem_progress | User/problem solved state, attempt count, best submission and score |
| bookmarks | Unique user/problem bookmark |
| problem_aliases | Import query/source aliases |
| battles, battle_players, battle_history | Room state, player state/progress, completed result snapshot |
| user_files | Metadata for authenticated private study files; content is stored on local disk |

### Data locations

| Data | Current storage |
|---|---|
| Users, problems, templates, tests, submissions, results, progress, battle history | PostgreSQL |
| Queue entries, rate counters, leaderboard/cache data, reset OTP, JWT blocklist, selected import job state, battle event channel | Redis |
| Avatars and private study-file bytes | Backend filesystem |
| X API keys, X conversation history, selected model, mock interview sessions, some settings | Browser localStorage |
| Non-remembered JWT | Browser sessionStorage |
| LLM provider content for X/interviews | Sent from browser to the selected external provider |
| Resume file bytes | Received by backend request and analyzed in memory in the route/service shown; extracted text can be sent to OpenRouter |

## 11. API surface

All REST endpoints are under /api/v1. This is a representative surface, not the complete OpenAPI schema.

| Area | Main routes |
|---|---|
| Health | GET /health |
| Auth | POST /auth/register, POST /auth/login, POST /auth/forgot-password, POST /auth/logout |
| Social login | GET /auth/oauth/{provider}/authorize and /callback |
| Profile | GET/PATCH /users/me, POST /users/me/avatar |
| User files | GET/POST /users/me/files, DELETE /users/me/files/{id}, GET /users/me/files/{id}/download |
| User stats/history | GET /users/me/stats, GET /users/me/submissions, GET /users/me/platform-stats, GET /users/profile/{username} |
| Problems | GET /problems, GET /problems/{slug}, GET /problems/random, GET /problems/tags, bookmarks, best/last submission |
| Imports | POST /problems/import, GET /problems/import/job/{job_id}, admin import metrics/analytics/prometheus |
| Admin catalog | POST /problems/tags, POST /problems, PATCH /problems/{slug} |
| Submissions | POST /submissions, GET /submissions/{id}, GET /submissions/{id}/results |
| Categories | GET /companies, GET /companies/{slug}, GET /topics, GET /topics/{slug} |
| Stats | GET /stats/overview, GET /stats/online-users, WebSocket /stats/ws |
| Leaderboard | GET /leaderboard/?period=all or week and limit |
| Battles | POST /battle/create, POST /battle/{id}/join, GET /battle/{id}, POST /battle/{id}/start, POST /battle/{id}/update, GET /battle/history, WebSocket /battle/ws/{id} |
| Daily challenge | GET /daily, GET /daily/status |
| Resume | POST /resume/analyze |

Submission reads are owner-only and return 404 to non-owners. The current hidden-test result policy reveals sample cases plus the first failing hidden test to the submission owner, so “hidden” means not listed up front, not entirely undisclosed after a failure.

### Health semantics

GET /health reports db, redis, and judge0 separately. Its overall status is based on database status; it can say overall “ok” while Redis or Judge0 is unhealthy. Inspect each dependency field when interpreting the result. In local mode the endpoint reports Judge0 as “ok (local),” which only reflects the selected mode and does not establish safe isolation.

## 12. Security and privacy: honest current state

### Implemented controls

- Bcrypt password hashing.
- JWT expiration and authenticated dependencies.
- Active-user checks and database-backed ADMIN authorization.
- Import provider credentials are read from environment configuration.
- Submission source-size cap and per-user/IP rate-limiting code.
- Owner checks on submission details and private file downloads.
- User-file stored path is resolved under the storage root to prevent path traversal.
- OAuth state includes an HMAC signature and expiry.
- Hidden tests are absent from ordinary problem detail and result APIs reveal only limited hidden details.
- Production settings validation intends to reject the default weak secret, mock OAuth, local judge, and fail-open rate limiting when ENV is not development.

### Material risks or gaps visible in source/config

1. **Unsafe Render mode:** render.yaml sets ENV=development, USE_LOCAL_JUDGE=true, and RATE_LIMIT_FAIL_OPEN=true. That bypasses non-development config validation. LocalExecutor launches user code as a subprocess in the application container and does not enforce the supplied memory limit or provide Judge0-style isolation. Do not describe this deployment manifest as safe for arbitrary public submissions.
2. **CORS is broad:** FastAPI config includes a regex accepting any HTTP or HTTPS origin while allowing credentials. Restrict to known frontend origins before public production.
3. **Browser-held credentials:** X/interview provider keys and access tokens are accessible to frontend JavaScript through web storage. A successful same-origin script injection could expose them.
4. **OAuth token in URL:** callback redirects include access token query parameters. Prefer a safer one-time exchange or a hardened cookie/session flow.
5. **Best-effort revocation:** Redis failure makes auth token blocklist checks fail open; logout cannot revoke immediately.
6. **OTP logging:** reset OTPs are logged. Development without SMTP also returns dev_code. Avoid that configuration in public deployment and remove/sanitize OTP logs.
7. **Battle score trust:** update endpoint accepts caller-provided score/solved state; scoring integrity needs server-side derivation from judged results only.
8. **Local disk persistence:** user files and avatars can disappear on ephemeral deployment or diverge across replicas.
9. **Hidden-test leakage:** first failing hidden input/expected output is exposed to the owner. Repeated submissions can increase information leakage.
10. **Import job ownership:** job status lookup requires an authenticated user but the route does not verify that the job belongs to that caller. Job IDs are UUIDs, but authorization should still be scoped.
11. **WebSocket state and query token:** battle JWT is passed in a URL query parameter and manager state is process-local. Use transport/logging controls and shared event/state strategy before horizontal scaling.
12. **Privileged Judge0 Compose services:** the checked-in local Judge0 services run privileged containers and enable network use. This is a development topology and needs independent hardening before exposing it.

This is a source review, not a penetration test. Do not claim that the list is complete.

## 13. Failure modes and fallback behavior

| Failure | What source does now | User-facing effect / operational limit |
|---|---|---|
| PostgreSQL unavailable | Runtime database startup waits briefly then fails connection; API requests and workers need DB | Core app cannot persist or retrieve platform state |
| Redis unavailable during IP rate check | RateLimitService follows RATE_LIMIT_FAIL_OPEN; default is true | Requests may be allowed through without shared limits |
| Redis unavailable during submit enqueue | Controller starts an in-process asyncio task | May work for that process lifetime; task is not durable across restart |
| Redis unavailable during import queue | Manager falls back to local job list/status | Separate worker process cannot consume that local queue |
| Redis unavailable for password reset OTP | OTP persistence helper fails; reset returns 503 | Password reset is unavailable until Redis recovers |
| Redis unavailable during logout | Token blocklist write is best effort | Token expires naturally and may remain usable |
| Judge0 API/server unavailable | Worker maps unhandled judging failure to RUNTIME_ERROR; health has separate judge probe | New submissions fail; queued work can accumulate |
| Judge0 server available but no worker | Health checks worker availability; submit executions can wait/fail | API health overall may still be “ok” because overall is based on DB |
| Local runner selected | Runs in API/worker process with subprocess | No safe hostile-code isolation or memory limit; can block event loop when embedded |
| Judge worker crashes after dequeue | Redis list has no acknowledgement; stale RUNNING reclaim occurs at worker startup | Work may wait until restart/reclaim; no guaranteed immediate retry |
| AI key missing/quota/provider outage | Browser AI displays provider error; interview may use placeholder evaluation/report | Core catalog and judge continue; AI feedback can be unavailable or synthetic fallback |
| Resume LLM call fails | Dynamic text heuristic is used | Result is heuristic, not model or vendor ATS output |
| PDF scanned/image-only | pypdf extracts no text; endpoint returns parse failure | No OCR fallback |
| LeetCode/GFG schema changes or blocks scraper | Importer can return provider/parser/validation errors | Existing local problems remain available; import may need parser repair |
| SMTP missing | Email is not sent; in development OTP can appear in response/log | Not a production-ready reset flow |
| WebSocket disconnect | Frontend reconnects up to five attempts; room REST snapshot remains available | Live events may be delayed/missed; refresh/reopen can be needed |
| Application deploy or replica split | Process-local WebSocket, online count, caches, and platform-stat cache reset/split | Counts/metrics/state can differ by instance; files may be missing |
| Feature flag unset | Flagged UI displays disabled or is omitted | Source/API can exist while user cannot reach the feature in that build |

## 14. Scaling discussion without invented capacity

### What can be measured from the current architecture

- No supported concurrent-user count, submissions-per-second figure, p95 latency, or load-test result was established in this audit.
- Work is asynchronous after a submission is accepted, so application request time is separated from most judge work.
- Throughput depends on API process count, Redis queue health, the number and cost of tests per submission, worker concurrency, Judge0 worker capacity, database pool/index performance, and provider quotas.
- The worker's judge code fans out tests with asyncio.gather. Increasing worker count can multiply the number of simultaneous test executions and overwhelm Judge0 if not bounded.
- When local execution is enabled, synchronous subprocess work can block the event loop. Embedded workers share the API process, so this mode can degrade unrelated API traffic.
- Several maps/caches are process-local. Adding API replicas does not make those states global.

### Interview scenario answers

| Hypothetical load | Honest answer and likely engineering work |
|---|---|
| Around 100 active users | I would not promise capacity without a benchmark. With an isolated Judge0 service and moderate submit rate, the asynchronous queue is a reasonable starting shape. I would first measure API latency, database pool saturation, Redis queue depth, worker execution time, and Judge0 available workers. The current Render local-runner setting is the immediate blocker for untrusted public submissions. |
| Around 1,000 active users | I would separate API and workers, disable embedded workers when a dedicated worker deployment is used, add bounded per-worker/per-language concurrency, track queue age and failure/retry counts, tune PostgreSQL indexes/pooling, and load-test realistic test-set sizes. I would move deployment files to shared object storage and ensure battle events are distributed consistently. |
| Around 10,000 or more active users | I would treat this as a re-architecture and capacity-planning exercise: horizontally scale stateless API replicas, use durable jobs with acknowledgements/retries/dead-letter handling, autoscale isolated judge workers based on queue depth, use Redis Streams/Celery/RQ or a managed broker, use PgBouncer/read replicas where query patterns justify them, store uploads in object storage, and use shared event delivery for WebSockets. Then benchmark staged traffic and set SLOs before claiming support. |
| Sudden submission burst | Redis absorbs short bursts only while it and its memory/persistence are healthy. Queue depth and oldest-job age should drive backpressure and worker scaling. The current API returns 202 but has no explicit queue-depth admission control. |
| Many rooms/battle users | WebSocket fanout and process-local state become bottlenecks. Publish every room event through a shared broker or move to a shared room-state service; authenticate, rate-limit, and benchmark room fanout. Current max_players validation is not a load test. |

### Capacity model to explain in an interview

Let new submissions arrive at rate λ, and the worker fleet complete them at aggregate rate μ. If λ is greater than μ for a sustained period, the queue grows and wait time rises. The right response is to measure the queue and dependency limits, then add safe worker capacity or admission control. Adding workers without limits can overload Judge0, PostgreSQL, or the local host. No values for λ or μ are available from this repository review.

## 15. Trade-offs and alternatives

| Decision/current approach | Benefit | Cost or limitation | Plausible alternative |
|---|---|---|---|
| FastAPI for API | Async support, Pydantic schemas, OpenAPI, Python ecosystem | Python's async event loop can be blocked by synchronous code | Django/DRF for batteries-included CRUD; Node/Nest for one-language full stack; Go for high-throughput services |
| PostgreSQL relational schema | Strong relationships, transactions, constraints, ranking queries | Requires migrations, indexes, connection/pool tuning | MongoDB for flexible document-heavy data, with more manual aggregate consistency |
| Redis lists for jobs | Simple and lightweight queue API | No explicit acknowledgement, retries, dead-letter, or durable outbox | Redis Streams, Celery, RQ, RabbitMQ, SQS, or another broker |
| Judge0-compatible external runner | Moves user code away from API process and reuses language runtimes | Separate service complexity, latency, capacity and configuration | Isolated container/microVM runner per job, or a managed judge service |
| Generated wrapper over function templates | Lets a problem use JSON test input with language-specific function signatures | Signature/type parsing and serialization become custom compatibility surface | Explicit schema-to-wrapper generator with tested language adapters; contest-style stdin/stdout for simpler problems |
| Browser BYOK AI | Users select providers and bugX need not proxy every chat | Keys and prompts live in browser; browser/provider CORS and quotas vary | Server-side provider gateway with per-user secret vault, budgets, redaction and audit controls |
| Browser-local AI history | Simple and private from the app database; quick UI persistence | Lost with browser data/device change; no server sync or recovery | Encrypted server-side conversation storage with retention and deletion controls |
| Scrape/consume external coding platforms | Enables imports and profile summaries without building a full problem corpus | Upstream pages/APIs can change, block traffic, or limit requests | Official APIs/data agreements, user-uploaded exports, or curated first-party content |
| Filesystem uploads | Easy to implement and run locally | Not shared across replicas and may be ephemeral | S3-compatible object storage plus metadata table and signed download links |
| Polling submission status | Simple and reliable fallback over standard REST | Repeated requests and slower updates | SSE/WebSocket updates with polling fallback |

## 16. Documentation drift and claims to correct in an interview

The repository contains active code plus older v1 planning documents and README marketing copy. Use the current code behavior for implementation claims.

| Older or broader claim | Current source finding |
|---|---|
| README/docs say React 18 and react-router-dom 6 | frontend/package.json currently declares React 19 and React Router 7 |
| README says Python 3.11; Dockerfile uses Python 3.12 | Describe the containerized backend as Python 3.12; local setup must match the chosen dependencies |
| Requirements/phase docs say Python and JavaScript only | Frontend selector, wrapper, runner, and Judge0 map also include C++ and Java, subject to problem templates |
| README says runtime performance bonuses | Current ScoringService awards 3/6/10 by difficulty and does not use runtime_bonus_max |
| README says dual execution with isolated local sandbox fallback | LocalExecutor is a subprocess runner with timeout but no memory enforcement or hostile-code isolation |
| README says battle WebSocket + Redis Pub/Sub syncs multi-process nodes | Pub/Sub handles selected scorer events; other broadcasts and socket maps remain process-local |
| README describes battles up to 20 players | Backend validator accepts max_players up to 200; no corresponding capacity proof exists |
| README says custom input Test Case Runner | UI has a custom-input text area, but current Run request sends only run_samples_only=true and the API has no custom-input field |
| README says visualizer includes selection/insertion sort | Current dropdown inspected here contains bubble, merge, quick sort, binary search, linked list, stack, queue, and Fibonacci; no selection/insertion |
| README describes battle-win/streak leaderboard ranking | Current leaderboard supports all-time and weekly score ranking |
| README calls mock-interview certificate verified | It is generated in the frontend from model/fallback scores; no server-side certificate verification exists |
| README says Google problem import | Google-prefixed requests use curated mappings/delegation; the main network importer sources are LeetCode and GFG |
| docs say SQLite for development | Runtime database initialization rejects non-PostgreSQL URLs outside testing/Alembic; do not claim ordinary local app runs on SQLite |
| docs suggest SEED_ADMIN_* provisions first admin | Example variables exist, but active use/admin bootstrap was not found in the source reviewed |

The safest answer is: “The README is aspirational and partly stale. I audited the current route, model, service, package, and deployment code, so I describe implemented behavior separately from old docs and deployment-dependent behavior.”

## 17. Testing, observability, and evidence status

### Evidence in the repository

- Backend tests exist for auth, battles, wrappers, cross-language behavior, import hardening/orchestration, judging, output comparison, scoring, users, resume, and stress/performance scenarios.
- Frontend scripts include build, lint, and typecheck.
- Importer admin routes expose metrics, analytics, and Prometheus-formatted counters.
- Health endpoint reports database, Redis, and Judge0 status separately.
- Logs exist for submission workers, import jobs, OAuth/reset behavior, and provider/import failures.

### What this audit did not verify

- I did not run the test suite, frontend build, linter, static typecheck, Docker Compose, browser UI, OAuth provider, SMTP, OpenRouter, LeetCode/GFG integrations, or hosted Render/Vercel environment while writing this file.
- No production secret configuration, migration state, active Judge0 worker availability, public URL health, backup/restore plan, browser security posture, or throughput limit was verified.
- Source-level presence of tests and health endpoints is not proof that they pass or that production is healthy.

## 18. Common interview questions and grounded answer outlines

### Q1. What problem does bugX solve?

It brings coding practice and feedback into one web application: discover a problem, write a function-style solution, run sample tests, submit against the full test set, see a verdict and progress, and use optional visual, AI, interview, and battle experiences. It targets learning and interview preparation rather than claiming to replace established coding-judge platforms.

### Q2. Walk me through a submission.

The browser posts code and a run/submit flag. FastAPI validates account, problem visibility, language template, size, rate limit, and any battle participant requirement; it saves a PENDING row and enqueues its ID in Redis. A worker claims it, wraps code, executes selected test cases through Judge0 or LocalExecutor, stores per-test results, sets terminal status, and for an accepted full submission updates scores/stats/progress. The UI polls the submission ID.

### Q3. Why is the queue in Redis?

Redis provides a simple shared handoff between request handlers and worker consumers and also supports rate limits and short-lived caches. The trade-off is that this implementation uses list operations without acknowledgement, dead-letter handling, or a transactionally coupled outbox. For stronger recovery I would use a durable queue pattern and explicit retries.

### Q4. How do you keep user code from blocking requests?

The intended path is an asynchronous queue and separate worker, with Judge0 performing code execution. However, the API can start embedded workers by default, and Render currently selects LocalExecutor. LocalExecutor performs blocking subprocess calls and has no hostile-code isolation. So I would not claim that the present Render configuration securely or fully isolates arbitrary submissions.

### Q5. Is the code sandboxed?

Judge0 is the intended isolation boundary when USE_LOCAL_JUDGE is false. The checked-in local runner only writes code to a temporary directory and launches a host/container subprocess with a timeout; it reports memory as zero and does not enforce memory_kb. It must be treated as demo/development functionality, not a public hostile-code sandbox.

### Q6. Why store test cases and submissions in PostgreSQL?

They are relational records with ownership and foreign-key relationships. PostgreSQL transactions and row locks support consistent progress/scoring updates; unique constraints protect per-user problem progress and per-submission result rows. The repository records this as a reason for PostgreSQL versus a document database.

### Q7. How are multiple function signatures handled?

Each problem/language template records a function name and argument style. CodeWrapperService parses supported language signatures, generates a harness that reads JSON test input, converts arrays/tree/list values where supported, invokes the solution, and serializes the result back to JSON. It is custom compatibility code, so unfamiliar signatures/types need additional adapters and tests.

### Q8. Are there multiple languages?

The editor and execution code include Python, JavaScript, C++, and Java. A specific problem only supports languages for which it has a stored template. The older phase docs listing two languages are stale.

### Q9. What is different between Run and Submit?

Run posts run_samples_only=true, executes stored sample tests, and produces SAMPLE_PASSED on success; it does not qualify as a solved problem or earn points. Submit uses all stored tests and can produce ACCEPTED. The custom text area currently does not send a custom case to the API.

### Q10. How do you prevent hidden-test leakage?

Normal problem detail omits hidden input/output. The owner result endpoint exposes sample details and currently the first failing hidden case, while withholding other hidden details. This improves debugging but still leaks some test information and needs a deliberate balance against repeated probing.

### Q11. How does the score work?

Normal practice score is fixed by difficulty: 3 easy, 6 medium, 10 hard, only after a fully accepted non-sample submission. There is no partial credit. Although models have score_base/runtime_bonus_max fields, the active scorer does not use them. Battle points use a separate time-left/attempt calculation.

### Q12. How do you avoid duplicate worker processing?

The worker only processes PENDING rows and uses a conditional database update to move PENDING to RUNNING. Result rows are cleared before a retry. This reduces duplicate processing but is not full exactly-once delivery; the Redis list has no explicit acknowledgement and startup reclaim handles stale RUNNING rows only when a worker starts.

### Q13. What if Redis goes down?

Behavior is feature-specific. Rate limiting follows RATE_LIMIT_FAIL_OPEN; submission enqueue has a process-local background fallback; import jobs fall back to local memory; password reset fails with 503 because it cannot store OTP; logout's Redis blocklist is best effort; caches are bypassed or fail. These are not interchangeable durable fallbacks.

### Q14. How does AI work?

X, Coach, and interview features call the selected LLM provider from browser code using a user/provider key in localStorage; response streaming and interview prompts/evaluations are client-side. Resume analysis is a backend endpoint that optionally sends extracted text to OpenRouter and otherwise uses a local heuristic. These AI outputs are assistance, not verified facts.

### Q15. What happens if an LLM provider is unavailable?

X shows provider errors and may try configured model/provider fallback paths. Interview evaluation/report code can insert synthetic placeholder data on errors. Resume analysis falls back to its text heuristic. The core problem catalog and judge do not depend on LLM availability.

### Q16. How are API keys protected?

For browser AI, keys are stored in localStorage and sent directly to provider endpoints, so they are not protected from same-origin JavaScript. This is a BYOK convenience, not a secure secret vault. Resume analysis can use a server-side key. The checked-in “platform free” X key constants are placeholders and the rewrites do not inject a provider secret.

### Q17. How are imported problems sourced?

The importer resolves LeetCode and GeeksforGeeks queries/URLs with caching, candidate ranking, parsers, validation, and background job support. Google-prefixed input first uses curated mappings and can delegate to that importer. Because upstream formats and rate limits are external, imported content must be validated.

### Q18. What happens if Judge0 has no available workers?

The health route checks the Judge0 API and worker list when external judge mode is selected. A server being reachable is not enough; an available worker is needed to execute jobs. Submissions can remain queued/fail while the dependency is impaired. Also inspect the individual judge0 health field; overall health is based on the DB.

### Q19. Can the app scale horizontally?

The HTTP API and worker shape gives a starting point for horizontal deployment, but not all state is distributed. Battle sockets, online users, and some caches are in memory; selected battle events use Redis Pub/Sub, but not every event. Redis list queue reliability, shared file storage, database pooling, bounded judge concurrency, and multi-instance WebSocket delivery all need improvement and load testing.

### Q20. How many users can it support?

There is no verified number in the source audit. I would not guess. I would first establish a target workload, benchmark API and database paths separately from judge throughput, measure queue age and Judge0 worker capacity, then scale each bottleneck and set an SLO.

### Q21. What are the most important production risks?

The current Render manifest sets ENV=development and enables the local subprocess judge plus fail-open rate limits. CORS accepts a broad origin regex, AI keys/tokens are in browser storage, uploads are filesystem-based, Redis list jobs lack acknowledgement, battle state is partly process-local, and battle update accepts client score/solved fields. I would address these before public untrusted-code usage.

### Q22. What did you deliberately not build?

There is no refresh-token flow, partial-credit scoring, plagiarism detection, collaborative editor, server-side LLM conversation history, real-time global notification system, or a general-purpose forum/friends/roadmap platform evidenced in the current source. Some names exist as feature flags only.

### Q23. What would you improve first?

First, use an isolated Judge0 deployment for all untrusted code and configure the hosted environment as production with fail-closed limits and explicit CORS origins. Then harden queue durability/concurrency, remove client control of battle scoring, distribute all battle events, provision an admin securely, move uploads to object storage, and run end-to-end and load tests with measurable queue and API targets.

### Q24. What is the most interesting engineering trade-off?

The strongest example is the judge path: store a submission and return quickly, then execute in a worker so the web request does not wait for every test. That improves API responsiveness and creates a place to control execution capacity. The trade-off is extra queue/worker state and recovery complexity. The current Redis list has only basic delivery semantics, and the local executor configuration undermines the intended isolation boundary.

### Q25. What evidence supports your answer?

Point to the implementation, not just the README: backend/app/controllers/submission_controller.py for validation/enqueue/fallback, backend/app/workers/submission_worker.py for claiming/reclaim, backend/app/services/judge_service.py for tests/status, backend/app/services/code_wrapper_service.py for harnesses, backend/app/services/scoring_service.py for scores, and frontend/src/features/problems/ProblemDetailPage.tsx for Run/Submit and polling.

## 19. Source map for follow-up questions

| Question area | Start here |
|---|---|
| App composition, startup, middleware, CORS, routes | backend/app/main.py |
| Runtime configuration and production guards | backend/app/core/config.py |
| Database engine and session | backend/app/core/database.py |
| Password/JWT operations | backend/app/core/security.py; backend/app/core/deps.py; backend/app/services/auth_service.py |
| Auth endpoints and OAuth | backend/app/routers/auth.py; backend/app/routers/oauth.py; backend/app/services/oauth_service.py |
| Problem API and import jobs | backend/app/routers/problems.py; backend/app/services/import_orchestrator.py; backend/app/services/import_job_manager.py |
| Function wrappers and JSON type conversion | backend/app/services/code_wrapper_service.py |
| Submission checks and enqueue | backend/app/controllers/submission_controller.py; backend/app/routers/submissions.py |
| Worker and judge status | backend/app/workers/submission_worker.py; backend/app/services/judge_service.py; backend/app/services/judge0_client.py; backend/app/services/local_executor.py |
| Output comparison | backend/app/services/output_compare_service.py |
| Scoring and battle integration | backend/app/services/scoring_service.py; backend/app/services/stats_service.py |
| Models | backend/app/models |
| External profile statistics | backend/app/services/platform_stats_service.py |
| Resume analysis | backend/app/routers/resume.py; backend/app/services/resume_service.py |
| Battle endpoints, socket manager, Pub/Sub listener | backend/app/routers/battle.py |
| Health semantics | backend/app/routers/health.py |
| Browser AI provider settings and keys | frontend/src/features/x/xModels.ts; frontend/src/features/x/XContext.tsx; frontend/src/features/x/useXChat.ts |
| Coach prompt context | frontend/src/features/coach/AiCoachPanel.tsx |
| Mock interview prompts and fallback | frontend/src/features/interview/useInterviewAI.ts; frontend/src/features/interview/screens/InterviewScreen.tsx; frontend/src/features/interview/InterviewContext.tsx |
| Resume page and profile export | frontend/src/features/resume/ResumePreviewPage.tsx; frontend/src/features/resume/hooks/useResumeData.ts |
| Feature gates | frontend/src/shared/config/features.ts |
| Frontend route inventory | frontend/src/app/router.tsx |
| Dependencies/scripts | frontend/package.json; backend/requirements.txt |
| Local and hosted topology | docker-compose.yml; backend/docker-compose.yml; backend/Dockerfile; render.yaml; frontend/vercel.json |
| Documented stack rationale and historical design | docs/comparison/mern-vs-fastapi.md; docs/backend/00-overview.md; docs/requirements.md |

## 20. Truthfulness checklist for interview answers

Before stating a claim, ask:

- Is it in current source, only in README/planning docs, only in environment configuration, or only a proposal?
- Does it require a provider key, external API, browser capability, Redis, Judge0 worker, SMTP, or a particular feature flag?
- Is a “fallback” durable and shared, or only an in-process best effort?
- Does an AI-generated score/report represent a verified result or a model/heuristic estimate?
- Is the number measured, or only a hypothetical scaling scenario?
- Does the code execute in a true isolation boundary, or merely a subprocess?
- Are WebSocket/session/cache states shared across replicas?
- Was the behavior actually run in this audit? If not, call it source-inspected and unverified at runtime.

The strongest interview answer is specific and balanced: explain the implemented mechanism, why it fits, its current failure mode, and the next change you would make before claiming production scale or safety.
