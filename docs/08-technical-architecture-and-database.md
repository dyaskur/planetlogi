# 08 — Technical Architecture, Database Schema, API Contracts & Deployment

> **Owner Tracks**: `INFRA`, `DB`, `BE`, `FE`, `QA`  
> **Scope**: Polyglot monorepo layout (**Static Vite + React PWA** on **Cloudflare Pages** + **Go API/Workers** via **Docker/Coolify**), full PostgreSQL (`sqlc`/`goose`) data model, Redis real-time patterns, OpenAPI 3.1 contract sync, deployment topology, PWA caching, and CI/CD.

---

## 1. System Architecture & Monorepo Layout

PlanetLogi combines a **static edge-deployed React SPA/PWA** (zero frontend server cost, sub-20ms edge loads across Indonesia & SEA via **Cloudflare Pages**) with a **high-concurrency Golang backend** (REST API + SSE/WebSocket + `asynq` Redis workers + authoritative Math Engine) running in lightweight Docker containers.

```text
planetlogi/
├── apps/
│   ├── web/                     # Vite + React 19 + TypeScript + TanStack Router + Tailwind + i18next + vite-plugin-pwa (Static → Cloudflare Pages `planetlogi`)
│   ├── admin/                   # Isolated Vite + React 19 SPA for staff CMS, support triage & school onboarding (no PWA → Cloudflare Pages `planetlogi-admin` + `/api/*` proxy)
│   └── api/                     # Go 1.27+ (Chi + Huma OpenAPI 3.1 + pgx/v5 + sqlc + goose + go-redis + asynq; module github.com/dyaskur/planetlogi)
│       ├── cmd/
│       │   ├── server/          # HTTP API + SSE/WebSocket binary
│       │   ├── worker/          # asynq background workers & cron scheduler binary
│       │   └── seed/            # Curriculum, demo users & bilingual content seeder CLI
│       ├── db/
│       │   ├── migrations/      # Timestamped goose SQL migrations
│       │   └── queries/         # Type-safe sqlc SQL query files
│       └── internal/
│           ├── db/              # sqlc generated Go database layer
│           ├── mathengine/      # Server-authoritative Procedural Generator, Grader & TTS Verbalizer
│           ├── platform/        # Auth/JWT/OTP, TimeWindowService, Economy Ledger, R2 client, Logging
│           └── modules/         # Isolated per-feature packages (daily_orbit, streak, training, academy, stories, social, brain_galaxy, ...)
├── packages/
│   ├── api-client/              # Auto-generated TypeScript types & typed fetch client from Go OpenAPI 3.1 (`openapi-typescript`)
│   ├── auth/                    # Per-instance session store factory & pure role predicates shared by web & admin
│   ├── ui/                      # PlanetLogi Galaxy Design System components (Radix UI + Tailwind)
│   ├── i18n/                    # Namespaced EN/ID locale JSONs + CI key parity checker
│   ├── brain-games/             # 5-Zone HTML5 Canvas/SVG cognitive mini-games bundle
│   └── config/                  # Shared ESLint, Prettier, TypeScript configs
├── content/                     # Version-controlled JSON/YAML seeds (curricula, questions, stories, badges, super-sight)
├── tests/                       # Playwright E2E, k6 load tests, security test suites
└── docker/                      # Local dev Docker Compose (PostgreSQL 16, Redis 7, MinIO S3) + Production Dockerfiles
```

### High-Level Component & Deployment Diagram
```mermaid
flowchart LR
    Client["Student / Parent / Teacher Browser & PWA (Tablet / Laptop / Mobile)"]
    AdminClient["Staff Browser (ADMIN / CONTENT_EDITOR)"]
    CFPages["Cloudflare Pages — planetlogi (planetlogi.yaskur.net)"]
    CFAdminPages["Cloudflare Pages — planetlogi-admin (admin.planetlogi.yaskur.net + /api/* proxy)"]
    CFR2["Cloudflare R2 + CDN (Stories, TTS Audio, Videos, DB Backups — $0 Egress)"]
    GoAPI["Go API Container (Chi/Huma + Auth + MathEngine + SSE/WS — api.yaskur.net)"]
    GoWorker["Go Worker Container (asynq: Leaderboards 5m, Midnight Streak, Rollover, Emails)"]
    PG[("PostgreSQL 16 (Primary Data + ACID Ledger + JSONB)")]
    Redis[("Redis 7 (Leaderboard ZSET, 25m Brain Timers, Rate Limit, asynq Queue)")]

    Client -->|"Static HTML/JS/CSS (<20ms Edge)"| CFPages
    Client -->|"Illustrations / TTS / Video"| CFR2
    Client -->|"REST / SSE / WS (Host-only HttpOnly Cookie)"| GoAPI
    AdminClient -->|"Isolated SPA (No PWA)"| CFAdminPages
    CFAdminPages -->|"/api/* proxy (Host-only HttpOnly Cookie)"| GoAPI
    GoAPI --> PG
    GoAPI --> Redis
    GoAPI --> CFR2
    GoWorker --> PG
    GoWorker --> Redis
    GoWorker --> CFR2
```

---

## 2. Locked Production Tech Stack

| Layer | Technology | Rationale |
|---|---|---|
| **Frontend / Static PWA** | **Vite + React 19 + TypeScript + TanStack Router + Tailwind CSS + Radix UI + `vite-plugin-pwa`** | Ultra-fast builds, clean SPA dynamic routes on Cloudflare Pages, native PWA offline shell, tiny mobile bundles |
| **Frontend i18n** | **`i18next` + `react-i18next`** (`en` & `id` namespaced JSONs) | Zero-SSR-friction static localization, ICU plurals, conflict-free per-feature locale files |
| **State & Data Fetching** | **TanStack Query + Zustand** | Optimistic UI for Question Player & 4 Math Tools, instant SP/AC cache invalidation |
| **Math Rendering & Games** | **KaTeX + Custom Interactive SVG + HTML5 Canvas** | Instant fraction/equation rendering, Bar Model Builder, stylus Sketchpad, 60fps Brain Galaxy mini-games |
| **API Contract Sync** | **OpenAPI 3.1 (Huma in Go) → `openapi-typescript`** (`packages/api-client/`) | Single source of truth between Go backend and React frontend; zero manual DTO drift across parallel agents |
| **Backend API & Math Engine** | **Go 1.27+ (Chi + Huma)** + `internal/mathengine/` | ~40 MB RAM footprint, handles 5,000+ CCU on a single VPS, server-authoritative grading & question generation (`go.mod`: `go 1.27.0`) |
| **Database & Migrations** | **PostgreSQL (`postgres:19-alpine` in Docker Compose; `16-alpine` in CI/DR drills) + `pgx/v5` + `sqlc` + `goose`** | Pure SQL migrations, compile-time type-safe queries, rock-solid ACID `SELECT ... FOR UPDATE` coin ledgers (see `docs/10` major-version parity note) |
| **Cache, Queues & Rankings** | **Redis 7 + `go-redis/v9` + `asynq`** | Sub-50ms Sorted Set leaderboards, 25-min Brain Galaxy timers, 5-min refresh jobs, midnight streak cron |
| **Real-Time** | **Server-Sent Events (SSE) / `coder/websocket`** | Live login SP ticker, incoming Star Duels, and notification bell updates |
| **Media & Storage** | **Cloudflare R2 + Cloudflare CDN** | `$0` egress fees for 20-page Planet Stories, cached neural TTS MP3s, videos, and daily DB backups |
| **Payments (Phase 5 Deferred)** | **Midtrans / Xendit (IDR)** + **Stripe (Global USD)** | Indonesian QRIS/VA/e-Wallet + global cards, gated behind `BILLING_ENABLED=false` during Phases 0–4 |
| **Testing & CI/CD** | **`go test` + Vitest + Playwright + k6 + GitHub Actions** | Fast Go/TS CI checks, bilingual E2E across mobile/tablet/desktop, 5,000-CCU load testing |

---

## 3. Core PostgreSQL Database Schema (`apps/api/db/migrations/`)

Managed via timestamped **`goose` SQL migrations** embedded by `apps/api/db/embed.go` with type-safe Go queries generated by **`sqlc`**. As of PR #50 (`e108402`), `dbmigrations.Up` runs with **`goose.WithAllowMissing()`** so disjoint migrations merged from parallel feature branches with earlier timestamps apply cleanly against already-upgraded databases (e.g., `202612230101`/`202612230201` on a VPS already at `202612230301`). The 12 embedded migrations span `202611260001_init_schema.sql` through `202612240201_billing_privacy_review_fixes.sql`, including `202612240101_brain_galaxy_legacy_continuity.sql` (additive unverified legacy high-score/backfill continuity for Brain Galaxy).

### 3.1 Identity, Schools & Subscriptions
- `user_accounts` (`id`, `role: PARENT|TEACHER|SCHOOL_ADMIN|ADMIN|CONTENT_EDITOR`, `email`, `phone`, `password_hash`, `otp_enabled`, `preferred_locale`, `timezone`, `created_at`)
- `schools` (`id`, `name`, `country_code`, `academic_rollover_month`, `academic_rollover_day`, `license_seats`, `active_until`)
- `classrooms` (`id`, `school_id`, `teacher_id`, `name`, `grade`, `academic_year`, `leaderboard_enabled`)
- `student_profiles` (`id`, `parent_account_id`, `school_id?`, `classroom_id?`, `login_id` UNIQUE, `password_hash`, `first_name`, `masked_display_name`, `grade` [1..6], `birthday?`, `gender?`, `preferred_locale`, `timezone`, `avatar_pack_id`, `avatar_item_id`, `astro_buddy_config` JSONB, `astro_buddy_name`, `crew_code` UNIQUE 9-digit, `daily_orbit_tier` [ELEMENTARY|INTERMEDIATE|ADVANCED|MASTER], `active_daily_curricula_by_subject` JSONB, `active_duel_curricula_by_subject` JSONB, `brain_galaxy_daily_cap_sec` DEFAULT 1500, `brain_galaxy_window_start`, `brain_galaxy_window_end`, `next_promotion_date`, `is_alumni`, `graduated_academic_year`, `credential_version` [>=1], `credential_rotated_at?`, `credential_rotated_by?`)
- `subscriptions` (`id`, `owner_type: FAMILY|SCHOOL`, `owner_id`, `plan_code`, `status`, `provider`, `external_id`, `current_period_start`, `current_period_end`)

### 3.2 Subjects, Curriculum, Questions & Attempts (Multi-Subject Ready)
> **Multi-Subject Extensibility**: Launch ships with `math` (`is_active = true`) while all curriculum, daily challenge, streak, academy, quiz, story, duel, leaderboard, and brain-game tables are scoped by `subject_id` so adding `science`, `english`, or other subjects later requires **zero breaking schema migrations**.
- `subjects` (`id`, `code` UNIQUE [`math`, `science`, `english`, ...], `translations` JSONB, `is_active` [only `math` active at launch], `sort_order`)
- `curricula` (`id`, `subject_id`, `code`, `translations` JSONB, `sort_order`, `is_active`)
- `topics` (`id`, `curriculum_id`, `grade`, `category: CORE|WORD_PROBLEM|CHALLENGING|HOTS|EXPLORER`, `translations` JSONB, `sort_order`)
- `skills` (`id`, `canonical_code`, `topic_id`, `difficulty` [1..5], `heuristic_code?`, `age_band?`, `video_tutorial_urls` JSONB, `translations` JSONB)
- `questions` (`id`, `code` UNIQUE, `subject_id`, `skill_id`, `kind: STATIC|PROCEDURAL`, `grade`, `difficulty` [1..5], `input_type`, `heuristic_code?`, `template_config` JSONB, `translations` JSONB, `media` JSONB, `grading_rule` JSONB, `status: DRAFT|IN_REVIEW|PUBLISHED|ARCHIVED`, `version`)
- `question_attempts` (`id`, `student_id`, `subject_id`, `question_id`, `question_seed?`, `skill_id`, `mode: DAILY_ORBIT|GALAXY_TRAINING|SPACE_ACADEMY|ASTRO_QUIZ|ASSIGNMENT|STAR_DUEL|SUNDAY_METEOR`, `session_id`, `submitted_answer` JSONB, `is_correct`, `is_skipped`, `is_first_check`, `time_spent_ms`, `created_at`)
- `student_skill_stats` (`student_id`, `skill_id`, `recent_window_count`, `recent_correct_count`, `proficiency_pct`, `proficiency_tier`, `best_session_score` [0..10], `best_stars` [0..3], `updated_at`)

### 3.3 Daily Orbit, Streaks, Academy, Quizzes & Assignments
- `daily_orbit_sessions` (`id`, `student_id`, `subject_id`, `local_date` DATE, `tier`, `questions_json` JSONB [10 slots with status/points], `change_question_used` [0..3], `correct_count`, `total_sp_earned`, `completed_at?`) — UNIQUE `(student_id, subject_id, local_date)`
- `student_streaks` (`student_id`, `subject_id`, `current_streak`, `longest_streak`, `cryo_shields` [0..3], `nova_pet_stage`, `last_completed_local_date`, `reminder_enabled`, `push_subscription` JSONB) — PK `(student_id, subject_id)`
- `streak_calendar_days` (`student_id`, `subject_id`, `local_date`, `status: COMPLETED|FROZEN|MISSED`) — UNIQUE `(student_id, subject_id, local_date)`
- `academy_topics` (`id`, `subject_id`, `grade`, ...), `academy_lessons` (`topic_id`, `age_band`, `story_video_urls` JSONB, `concept_video_urls` JSONB, `do_and_learn_question_ids` TEXT[], `self_check_items` JSONB)
- `academy_lesson_progress` (`student_id`, `lesson_id`, `stage_states` JSONB, `saved_draft_answers` JSONB, `star_scrolls_earned`, `completion_pct`)
- `astro_quiz_papers` (`id`, `subject_id`, `category: ESSENTIAL|TOP_SCHOOL|HOTS`, `grade`, `code`, `question_ids` TEXT[], `translations` JSONB)
- `astro_quiz_attempts` (`id`, `student_id`, `paper_id`, `status: IN_PROGRESS|SUBMITTED`, `elapsed_sec`, `draft_answers` JSONB, `score`, `submitted_at`, `supply_pod_week_key?`)
- `assignments` (`id`, `subject_id`, `assigned_by_role: SYSTEM|PARENT|TEACHER`, `assigned_by_id`, `title`, `question_ids` TEXT[], `due_date`, `academic_year`, `reward_ac`)
- `student_assignments` (`assignment_id`, `student_id`, `status: INCOMPLETE|COMPLETE`, `progress_count`, `score`, `completed_at`)

### 3.4 Economy, Stories, Badges, Social, Super Nova & Brain Galaxy
- `student_wallets` (`student_id` PK, `total_sp`, `astro_coins`, `pilot_xp`, `pilot_level` [1..100], `total_star_scrolls`, `updated_at`)
- `currency_transactions` (`id`, `student_id`, `subject_id?`, `currency: SP|AC|XP|SCROLL|S_PTS`, `delta`, `balance_after`, `source_type`, `source_id`, `idempotency_key` UNIQUE, `created_at`)
- `story_planets` (`id`, `subject_id`, `grade`, `code`, `translations` JSONB), `story_chapters` (`id`, `planet_id`, `chapter_index`, `unlock_cost_ac`, `pages_json` JSONB), `student_story_unlocks` (`student_id`, `chapter_id`, `last_page_read`)
- `daily_badge_templates` (`day_of_year` [1..366], `translations` JSONB, `artwork_url`), `student_daily_badges` (`student_id`, `local_date`, `tier` [1..4], `unlocked_via_ac`)
- `star_crews` (`id`, `name`, `created_by_student_id`), `star_crew_members` (`crew_id`, `student_id`, `joined_at`)
- `star_duels` (`id`, `subject_id`, `challenger_id`, `opponent_id`, `match_type: CLASSMATE|CREW|RANDOM`, `grade`, `question_ids` JSONB, `challenger_score`, `opponent_score`, `status`, `local_date`, `created_at`)
- `super_nova_attempts` (`id`, `student_id`, `subject_id`, `mode: SUPER_SIGHT|SUPER_WARP`, `is_practice`, `score`, `week_key`, `metadata` JSONB, `created_at`)
- `brain_galaxy_daily_trackers` (`student_id`, `local_date`, `used_ms`), `brain_galaxy_daily_unlocks` (`student_id`, `local_date`, `game_id`, `unlocked_at`), `brain_galaxy_game_sessions` (server-issued `seed`, `status`, `close_reason`, `window_end_at`, `last_seen_at`, `last_accounted_at`, `accounted_ms`, `verified_score`, `score_finalized`), `brain_galaxy_high_scores` (transcript-verified `best_score`), plus `brain_galaxy_legacy_high_scores` / `brain_galaxy_legacy_backfills` for one-time, unverified pre-authority continuity
- `question_feedback` (`id`, `student_id`, `question_id`, `seed?`, `locale`, `category`, `message`, `status: OPEN|FIXED|DISMISSED`, `created_at`)
- `audit_logs` (`id`, `actor_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `diff_json` JSONB, `created_at`)

### 3.5 School/Teacher Relational Cutover & Evidence
- `schools` adds `timezone` (IANA, default `Asia/Jakarta`); `school_memberships`, `classrooms`, `student_profiles`, `classroom_bulk_assignments`, `classroom_bulk_assignment_deliveries`, and `school_academic_rollovers` persist authoritative school workflows. Delivery links map each bulk assignment to real student `phase2_state (module='assignments')` records.
- `school_legacy_cutover (scope, key, source_sha256, summary JSONB, completed_at)` records the immutable SHA-256 and counts of a cutover of legacy `shared_state (scope='school_portal', key='state_v1')`. The legacy row itself is preserved untouched. Backfill runs transactionally under an advisory lock, uses deterministic UUIDs (`uuid.NewSHA1`) for legacy schools/classrooms/students/assignments, canonicalizes school names case-insensitively (trim + lowercase) to deduplicate case variants and avoid duplicate rollover receipts/counting, locks legacy synthetic credentials (`!locked-legacy-student`), preserves usernames/rosters/wallets/assignment headers/rollover receipts, expands templates only for valid grade skills, and fails closed if the snapshot changes after cutover. `cmd/seed` runs core seeding before cutover so the opt-in demo teacher exists for legacy `teacherId: "teacher-1"` bindings; reruns with an existing marker reconcile any `NULL` legacy classroom teacher bindings to `DemoTeacherUUID`. For multi-school snapshots, legacy global rollover counts are not attributed to arbitrary schools: per-school receipts keep `0` promoted/alumni and the aggregate totals are recorded honestly in `summary.rolloverAggregates` (`scope: multi_school_aggregate_unattributed`, `attributedPerSchool: false`). Startup (`cmd/server`), seed (`cmd/seed`), and every relational school service operation guard the cutover before relational reads/writes.
- **Forward-only migration recovery**: Both school/teacher migrations fail closed on `goose Down` with `RAISE EXCEPTION` and contain no destructive rollback DDL/DML. Recover by restoring a verified pre-migration backup/PITR or shipping a forward corrective migration; never drop tracking tables/evidence or promote-grade state. See docs/06 §2.1.1.
- **Credential recovery**: `POST /api/v1/teacher/classes/{classId}/students/{studentId}/reissue-credentials` keeps the existing student id/`login_id`, updates `password_hash` (bcrypt only) and `credential_version`/`credential_rotated_at`/`credential_rotated_by` in one locked transaction, writes `SCHOOL_STUDENT_CREDENTIAL_REISSUED` audit evidence without plaintext, and returns the one-time password once to the teacher UI.
- **Grade race safety**: Academic rollover locks `schools -> classrooms -> student_profiles` then updates `student_profiles.grade`/`daily_orbit_prefs.grade`; Daily Orbit locks `student_profiles` and re-reads its authoritative grade inside the same transaction before writing prefs, preventing stale principal grades from reverting promotions.
- **API contract freshness in CI**: `.github/workflows/ci.yml` includes a `contract-sync` job that regenerates `go run ./cmd/openapi`, diffs `packages/api-client/openapi.json`, runs `openapi-typescript` (`pnpm --filter @planetlogi/api-client gen`), and fails if `packages/api-client/src/schema.d.ts` drifts.

---

## 4. API Design, Cookie Auth & Real-Time Patterns (`/api/v1/*`)

- **Conventions**: Versioned REST JSON (`/api/v1/...`), RFC 9457 / standardized error envelope `{ code, messageKey, details }`, cursor pagination on lists, OpenAPI 3.1 auto-exported from Go (`Huma`) → `packages/api-client/`.
- **Host-Isolated Per-Portal Auth (Multi-Portal Rollout #264 / #269)**:
  - Web app: `https://planetlogi.yaskur.net` (Cloudflare Pages, `planetlogi`) calling `https://api.yaskur.net` (or its own `/api/*` proxy after cutover).
  - Admin app: `https://admin.planetlogi.yaskur.net` (separate Cloudflare Pages project `planetlogi-admin`) calling same-origin `/api/*`, forwarded by a Cloudflare Pages Function (`apps/admin/functions/api/[[path]].ts`) to the **same Go API** (`https://api.yaskur.net`).
  - Auth uses **host-only `HttpOnly; Secure; SameSite=Lax`** cookies (`COOKIE_DOMAIN=` empty, omitting `Domain`) — `pl_access` at `Path=/` and `pl_refresh` at `Path=/api/v1/auth` — plus exact `ALLOWED_ORIGINS` and proxy-level same-origin CSRF checks (`Cache-Control: no-store, private`, separate `Set-Cookie` headers, zero CORS headers). This keeps browser sessions isolated per portal host and avoids `localStorage` token XSS exposure.
  - **Session renewal (#297)**: the access token lasts 15 minutes and the refresh token 14 days. A refresh token works once and is then replaced. For 60 seconds after that, a second use returns the token that replaced it, as long as that one is unused, so two tabs or a lost reply don't sign anyone out and a session never has two live refresh tokens. A later use is refused but does not end the session. Sign-out and a password reset end the session at once, also within the 60 seconds. In the browser, tabs of one site renew one after another (Web Locks), and check `/auth/me` before they treat the session as over.
  - Legacy note: do **not** set `Domain=.planetlogi.com` / parent-domain cookies; see [admin-deployment-runbook.md](./admin-deployment-runbook.md) for deployment and rollback steps.
- **Key Route Groups**:
  - `/auth/*` — login, refresh, logout, OTP request/verify
  - `/dashboard` — single aggregated bootstrap payload (profile, wallet, streak, active notifications count, pillar summaries)
  - `/daily-orbit/*` — `GET /today`, `POST /submit`, `POST /skip`, `POST /change-question`, `PATCH /tier`, `PATCH /curricula`
  - `/streak/*` — `GET /status`, `GET /calendar`, `POST /reminder`
  - `/training/*` — curricula, topics, skills (high-score + proficiency), HOTS wheel, practice sessions
  - `/academy/*` — topics, lessons, `POST /do-learn/save`, `POST /do-learn/check`, `PATCH /self-check`
  - `/astro-quiz/*` — papers, start/save/submit, `GET /:id/print`
  - `/assignments/*` — student list, parent builder endpoints
  - `/stories/*` — planets, localized chapters, `POST /chapters/:id/unlock` and progress bookmarks. Edit `content/stories/g1-g6-planet-stories.json`, then run `go generate ./internal/modules/stories` from `apps/api` and commit both copies. The API embeds the validated catalog. Keep chapter codes stable because unlocks and bookmarks use them across locales.
  - `PUT /customization/buddy` saves the approved configuration in both student profile and customization state in one transaction, preserving badges. `GET /showcase?grade=1` reads saved creations and live wallet SP from PostgreSQL, preferring customization state over the profile copy; `grade=0` returns all grades, capped at 50 entries. Ties use student ID internally. The response excludes IDs, raw surnames and submitted name strings. The legacy shared showcase row is ignored.
  - `/super-nova/*`, `/star-duels/*`, `/star-crew/*`, `/leaderboard/*`, `/events/*`, `/achievement/daily-badges/*`, `/brain-galaxy/*`
  - `/reports/*` — proficiency & high-score reports
  - `/parent/*`, `/teacher/*` (including `POST /teacher/classes/{classId}/students/{studentId}/reissue-credentials`), `/admin/*`, `/billing/*`, `/tts/*`
- **Redis Leaderboard Key Pattern**:
  - `lb:{subjectCode}:{challengeType}:{periodKey}:{scope}:{scopeId}:{grade}` → Redis `ZSET` (`member = studentId`, `score = points`)
  - Refreshed every 5 minutes by Go `asynq` periodic worker + instant delta increment for student's own rank display.

---

## 5. Deployment Topology & Infrastructure Strategy

### Primary Target (Phase 0–4 — Lean, Ultra-Fast, Zero Lock-In)
| Component | Hosting Target | Region & Cost Profile |
|---|---|---|
| **Static Frontend & PWA (`apps/web`)** | **Cloudflare Pages** (`planetlogi`, `planetlogi.yaskur.net`) | Global Edge incl. Jakarta & Singapore PoPs — **`$0`/mo**, unlimited bandwidth, built-in SPA fallback, prerendered `/en` & `/id` marketing routes, edge `/en/admin` and `/id/admin` (+ subpaths) redirect worker |
| **Admin Portal SPA (`apps/admin`)** | **Cloudflare Pages** (`planetlogi-admin`, `admin.planetlogi.yaskur.net`) | Separate Pages project with no PWA, first-party `/api/*` Pages Function proxy, host-only cookies, and `X-Robots-Tag: noindex, nofollow` |
| **Go API + Go `asynq` Worker + PostgreSQL + Redis** | **VPS Docker Compose** *(live deployment on `api.yaskur.net` via `deploy.yml`; `api.planetlogi.com` planned; optional Coolify/Railway/Fly.io)* | **Singapore (`sin`) or Jakarta (`cgk`)** — ~\$15–\$35/mo on VPS (4–8 GB RAM handles 5,000+ CCU easily in Go!) |
| **Media, Stories, TTS & Daily DB Backups** | **Cloudflare R2 + Cloudflare CDN** (`assets.planetlogi.com`) | **`$0` egress**, automated encrypted daily `pg_dump` uploaded via Coolify/cron to R2 |
| **DNS, TLS & DDoS Protection** | **Cloudflare DNS + Proxy** | Automatic SSL, WAF rate-limit rules, bot filtering |

### High Availability, Load Balancing & Automatic Failover (Multi-VPS Ready)
- **Frontend & Media (`planetlogi.com`, `assets.planetlogi.com`)**: Inherently multi-region HA via **Cloudflare Pages** and **Cloudflare R2** (unaffected if any VPS goes down).
- **Multi-VPS Active-Active / Failover Topology** (activate seamlessly when scaling beyond 1 VPS):
  - **Load Balancer**: **Cloudflare Load Balancing** (or VPC Cloud Load Balancer) in front of `VPS-1` (Singapore) and `VPS-2` (Singapore/Jakarta), polling `GET /readyz` every 15–60s and routing traffic away automatically on failure. Managed from a single **Coolify Multi-Server** dashboard.
  - **HA Data Layer Requirement**: For true zero-downtime failover when `VPS-1` goes down, **PostgreSQL** and **Redis** MUST be decoupled from application VPS nodes onto **Managed HA** (primary + automatic standby failover, e.g., Managed PostgreSQL HA + Managed Redis HA) rather than colocated on `VPS-1`.
- **4 Mandatory HA-Ready Engineering Rules (Enforced from `P0-01`)**:
  1. **Health & Readiness Endpoints**: Go API exposes `GET /healthz` (process liveness) and `GET /readyz` (verifies PostgreSQL `SELECT 1` + Redis `PING`, returning `503` on dependency outage so the load balancer ejects unhealthy nodes immediately).
  2. **100% Stateless Go API**: Never store sessions, uploaded media, or mutable business state in local VPS RAM or local disk; all state lives in PostgreSQL, Redis, or Cloudflare R2.
  3. **Redis Pub/Sub for Cross-Node Real-Time**: SSE and WebSocket events (live SP feed, Star Duel invites, notification bell) MUST fan out via **Redis Pub/Sub** so students connected to `VPS-2` receive events triggered on `VPS-1`.
  4. **Distributed-Safe Workers & Graceful Shutdown**: `asynq` workers rely on Redis distributed locks (safe to run across multiple VPS nodes without duplicate job execution), and both `server` and `worker` binaries handle `SIGINT`/`SIGTERM` cleanly to drain in-flight requests before container exit.

### Observability, Metrics Protection & Privacy-Aware Logging
*(Note: there is no separate `docs/08-architecture-deployment-and-ci.md`; deployment observability topology and privacy boundaries are documented here.)*

#### Scrape Topology & Target Availability
The production compose file (`docker/docker-compose.prod.yml`) runs a single-VPS topology (`postgres`, `redis`, `api`, `worker`, and profiled `seed`), binding the API port strictly to host loopback (`127.0.0.1:18080:8080`). Monitoring is attached via the companion overlay `docker/monitoring/docker-compose.monitoring.yml` on the shared Docker bridge network (binding Prometheus `127.0.0.1:9090:9090` and Grafana `127.0.0.1:3000:3000` loopback-only):

```bash
docker compose --env-file .env.prod \
  -f docker/docker-compose.prod.yml \
  -f docker/monitoring/docker-compose.monitoring.yml \
  up -d
```

| Target | Availability | Scrape / Probe Mechanism | Notes |
|---|---|---|---|
| `api:8080` (`job="planetlogi-api"`) | **Available** | `GET /metrics` (or `127.0.0.1:18080/metrics` from host) | Protected by `observability.ProtectMetrics` |
| `worker` | **Not scraped** | None yet | `asynq` worker binary exposes no HTTP `/metrics` server |
| `postgres` | **Not scraped** | Probed indirectly via `GET /readyz` | No `postgres_exporter` deployed yet |
| `redis` | **Not scraped** | Probed indirectly via `GET /readyz` | No `redis_exporter` deployed yet |
| `api-node-1:8080`, `api-node-2:8080` | **Planned only** | Future Multi-VPS HA over private VPC/VPN | Not present in `docker/docker-compose.prod.yml` |

#### Exposed Metrics & Alert Rules (`docker/monitoring/alerts.yml`)
- `planetlogi_http_requests_total` (counter) — total HTTP requests observed (first final `WriteHeader` status; interim 1xx codes ignored; panics recorded as 500 when headers were not yet committed; timeouts recorded as 504 when headers were not yet committed).
- `planetlogi_http_errors_total` (counter) — total HTTP 5xx responses.
- `planetlogi_http_responses_total{status_class="2xx|3xx|4xx|5xx"}` (counter; `other` emitted only when non-zero).
- `planetlogi_http_panics_total` (counter) — deduplicated per-request recovered/observed panics (`http.ErrAbortHandler` excluded).
- `planetlogi_http_timeouts_total` (counter) — deduplicated per-request server deadline expirations (`504`).
- `planetlogi_http_request_duration_seconds` (histogram: buckets `0.005..30`, `+Inf`, `_sum`, `_count`).
- `planetlogi_uptime_seconds` (gauge) — process uptime in seconds.

Alert rules in `docker/monitoring/alerts.yml` (`planetlogi-api-alerts`) monitor: `PlanetLogiAPIDown`, `PlanetLogiHigh5xxErrorRate`, `PlanetLogiHighLatencyP95`, `PlanetLogiHTTPPanicsDetected`, `PlanetLogiHTTPTimeoutsSpike`, and `PlanetLogiAPIRestarted`.

#### Defense-in-Depth `/metrics` Protection
`GET /metrics` is guarded across four layers:
1. **Network / Host Binding**: `docker/docker-compose.prod.yml` binds API to `127.0.0.1:18080:8080`; Prometheus scrapes `api:8080` over the private Docker bridge network.
2. **Reverse Proxy Policy**: Public reverse proxies (Cloudflare/Caddy/Nginx/Traefik) must block or deny external access to `/metrics`.
3. **Application Proxy-Header Rejection (`observability.ProtectMetrics`)**: When `METRICS_BEARER_TOKEN` is unset, any request containing any `X-Forwarded-*`, `Forwarded`, `Via`, `X-Real-IP`, `True-Client-IP`, or `CF-Connecting-IP` header (even empty) is rejected with `403 Forbidden`, preventing accidental exposure even if the reverse proxy connects over loopback or Docker bridge.
4. **CIDR Allowlist & Optional Bearer Auth**:
   - In `APP_ENV=production` without `METRICS_BEARER_TOKEN`, peer IPs must match private/loopback ranges (`127.0.0.0/8`, `::1/128`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`).
   - Optional `METRICS_BEARER_TOKEN` enforces constant-time `Authorization: Bearer <token>` validation (`401 Unauthorized` with `WWW-Authenticate` on failure).
   - Optional `METRICS_ALLOWED_CIDRS` (comma-separated IPs/CIDRs) restricts peer IPs even when Bearer auth succeeds; any malformed entry fails closed with `403 Forbidden`.
   - Every `/metrics` response sets `Cache-Control: no-store`.

#### Logging & PII Scrubbing Audit (Defense-in-Depth — Not Zero-Leakage)
`observability.ScrubPII` and `observability.ScrubbingHandler` apply **best-effort defense-in-depth scrubbing** for common credentials, tokens, cookies, emails (plain and URL-encoded `%40`), and Indonesian/international phone numbers (local `08xx`, `+62`, `(+62)`, `62`, `0062`, `%2B62`, `(021)`, `021-`, and international `+1`/`+44`/`+65`/`+61` formats) while excluding ISO dates/timestamps, UUIDs, and IPv4 addresses.

**Audited & Scrubbed Surfaces**:
- HTTP access logs (`observability.RequestLogger`) — emits `request_id`, `method`, scrubbed `r.URL.Path`, `route`, `status`, `duration_ms`, `bytes`, and `origin` (only the exact `ALLOWED_ORIGINS`; PR previews are logged as `preview` and anything else as `other`); never logs query strings (`r.URL.RawQuery`/`RequestURI`), `Cookie`, `Authorization`, or request bodies.
- Panic recovery logs (`observability.Recoverer` and late post-timeout panics in `observability.TimeoutMiddleware`) — scrubs panic message and stack trace; writes generic `{"detail":"internal server error"}` to clients.
- Timeout warnings (`observability.TimeoutMiddleware`) and `/readyz` dependency failure warnings (`server.go`).
- Production `slog.Default()` — when `APP_ENV=production`, `server.New` wraps the default logger with `observability.ScrubbingHandler`, covering module-level `slog.ErrorContext`/`slog.WarnContext` calls in `academy`, `profile`, `astroquiz`, and `assignments`.
- Sensitive `slog` keys (case-insensitive, `-`/`_` ignored) such as `email`, `phone`, `whatsapp`, `cookie`, `set_cookie`, `pl_access`, `pl_refresh`, `authorization`, `token`, `password`, `secret`, `otp`, `dev_code`, `dsn`, `full_name`, `first_name`, `last_name`, `birthday`, `nik`, `ssn`, `address`, and `identifier` are replaced with fixed redaction tokens regardless of value shape.

**Explicit Remaining Boundaries**:
- **Pre-`server.New` startup logs** in `apps/api/cmd/server/main.go`, `apps/api/cmd/worker/main.go`, `apps/api/cmd/seed/main.go`, and `apps/api/cmd/openapi/main.go` use raw `slog.NewJSONHandler` directly (outside the owned scope of this change).
- **Non-production `slog.Default()`** is intentionally left unwrapped in `server.New` so parallel tests do not mutate global logger state.
- **No external error-reporting SDK (e.g. Sentry)** is currently wired in the backend or frontend.
- **External infrastructure logs** (Cloudflare, reverse proxies, Docker daemon stdout logs, PostgreSQL, Redis) are outside the Go API's scrubbing handler.
- **Unstructured free-text PII** (such as arbitrary human names, addresses, or novel secret formats placed inside non-sensitive keys or error strings) is not reliably detected by regex-based scrubbing.

### Enterprise Scale-Up Path (Phase 5+ / School B2B Data Residency)
- Because `apps/api` and `worker` are stateless multi-stage **distroless Go Docker images (~20 MB)** using standard PostgreSQL + Redis + S3-compatible R2, migrating to **GCP Jakarta (`asia-southeast2` — Cloud Run + Cloud SQL + Memorystore)** or **AWS Jakarta (`ap-southeast-3` — ECS Fargate + RDS + ElastiCache)** for strict Indonesia data residency requires **zero application code changes**.

---

## 6. PWA, Offline & Performance Targets

- **API Latency**: P95 `< 100ms` for Go reads, `< 30ms` for Redis leaderboards, `< 150ms` for grading + ACID ledger write.
- **Bundle Discipline**: Route-level code splitting via TanStack Router + dynamic imports for the 4 Math Tools, Storybook Viewer, HOTS SVG Wheel, and Brain Galaxy HTML5 games so initial JS loads fast on 3G/4G school & home networks.
- **PWA Caching (`vite-plugin-pwa` / Workbox)**: Precache static app shell & galaxy icons; network-first for API calls; `IndexedDB` draft backup for Space Academy & AstroQuiz answers during flaky Wi-Fi.

---

## 7. Testing Strategy & CI/CD Pipeline

1. **Go Unit & Integration Tests (`go test -race ./...`)**: `mathengine` procedural generation & grader edge cases, XP level curve, Streak/Cryo Shield midnight logic, operating-hours timezone boundaries, ACID ledger concurrency, Brain Galaxy 25-min hard cap, and RBAC isolation against real Dockerized PostgreSQL/Redis (`testcontainers-go` or CI service containers).
2. **Frontend Unit Tests (Vitest)**: 4 Math Tools interactions, i18n key parity (`pnpm i18n:check`), currency/number formatting, and UI accessibility primitives.
3. **E2E Tests (Playwright)**: Critical journeys across Student, Parent, Teacher, and Admin CMS in both `en` and `id` across mobile (`375px`), tablet (`768px–1024px`), and desktop (`1440px+`).
4. **CI/CD (GitHub Actions — `.github/workflows/`)**:
   - **`ci.yml`** (PRs & `main`): change-tracked jobs — **Go API & Workers** (`go vet`, migrate + seed, `go test -race`, build binaries, OpenAPI contract sync), **OpenAPI & TS Schema Freshness** (`go run ./cmd/openapi` diff vs `packages/api-client/openapi.json` and generated `schema.d.ts`), **Web PWA & TS Packages** (`pnpm i18n:check`, `lint`, `typecheck`, `test`, `build`, `node scripts/ci/verify-pwa-dist.mjs`, `pnpm measure:portal`), and **Admin App & Shared Packages** (track/deploy/independent validator tests, `check:boundaries`, `pnpm i18n:check:packages`, lint/typecheck/test/build, `validate-admin-deploy.mjs --check-dist`, `pnpm verify:admin:independent`, Playwright `admin-app` + `admin-session-isolation` on Chromium).
   - **`visual-size-diff.yml`** (path-filtered PRs & manual dispatch): builds head and base `apps/web/dist`, captures 11 deterministic Chromium shots + pixel diffs (`scripts/ci/capture-and-compare-shots.mjs`), compares raw/gzip route & chunk sizes (`scripts/ci/compare-page-sizes.mjs`), uploads 14-day preview gallery artifact (`shots/index.html`), and posts/updates a sticky same-repo size-diff PR comment.
   - **`deploy-web.yml`** (path-filtered PRs, `main` pushes, manual dispatch): deploys static `apps/web/dist` via `pnpm dlx wrangler@3.90.0 pages deploy` to **Cloudflare Pages**. Requires secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and variable `VITE_API_BASE_URL` (validated as HTTPS via Python `urlsplit`; or `ALLOW_SAME_ORIGIN_API=true` for same-origin proxy setups). Production deploys are restricted to `refs/heads/main`; same-repo PR previews deploy to a per-PR preview branch with `X-Robots-Tag: noindex, nofollow`.
   - **`deploy-admin.yml`** (path-filtered strictly to `apps/admin/**`, consumed packages, `validate-admin-deploy.mjs`, `turbo.json`, `pnpm-lock.yaml`, and workflow file): builds and deploys `apps/admin/dist` + `apps/admin/functions/` to the separate `planetlogi-admin` Cloudflare Pages project. Requires `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, explicit HTTPS `ADMIN_SITE_ORIGIN` + `ADMIN_API_UPSTREAM_ORIGIN` for production (no static fallback defaults), and isolated HTTPS `ADMIN_PREVIEW_API_UPSTREAM_ORIGIN` (must differ from prod) for PR previews. See [admin-deployment-runbook.md](./admin-deployment-runbook.md).
   - **`deploy.yml`** (`main` pushes & manual dispatch): deploys Go API, `asynq` worker, and `seed` migrations (`goose.WithAllowMissing()`) to the VPS over SSH (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, optional `VPS_PORT`) using `docker/docker-compose.prod.yml`, then verifies internal `http://127.0.0.1:18080/readyz`.
