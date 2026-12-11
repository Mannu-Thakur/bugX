# AWS Integration & Architecture Guide for bugX

> **Purpose:** Evaluate every AWS service listed on your resume — **EC2, ECS, S3, RDS, IAM, Lambda, VPC, CloudWatch, ELB** — against the actual `bugX` codebase so you know **which ones integrate cleanly without causing system failures**, **where and why each is used**, **what effect it has**, and **which ones break `bugX` if forced into the wrong layer**.
>
> **Scope:** Pre-implementation architecture & integration reference (no application code changes made yet). Grounded directly in the current repository source and container manifests.

---

## 1. Quick Verdict Matrix (All 9 Resume Services)

| AWS Service | Verdict | Integration Friction | Where in `bugX` | Core Reason / Watchout |
|---|---|---|---|---|
| **RDS (PostgreSQL)** | ✅ **Integrate First** | **Zero code changes** | `DATABASE_URL` (`asyncpg`) + `ALEMBIC_DATABASE_URL` (`psycopg2`) | Direct drop-in replacement for local Postgres (`postgres:16`); eliminates single-container DB loss. |
| **EC2** | ✅ **Integrate First** | **Low (Infra only)** | Hosts `docker-compose.yml` stack — **especially Judge0** (`judge0-server`, `judge0-workers`) | Judge0 requires `privileged: true` + `/sys/fs/cgroup:rw`, which serverless compute cannot run. |
| **IAM** | ✅ **Integrate First** | **Zero app code** | EC2 Instance Profile / ECS Task Role / GitHub Actions OIDC | Replaces static AWS keys in `.env` with scoped temporary credentials for S3 & CloudWatch. |
| **VPC** | ✅ **Integrate First** | **Infra only (careful routing)** | Private subnets for RDS, Redis, Judge0; Public subnets for ALB | Prevents public exposure of Judge0 (`2358`), Redis (`6379`), and Postgres (`5432`). Needs outbound internet for `api` & `import-worker`. |
| **CloudWatch** | ✅ **Integrate First** | **Zero app code** | Docker/ECS `awslogs` driver + Alarms on ALB/EC2/RDS | Captures logs from API, workers, and Judge0 before container restarts wipe them; alerts on `/api/v1/health` `503`s and memory spikes. |
| **S3** | ✅ **Integrate Next** | **Small (2 backend files)** | `upload_service.py`, `user_service.py` (`public/avatars/*`, `private/user_files/*`) | Fixes the active ephemeral-filesystem warning in `upload_service.py` so uploads survive redeploys and scale across replicas. |
| **ELB (ALB)** | ⚠️ **Conditional** | **Low for 1 API; medium for >1** | Terminates HTTPS/WSS in front of FastAPI (`api:8000`) | Works cleanly with **1 API replica**. Scaling to `>= 2` replicas breaks process-local Battle WS broadcasts, online user counts, and `_client_ip()` rate limiting unless patched first. |
| **ECS** | ⚠️ **Split by Launch Type** | **Medium** | **API + Workers** on ECS (Fargate or EC2); **Judge0 ONLY on EC2** | **ECS Fargate rejects `privileged: true` and `/sys/fs/cgroup`**, so Judge0 fails on Fargate. Also requires `EMBEDDED_WORKERS=false` and S3 uploads. |
| **Lambda** | ❌ **Avoid for Core** *(Niche utils only)* | **High if forced / breaks core** | **NOT** API, WebSockets, Workers, or Judge0. Optional S3/EventBridge side-tasks only. | Breaks Judge0 cgroups, Battle/Stats WebSockets, infinite Redis `BRPOPLPUSH` workers, 25 MB uploads, and `asyncpg` pooling. |

---

## 2. Why This Matters: Hard Constraints Inside `bugX`

Before plugging in any cloud service, six concrete facts in the current codebase dictate what works and what fails:

1. **Judge0 Requires Privileged Linux Containers & Cgroups v2**
   - In [docker-compose.yml](../docker-compose.yml#L69-L118), both `judge0-server` and `judge0-workers` (`mrkushalsm/judge0:cgv2`) require `privileged: true` and `/sys/fs/cgroup:/sys/fs/cgroup:rw` (plus their own `judge0-db` and `judge0-redis`).
   - In [backend/app/core/config.py](../backend/app/core/config.py#L204-L219), setting `ENV` to anything other than `development` **explicitly blocks** `USE_LOCAL_JUDGE=True` and requires `JUDGE0_URL` to point to a non-localhost Judge0 service.
   - **Implication:** Any serverless runtime that forbids `privileged: true` (AWS Lambda, **ECS Fargate**, standard PaaS web containers) **cannot** host Judge0.

2. **PostgreSQL Is Mandatory Outside Dev/Tests**
   - [backend/app/core/database.py](../backend/app/core/database.py#L64-L84) strictly rejects non-PostgreSQL URLs outside `IS_TESTING`, `IS_ALEMBIC`, and `is_development`.
   - Runtime queries use `postgresql+asyncpg://`, while Alembic migrations ([backend/alembic/env.py](../backend/alembic/env.py#L16)) use `postgresql+psycopg2://`.

3. **Redis Is Critical Infrastructure (Not Optional in Production)**
   - Although ElastiCache was not on your resume list, `bugX` uses Redis across six subsystems:
     - Submission queue & in-flight leases (`submission_queue`, `submission_processing`, `submission_lease:*` in [submission_worker.py](../backend/app/workers/submission_worker.py#L106-L253))
     - Problem import queue & job status (`import_queue`, `import_job:*` in [import_job_manager.py](../backend/app/services/import_job_manager.py#L56-L205))
     - Sliding-window rate limiting ([rate_limit_service.py](../backend/app/services/rate_limit_service.py#L56-L116))
     - Battle WS one-time tickets (`battle_ws_ticket:*`) & `battle_events` Pub/Sub ([battle.py](../backend/app/routers/battle.py#L754-L808), [battle.py](../backend/app/routers/battle.py#L1169-L1223))
     - Password-reset OTP storage ([auth_service.py](../backend/app/services/auth_service.py#L91-L125)) & JWT revocation blocklist
     - Leaderboard/overview stats caching
   - [backend/app/core/config.py](../backend/app/core/config.py#L209-L216) rejects `RATE_LIMIT_FAIL_OPEN=True` and localhost `REDIS_URL` outside `development`.
   - **How to satisfy this with your AWS stack:** Run `redis:7-alpine` inside your private VPC on EC2 (or keep an external TLS `rediss://` Redis provider like Upstash, or add ElastiCache later).

4. **Uploads Currently Live on Local Ephemeral Disk**
   - [backend/app/services/upload_service.py](../backend/app/services/upload_service.py#L23-L39) warns in non-dev mode that `STORAGE_DIR` is on an ephemeral filesystem.
   - [backend/app/services/user_service.py](../backend/app/services/user_service.py#L51-L140) writes public avatars to `storage/public/avatars/{user_id}{ext}` (mounted at `/uploads` in [main.py](../backend/app/main.py#L107-L109)) and private study files (`dbms`, `sql`, `os`, `cn`, `oop`, `dsa`, up to 25 MB) to `storage/private/user_files/{user_id}/...`.

5. **Some Real-Time State Is Still Process-Local**
   - **Battle WebSockets ([battle.py](../backend/app/routers/battle.py#L27-L62)):** `scoring_service.py` publishes match/score updates to Redis `battle_events`, but `connect_status` ([L875](../backend/app/routers/battle.py#L875), [L1130](../backend/app/routers/battle.py#L1130)), live editor typing `state_update` ([L1046](../backend/app/routers/battle.py#L1046)), and `concede` ([L1096](../backend/app/routers/battle.py#L1096)) call `manager.broadcast()` only inside the current Python process.
   - **Online Users ([main.py](../backend/app/main.py#L128-L136), [stats.py](../backend/app/routers/stats.py#L12-L94)):** `app.state.active_users` and `StatsConnectionManager.active_connections` live in process RAM, and `/api/v1/stats/ws` has no server ping loop.
   - **Proxy Client IP ([main.py](../backend/app/main.py#L347-L362)):** `_client_ip()` reads `cf-connecting-ip` or falls back to `request.client.host`. It does not read `X-Forwarded-For` from an AWS ALB.

6. **Frontend AI Assistant Relies on Host `/proxy/*` Rewrites**
   - [frontend/src/features/x/xModels.ts](../frontend/src/features/x/xModels.ts#L69-L379) sends X AI / Coach requests to `/proxy/groq/...`, `/proxy/gemini/...`, `/proxy/openrouter/...`, etc., which are proxied by [frontend/vercel.json](../frontend/vercel.json#L2-L12) in production (and [frontend/vite.config.ts](../frontend/vite.config.ts#L23-L67) in dev).
   - **Implication:** Keep the frontend on Vercel pointing `VITE_API_URL` at your AWS ALB URL, or add equivalent reverse-proxy rules if you ever move static assets onto S3 + CloudFront.

---

## 3. Recommended Target Architecture on AWS

```mermaid
flowchart TB
    User["Browser (React 19 + Monaco)"] -->|HTTPS + /proxy/* rewrites| Vercel["Frontend (Vercel / Existing)"]
    User -->|HTTPS REST + WSS| ALB["ELB: Application Load Balancer<br/>(Public Subnets, ACM TLS)"]

    subgraph VPC["AWS VPC (10.0.0.0/16)"]
        subgraph PubSub["Public Subnets"]
            ALB
            NAT["NAT Gateway / Instance<br/>(Outbound HTTPS for OAuth, OpenRouter, Scrapers, SMTP)"]
        end

        subgraph AppSub["Private App Subnet"]
            API["FastAPI API + Embedded=false<br/>(EC2 or ECS Task, :8000)"]
            Workers["submission_worker + import_worker<br/>(EC2 or ECS Task)"]
            Redis[("Redis 7<br/>(:6379, SG-restricted)")]
        end

        subgraph JudgeSub["Isolated Execution Subnet (No Internet)"]
            Judge["EC2 (cgroup v2 + privileged:true)<br/>judge0-server (:2358) + judge0-workers<br/>+ judge0-db + judge0-redis"]
        end

        subgraph DataSub["Private DB Subnet"]
            RDS[("Amazon RDS<br/>PostgreSQL 16 (:5432)")]
        end

        S3EP["S3 Gateway VPC Endpoint (Free)"]
    end

    S3[("Amazon S3<br/>bugx-uploads bucket<br/>public/avatars + private/user_files")]
    CW["Amazon CloudWatch<br/>Logs + Alarms + Metrics"]
    IAM["IAM Roles<br/>(EC2 Instance Profile / ECS Task Role)"]

    ALB -->|:8000| API
    API -->|asyncpg :5432| RDS
    Workers -->|asyncpg :5432| RDS
    API <-->|:6379| Redis
    Workers <-->|:6379| Redis
    Workers -->|HTTP :2358| Judge
    API -->|Health /about /workers| Judge
    API -->|S3 Gateway Endpoint| S3EP --> S3
    API & Workers -->|Outbound HTTPS| NAT
    API & Workers & Judge -->|awslogs / Agent| CW
    IAM -.->|Scoped Temp Creds| API & Workers
```

---

## 4. Detailed Service-by-Service Breakdown

### Tier 1 — Safe, Easy, High-Value Integrations (Zero System Breakage)

#### 4.1 Amazon RDS (PostgreSQL 16)
- **Where it is used:**
  - `DATABASE_URL` in [backend/app/core/database.py](../backend/app/core/database.py#L21-L89) (`postgresql+asyncpg://...`)
  - `ALEMBIC_DATABASE_URL` in [backend/alembic/env.py](../backend/alembic/env.py#L16) (`postgresql+psycopg2://...`)
  - Stores all core relational tables: `users`, `user_stats`, `problems`, `problem_templates`, `test_cases`, `submissions`, `submission_results`, `user_problem_progress`, `battles`, `battle_players`, `battle_history`, `user_files`.
  - *(Keep `judge0-db` as Judge0's own containerized Postgres 16.2 inside the Judge0 stack so Judge0 upgrades/resets stay decoupled from `bugX` schema migrations.)*
- **Why it is used:**
  - Replaces self-managed container Postgres (`postgres:16` in `docker-compose.yml`) or free-tier ephemeral Postgres with automated backups, point-in-time recovery, OS patching, and optional Multi-AZ high availability.
  - Zero application code changes required — only environment variables.
- **Effect on the system:**
  - **Reliability:** Eliminates DB data-loss risk on host/container restarts and enables clean blue/green backend deploys against one shared database.
  - **Scalability / Guardrail:** Small RDS instances (`db.t4g.micro`) have limited `max_connections` (~80–110). Keep SQLAlchemy's default pool conservative across API + `submission_worker` + `import_worker` containers, and remember **URL query param difference**: `asyncpg` expects `?ssl=require` (NOT `?sslmode=require`, which `psycopg2`/Alembic uses!).

#### 4.2 Amazon EC2
- **Where it is used:**
  - Hosts the Dockerized backend services (`api`, `worker`, `import-worker`, `redis`) **and/or** acts as the dedicated execution host for `judge0-server` + `judge0-workers` + `judge0-db` + `judge0-redis` ([docker-compose.yml](../docker-compose.yml#L46-L118)).
- **Why it is used:**
  - **Solves the Judge0 sandbox constraint:** Judge0 runs `isolate` inside `mrkushalsm/judge0:cgv2`, requiring `privileged: true` and host `/sys/fs/cgroup:/sys/fs/cgroup:rw`. EC2 gives full kernel + cgroups v2 access, allowing you to flip `ENV=production`, `USE_LOCAL_JUDGE=false`, and `RATE_LIMIT_FAIL_OPEN=false` without hitting the safety exceptions in [config.py](../backend/app/core/config.py#L200-L219).
  - Runs the existing `docker-compose.yml` or `backend/Dockerfile` with minimal friction.
- **Effect on the system:**
  - **Security:** Replaces the unsafe `LocalExecutor` fallback with true Judge0 `isolate` sandboxing (CPU, memory, network disabled via `ENABLE_NETWORK=false`).
  - **Stability / Guardrail:** Do **not** use a 1 GB RAM instance (`t2.micro`/`t3.micro`) if running Judge0 + Java/C++ compilation + Postgres/Redis on the same node — `g++`, `javac`, and Judge0 workers will trigger Linux OOM kills. Use at least **4 GB RAM (`t3.medium` / `t3a.medium`)** with swap disabled or carefully bounded, and manage EC2 via AWS SSM Session Manager rather than leaving SSH port `22` open to `0.0.0.0/0`.

#### 4.3 Amazon S3
- **Where it is used:**
  - [backend/app/services/upload_service.py](../backend/app/services/upload_service.py#L23-L39) (`storage_root`)
  - [backend/app/services/user_service.py](../backend/app/services/user_service.py#L51-L140) (`save_avatar`, `save_file`, `delete_file`, `download_file`)
  - [backend/app/main.py](../backend/app/main.py#L107-L109) (`/uploads` static mount)
  - Stores:
    1. Public user avatars (`public/avatars/{user_id}{ext}`)
    2. Private study vault files (`private/user_files/{user_id}/{file_id}-{filename}`)
  - *(Note: Resume uploads in [routers/resume.py](../backend/app/routers/resume.py#L10-L39) are processed transiently in RAM by `pypdf` and do not need S3 unless you want resume history archiving later.)*
- **Why it is used:**
  - Fixes the explicit production gap already logged by `upload_service.py`: local container disks wipe uploads on redeploy and cannot be shared across multiple API replicas.
  - Keeps PostgreSQL `user_files` metadata table ([models/user_file.py](../backend/app/models/user_file.py)) intact — `stored_path` simply holds the S3 object key.
- **How to integrate cleanly without breaking the frontend:**
  - Add a `STORAGE_BACKEND=local|s3` switch (default `local` so local dev & `pytest` work with zero AWS dependencies).
  - **Avatars:** Store the public HTTPS S3 (or CloudFront) URL in `user.avatar_url` (max length `2048` in [schemas/user.py](../backend/app/schemas/user.py#L40)). [frontend/src/shared/lib/api.ts](../frontend/src/shared/lib/api.ts#L480-L485) (`toAssetUrl`) already passes `https://...` URLs straight through with **zero frontend edits**.
  - **Private Study Files (`download_file`):** Look closely at [frontend/src/shared/lib/api.ts](../frontend/src/shared/lib/api.ts#L760-L780): `api.files.download()` calls `fetch()` with `Authorization: Bearer ...` and `X-Session-ID` headers and reads `Content-Disposition` + `.blob()`. If FastAPI returns a `302` redirect to an S3 presigned URL, cross-origin `fetch()` can fail on S3 CORS preflight or auth headers. **Instead, keep `/users/me/files/{id}/download` streaming the bytes from S3 through FastAPI (`StreamingResponse`)** with the existing `Content-Disposition` header — zero frontend changes, zero bucket public exposure, zero S3 CORS issues.
- **Effect on the system:**
  - **Durability:** 11-nines object durability across container restarts, autoscaling, and deployments.
  - **Disk Safety:** Prevents user uploads (up to 25 MB each) from filling up EC2/container root volumes.

#### 4.4 AWS IAM
- **Where it is used:**
  - **EC2 Instance Profile** or **ECS Task Role** attached to `api` (and workers if needed).
  - **ECS Task Execution Role** (if using ECS) for ECR image pulls, CloudWatch log shipping, and Secrets Manager / SSM Parameter Store secret injection.
  - **CI/CD Deploy Role** (GitHub Actions OIDC).
- **Why it is used:**
  - Eliminates hardcoded `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` values from `backend/.env` and Docker files. `boto3` automatically obtains short-lived rotating credentials from instance/task metadata (`IMDSv2`).
  - Enforces least privilege: the API role gets `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` scoped strictly to `arn:aws:s3:::bugx-uploads/public/avatars/*` and `private/user_files/*` — nothing else in your AWS account.
- **Effect on the system:**
  - **Security:** Blast radius of an app compromise is strictly limited to the uploads bucket prefix, with automatic credential rotation and zero runtime latency overhead.

#### 4.5 Amazon VPC
- **Where it is used:**
  - Network isolation wrapper around **ALB**, **API/Workers**, **Judge0**, **Redis**, and **RDS**:
    - **Public Subnets:** Application Load Balancer (ELB) + NAT Gateway (or NAT instance).
    - **Private App Subnet:** FastAPI `api`, `submission_worker`, `import_worker`, and `redis` (`6379` open ONLY to `api` & workers SG).
    - **Isolated Judge Subnet:** `judge0-server` + `judge0-workers` (`2358` open ONLY to `api` & `submission_worker` SG; outbound internet blocked or strictly unneeded since `ENABLE_NETWORK=false`).
    - **Private DB Subnet:** RDS PostgreSQL (`5432` open ONLY to `api`, `worker`, `import-worker`, and migration runner SG).
    - **S3 Gateway VPC Endpoint:** Free private route from app subnet to S3 without transiting NAT Gateway.
- **Why it is used:**
  - Currently `docker-compose.yml` exposes Postgres (`5432`), Redis (`6379`), and Judge0 (`2358`) on host ports. Leaving `judge0-server:2358` publicly reachable lets arbitrary internet callers execute code on your compute; exposing Redis lets attackers tamper with queues/rate limits/OTPs.
- **Critical Failure Guardrail (Outbound Internet):**
  - `api` and `import-worker` make outbound HTTPS calls to Google/GitHub/LinkedIn OAuth ([oauth_service.py](../backend/app/services/oauth_service.py)), OpenRouter ([resume_service.py](../backend/app/services/resume_service.py)), LeetCode/GFG/Codeforces ([platform_stats_service.py](../backend/app/services/platform_stats_service.py), importers), and SMTP ([email_service.py](../backend/app/services/email_service.py)).
  - If you place `api` and `import-worker` in a Private Subnet **without a NAT Gateway/Instance**, OAuth logins, problem imports, platform stats, AI resume analysis, and password-reset emails will all time out and fail.
- **Effect on the system:**
  - **Security:** Zero public exposure of internal stateful services or privileged Judge0 endpoints.
  - **Cost Note:** S3 Gateway Endpoint is free; NAT Gateway adds ~\$32/mo fixed cost (for budget/student setups, a single EC2 in a public subnet with strict Security Groups closing `2358`/`5432`/`6379` avoids NAT Gateway cost while keeping internal ports private).

#### 4.6 Amazon CloudWatch
- **Where it is used:**
  - **CloudWatch Logs (`awslogs` Docker/ECS log driver):** Captures stdout/stderr from `api`, `submission_worker`, `import_worker`, `judge0-server`, and `judge0-workers` into separate log groups with retention (e.g., 14–30 days).
  - **CloudWatch Metrics & Alarms (+ SNS email alerts):**
    - ALB `HTTPCode_Target_5XX_Count` & `UnHealthyHostCount`
    - EC2 / ECS `CPUUtilization` & `MemoryUtilization` (CloudWatch Agent on EC2 reports RAM/disk, which EC2 hypervisor metrics don't include by default!)
    - RDS `DatabaseConnections`, `FreeStorageSpace`, `CPUUtilization`
    - Optional custom metric from `submission_worker` or scheduled probe: Redis `LLEN submission_queue` depth & `/api/v1/problems/import/metrics`
- **Why it is used:**
  - Container logs vanish on restart; silent failures like Judge0 worker exhaustion (`available == 0`), Redis timeouts, or `submission_worker` exceptions are immediately searchable in one place.
- **Guardrail:** Ensure `ENV=production` is active (never ship dev logs or unredacted secrets to CloudWatch).
- **Effect on the system:**
  - **Observability:** Fast root-cause diagnosis across API → Redis → Worker → Judge0 → RDS with zero app-code risk.

---

### Tier 2 — Works Well *With Specific Architectural Guardrails*

#### 4.7 AWS ELB — Application Load Balancer (ALB)
- **Where it is used:**
  - Sits in front of FastAPI `api:8000` handling HTTPS (`443` via free ACM TLS cert), WebSocket upgrades (`wss://` for `/api/v1/battle/ws/{id}` and `/api/v1/stats/ws`), and HTTP routing.
- **Why it is used:**
  - Browsers running the HTTPS frontend (e.g., Vercel) cannot make insecure `http://` or `ws://` requests to a raw EC2 IP (mixed-content blocks). ALB gives clean `https://api.<domain>` + automatic SSL renewal, plus zero-downtime target swaps.
- **Exact Ways Scaling Behind ALB Will Break `bugX` Unless Guarded:**
  1. **Battle WebSockets split across `>= 2` API instances ([battle.py](../backend/app/routers/battle.py#L27-L62)):**
     - `scoring_service.py` publishes scoring/win events via Redis `battle_events`, which `start_redis_listener` fans out to all instances.
     - **However**, `connect_status` ([L875](../backend/app/routers/battle.py#L875), [L1130](../backend/app/routers/battle.py#L1130)), live code sync `state_update` ([L1046](../backend/app/routers/battle.py#L1046)), and `concede` ([L1096](../backend/app/routers/battle.py#L1096)) call local `manager.broadcast()` without Redis Pub/Sub. Two players in the same battle connected to different API instances will miss each other's updates — and ALB sticky sessions do **not** fix this because each player has a separate session cookie.
  2. **Online Users Count diverges across `>= 2` API instances ([main.py](../backend/app/main.py#L128-L136), [stats.py](../backend/app/routers/stats.py#L12-L94)):**
     - `app.state.active_users` and `stats_manager.active_connections` are per-process dicts.
     - Also `/api/v1/stats/ws` has no server heartbeat loop, so ALB's default **60s idle timeout** drops idle `/stats/ws` sockets (raise ALB idle timeout to `300s+` or add a heartbeat; note `battle.py` already pings every 15s!).
  3. **IP Rate Limiting breaks behind ALB ([main.py](../backend/app/main.py#L347-L362)):**
     - `_client_ip()` only checks `cf-connecting-ip`, falling back to `request.client.host`. Behind an AWS ALB (without Cloudflare), `request.client.host` is the **ALB's internal IP**, causing *all users globally* to share one `MAX_REQUESTS_PER_MINUTE_IP` bucket and trigger `429` errors for each other! Fix: extract the client IP appended by ALB in `X-Forwarded-For` (or keep Cloudflare proxy in front setting `CF-Connecting-IP`).
  4. **ALB Health Check vs `/api/v1/health` ([health.py](../backend/app/routers/health.py#L16-L31)):**
     - In production, `/api/v1/health` returns `503` if Judge0 or Redis has a brief blip. If ALB uses `/api/v1/health` for target health, ALB drains *all* API targets and takes down login, problems, resume, and visualizer! Use a lightweight process check (e.g., `/api/v1/health/live`) for ALB target registration and alert on `/api/v1/health` via CloudWatch.
- **Safe way to deploy ELB immediately:**
  - Start with **ALB → 1 API target** (fixes HTTPS/WSS + domain + buffering with zero split-state bugs), fix `_client_ip()` for `X-Forwarded-For`, and add a lightweight liveness endpoint before scaling to `2+` API replicas.

#### 4.8 Amazon ECS (Elastic Container Service)
- **Where it is used:**
  - Runs containerized `api`, `submission_worker`, and `import_worker` services independently using [backend/Dockerfile](../backend/Dockerfile), with `EMBEDDED_WORKERS=false` in the `api` Task Definition.
- **Why it is used:**
  - Decouples API traffic scaling from submission-worker scaling (e.g., scale `submission_worker` tasks up on `submission_queue` backlog without multiplying API instances or duplicating embedded workers).
  - Integrates natively with IAM Task Roles, ALB target groups, and CloudWatch `awslogs`.
- **CRITICAL CONSTRAINT — Fargate vs EC2 Launch Type:**
  - ❌ **ECS Fargate CANNOT run Judge0 (`judge0-server`, `judge0-workers`):** Fargate forbids `privileged: true` and host `/sys/fs/cgroup` mounts. Putting Judge0 into a Fargate Task Definition fails task startup immediately.
  - ✅ **Working ECS Topology:** Run `api`, `submission_worker`, and `import_worker` on **ECS (Fargate or EC2)**, and point `JUDGE0_URL` to **Judge0 running on EC2** (standalone EC2 or ECS-on-EC2 capacity provider) inside the same VPC.
- **Effect on the system:**
  - **Maintainability:** Clean rolling deploys via ECR + ECS without SSHing into servers, **provided** S3 is integrated first (since ECS tasks have ephemeral storage) and `EMBEDDED_WORKERS=false` is set on the API task.

---

### Tier 3 — Do NOT Use for Core `bugX` Runtime (Will Cause Failures / Rewrites)

#### 4.9 AWS Lambda
- **Why moving `bugX` core onto Lambda causes system failure:**
  1. **Judge0 / Code Execution Impossible:** Lambda's sandbox forbids `privileged: true`, Docker-in-Docker, and cgroup mounts. Falling back to `LocalExecutor` is blocked in production by [config.py](../backend/app/core/config.py#L204-L208), lacks `g++`/`javac`/`node` runtimes in Python Lambda, and is insecure for untrusted code.
  2. **WebSockets Break (`battle.py`, `stats.py`):** FastAPI `@router.websocket` endpoints and the persistent `start_redis_listener` background task ([main.py](../backend/app/main.py#L59)) cannot live inside stateless Lambda invocations; supporting them requires rewriting the WS layer onto API Gateway WebSocket API + DynamoDB/Redis connection mapping.
  3. **Workers Break (`submission_worker.py`, `import_worker.py`):** Both workers run infinite polling loops (`brpoplpush` / `brpop`) with 30-second background Redis lease refresh tasks ([submission_worker.py](../backend/app/workers/submission_worker.py#L131-L253)). Lambda has a 15-minute ceiling, freezes background coroutines between invocations, and will drop active job leases.
  4. **25 MB File Uploads Break:** API Gateway + Lambda synchronous body limits cap at **6 MB** (payload limit), breaking `MAX_UPLOAD_BYTES = 25 MB` ([config.py](../backend/app/core/config.py#L116)) and `10 MB` resume uploads ([resume.py](../backend/app/routers/resume.py#L23)).
  5. **DB Pool & Lifespan Overhead:** FastAPI's `lifespan` runs column checks, problem seeding, and `asyncpg` pool creation ([main.py](../backend/app/main.py#L33-L99)). Concurrent Lambda cold starts will spike latency and risk exhausting RDS `max_connections` unless you insert RDS Proxy.
- **Where Lambda *CAN* be added safely without touching core `bugX`:**
  - **Scheduled Ops Cron (EventBridge → Lambda):** Periodically poll `/api/v1/health` and Redis queue depth and emit custom CloudWatch metrics/alerts, or clean up orphaned temporary artifacts.
  - **Async S3 Post-Processing:** Trigger a tiny Lambda on `s3:ObjectCreated:*` under `public/avatars/*` to strip EXIF metadata and generate optimized thumbnails.

---

## 5. Safe Phased Integration Plan (Recommended Order)

| Phase | AWS Services | Code Changes Required | Risk Level | Outcome |
|---|---|---|---|---|
| **Phase 1: Stable Production Host** | **VPC + EC2 + RDS + IAM + CloudWatch** | **0 app code changes** (`.env` / Compose config only; ensure `asyncpg` `?ssl=require` vs Alembic `?sslmode=require`) | **Very Low** | Moves off `LocalExecutor`/free PaaS into isolated Judge0 on EC2 (`ENV=production`, `USE_LOCAL_JUDGE=false`, `RATE_LIMIT_FAIL_OPEN=false`), durable RDS Postgres, private DB/Redis/Judge0 security groups, centralized CloudWatch logs. |
| **Phase 2: Durable Uploads** | **S3 (+ IAM Policy)** | **Small** (`boto3` + `STORAGE_BACKEND=local\|s3` in `upload_service.py` & `user_service.py`, streaming S3 download in `download_file`) | **Low** | Fixes ephemeral disk loss for avatars and private study files while keeping local dev/pytest zero-AWS and `frontend` untouched. |
| **Phase 3: HTTPS Edge & Decoupled Scaling** | **ELB (ALB) + ECS** *(API & Workers; Judge0 stays on EC2)* | **Small before multi-replica:** parse ALB `X-Forwarded-For` in `_client_ip()`, add `/health/live`, set `EMBEDDED_WORKERS=false`. **Medium for `API >= 2`:** route all `battle.py` broadcasts via Redis Pub/Sub & move `active_users` to Redis. | **Medium** | Production HTTPS/WSS domain on AWS, zero-downtime deploys, and independent autoscaling of `submission_worker` tasks on ECS. |
| **Phase 4: Optional Serverless Add-ons** | **Lambda** | **0 core app changes** (standalone Lambda handler) | **Very Low** | EventBridge health/queue metrics monitor or S3 avatar image optimization without risking core runtime stability. |

---

## 6. Pre-Integration Verification Checklist

Before flipping `ENV=production` on AWS, verify every item below:

- [ ] **Judge0 Isolation:** `USE_LOCAL_JUDGE=false`, `JUDGE0_URL` points to private VPC EC2 (`:2358`), `2358` is blocked from `0.0.0.0/0` in Security Group, and `/api/v1/health` reports `"judge0": "ok"`.
- [ ] **EC2 Sizing:** Judge0 host has at least **4 GB RAM** (`t3.medium`+) so C++/Java compilation doesn't OOM.
- [ ] **Database SSL & Migrations:** `DATABASE_URL` uses `postgresql+asyncpg://...?ssl=require` and `ALEMBIC_DATABASE_URL` uses `postgresql+psycopg2://...?sslmode=require`.
- [ ] **Redis Reachability:** `REDIS_URL` points to private VPC Redis or TLS `rediss://`, `RATE_LIMIT_FAIL_OPEN=false`, and `backend/app/core/config.py` production checks pass on startup.
- [ ] **Worker Mode:** `EMBEDDED_WORKERS=false` whenever running separate `worker` / `import-worker` containers (avoids duplicate embedded worker loops inside API containers).
- [ ] **Outbound Internet:** `api` and `import-worker` subnets have outbound internet (for OAuth, OpenRouter, LeetCode/GFG scrapers, and SMTP/SES).
- [ ] **CORS & OAuth URLs:** `CORS_ORIGINS`, `FRONTEND_URL`, and `BACKEND_URL` match your HTTPS production domains, and Google/GitHub/LinkedIn OAuth callback URLs are updated to `{BACKEND_URL}/api/v1/auth/oauth/{provider}/callback`.
- [ ] **Proxy IP & ALB Timeouts:** `_client_ip()` trusts ALB `X-Forwarded-For` (or Cloudflare `CF-Connecting-IP`) before enabling `MAX_REQUESTS_PER_MINUTE_IP` behind ELB; ALB idle timeout set to `>= 300s` (or heartbeat added to `/api/v1/stats/ws`).
- [ ] **Frontend `/proxy/*` Preserved:** Keep frontend on Vercel (`frontend/vercel.json`) or configure matching reverse-proxy rewrites if hosting frontend on S3 + CloudFront, otherwise X AI and AI Coach `/proxy/*` calls will fail.
