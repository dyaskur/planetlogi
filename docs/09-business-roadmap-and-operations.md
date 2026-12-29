# 09 — Content Pipeline, Monetization, Implementation Roadmap & Operations

> **Owner Tracks**: `PM`, `COORDINATOR`, `CONTENT`, `OPS`, `BILLING`  
> **Scope**: Bilingual content production strategy, B2C & B2B monetization model, phased A–Z execution roadmap, parallel multi-agent staffing plan, success KPIs, and risk mitigation.

---

## 1. Bilingual Content Production Strategy (Grades 1–6)

Content is the heartbeat of PlanetLogi. Using a **hybrid Procedural + Curated pipeline** dramatically reduces authoring cost while maximizing pedagogical richness:

| Content Asset | MVP Target (Phase 1–2) | Full Launch Target (Phase 4–5) | Production Approach |
|---|---|---|---|
| **Procedural Question Templates** | 60 templates (G1–G6 core ops) → generates 10,000+ unique items | 150+ templates → generates 50,000+ unique items | Authored in Go + JSON templates (`apps/api/internal/mathengine/`) with automated seed & bilingual validation |
| **Curated Word, HOTS & Explorer Problems** | 300 bilingual items | 1,500+ bilingual items (incl. Bar Model & SVG visuals) | Authored side-by-side (`en` + `id`) in Admin CMS with pedagogy review |
| **Space Academy Guided Topics** | 12 core topics (2 per grade) | 30+ topics/grade roadmap (start with 60–90 high-impact lessons) | Concise 2–4 min animated concept videos (bilingual voice/captions) + Do & Learn + Self-Check |
| **AstroQuiz Exam Papers** | 18 papers (3 categories × 6 grades) | 36–60 papers (revisions, Top School year-end, HOTS) | Assembled from vetted static & seeded questions + verified A4 print layout |
| **Planet Stories** | 6 Opening Chapters (1 per grade planet, 20 pages each) | 6 Opening + 12 unlockable chapters (Prologue/Ch1–2) | Text-free cosmic illustrations + dynamic `en`/`id` text overlays |
| **Super Sight Visual Puzzles** | 30 spot-the-difference pairs | 100+ seasonal & cosmic pairs | Layered vector scenes with 5 exact difference bounding boxes |
| **Daily Star Badges Trivia** | 365 bilingual space/math trivia cards | 365+ plus seasonal holiday editions | Batch-authored JSON verified by elementary educators |

---

## 2. Monetization & Entitlement Model (Deferred to Phase 5 — Feature-First)

> **Build Order Policy**: PlanetLogi follows a strict **Feature-First** rollout. Throughout **Phases 0–4**, every student, parent, teacher, story, quiz, and Brain Galaxy feature ships **100% unlocked** (zero paywalls, `BILLING_ENABLED=false`). Monetization (`P5-BE-01`, `P5-FE-01`) is activated ONLY in **Phase 5** once all core features are complete and validated.

When enabled in Phase 5, PlanetLogi introduces a generous, child-friendly **Freemium B2C** model (parent-gated checkout only) alongside **School B2B** licenses.

### 2.1 Plan Comparison
| Feature | Free Explorer (B2C) | PlanetLogi Galaxy Premium (B2C) | School Fleet License (B2B) |
|---|---|---|---|
| **Daily Orbit (10 Qs/day)** | Included (Elementary & Intermediate) | Full (All 4 Tiers + All 6 Curricula) | Full + School Curriculum Sync |
| **Orbit Streak & Cryo Shields** | Included | Included + Bonus Monthly Cryo Shield | Included |
| **Galaxy Training (Self-Practice)** | Selected foundational skills | Unlimited G1–G6 + Full HOTS Wheel + Explorer Series | Unlimited + Teacher Remediation Links |
| **Space Academy (Video Lessons)** | First lesson per topic | Unlimited Topics & Star Scrolls | Unlimited |
| **AstroQuiz & Printables** | 1 sample paper / grade | Unlimited Papers + Printable A4 + Weekly Supply Pods | Unlimited + Teacher Answer Keys |
| **Planet Stories** | All 6 Opening Chapters | All Chapters unlockable via earned Astro Coins | All Chapters |
| **Brain Galaxy Mini-Games** | 10 min/day (`08:00–20:00`) | 25 min/day (`08:00–20:00`, parent-tunable) | 25 min/day (`08:00–18:00` school policy) |
| **Parent Portal & Custom Homework** | Weekly summary only | Full Proficiency Analytics + Mistake Review + Custom Assignment Builder | Included + Teacher Portal & Class Heatmaps |

### 2.2 Localized Billing Strategy
- **Indonesia (`IDR`)**: Midtrans / Xendit supporting **QRIS**, **Virtual Accounts (BCA/Mandiri/BNI/BRI)**, and **e-Wallets (GoPay/OVO/Dana/ShopeePay)** — Monthly, Quarterly, and Annual Family plans (multi-child sibling discount).
- **International (`USD`)**: Stripe supporting credit/debit cards and Apple Pay / Google Pay — Monthly and Annual plans.
- **School B2B**: Annual per-seat school invoicing with bulk license keys and CSV onboarding.

### 2.3 Durable Billing Engine & Webhook Verification (Issue #24 — Gated)
> **Rollout Status**: `BILLING_ENABLED` defaults to `false` and `config.ValidateForServer()` rejects `BILLING_ENABLED=true`. `cmd/server` constructs `billing.NewHandler` with default `HandlerOptions` (`BillingHTTPReviewed=false`, `PrivacyHTTPReviewed=false`); `POST /api/v1/billing/checkout`, `POST /api/v1/billing/webhooks/{provider}`, and `PATCH /api/v1/billing/subscription/renew` remain fail-closed (`503 Service Unavailable`) until a separate security review explicitly wires the review flags (no environment variable enables them). The OpenAPI contract omits all `2xx` responses on those disabled endpoints and declares `accessCookie` / `bearerAuth` parent-auth security metadata on parent-scoped routes.
>
> **Verified locally (synthetic only)**: Go race tests against a disposable PostgreSQL 16 schema and Redis cover HMAC verification/timestamp skew, strict event allowlisting and field matching, adversarial amount/currency/plan/provider/account/payment-method mismatches, unknown fields, exact and tampered replay across service restarts and concurrent replicas, paid-period cancellation, renewal, expiry, grace-period entitlement handling, active-paid-period protection (checkout plan-change guard, `PAYMENT_SUCCEEDED` rejection, renewal remainder preservation, concurrent activations), durable invoices/replay rows, migration replay, and the disabled HTTP 503/OpenAPI contract. Uses synthetic accounts only.
>
> **Not verified / external gaps**: No real Midtrans/Xendit/Stripe sandbox or production credential test has been run; provider-specific notification payload adapters, live signature formats, settlement reconciliation, refunds/chargebacks, webhook retry handling, multi-secret webhook key rotation, and production scheduler wiring for `ReconcileExpiredSubscriptions` are still required before enablement. Production enablement requires independent security review; `BILLING_ENABLED=true` remains rejected by server configuration.

- **Additive PostgreSQL Schema** (`apps/api/db/migrations/202612230501_billing_and_privacy_durability.sql` and `202612240201_billing_privacy_review_fixes.sql`):
  - `billing_subscriptions`: authoritative subscription state (`FREE`, `ACTIVE`, `GRACE_PERIOD`, `CANCELLED`, `EXPIRED`), `provider`, `auto_renew`, `cancel_at_period_end`, `current_period_start`, `current_period_end`, `grace_until`, `cancelled_at`, `last_event_at`.
  - `billing_checkout_transactions`: server-created checkout intents with canonical `amount_minor` (whole Rupiah for IDR; cents for USD), `currency`, `payment_method`, `provider`, `expires_at`, settlement `status`, and anonymization/retention timestamps.
  - `billing_invoices`: durable receipts uniquely keyed by `(provider, event_id)`, linked to `billing_checkout_transactions`, with anonymization/retention timestamps.
  - `billing_webhook_events`: atomic replay-protection log keyed by `(provider, event_id)` storing `payload_sha256`, `signature_verified`, `outcome`, and `anonymized_at` / `retention_until` for erasure receipts.
  - `privacy_jobs`: durable export/erasure job tracker keyed by `sha256(account_id)` (no raw account ID or PII), storing `status`, `retention_policy`, `store_proofs`, and non-PII `summary`.
  - `privacy_job_queue`: durable leased work queue (`attempts`, `available_at`, `lease_owner`, `lease_until`) holding the raw account ID only while a job is claimable/running; terminal completion/failure deletes the queue row. `audit_logs` receives `anonymized_at` / `retention_until` via the additive review-fix migration.
- **Signature, Matching & Replay Rules**:
  - Constant-time HMAC-SHA256 verification over `<unix_timestamp>.<raw_body>` with a strict timestamp skew window (`-5m` to `+1m`), supporting `Stripe-Signature` (`t=<unix>,v1=<hex>`) and `X-Webhook-Timestamp` / `X-Webhook-Signature`. Multiple `v1=` candidates in one `Stripe-Signature` header are checked against the single configured provider secret; multi-secret key rotation is not implemented yet. Missing provider secrets (`BILLING_WEBHOOK_SECRET_{MIDTRANS,XENDIT,STRIPE}`) fail closed. The HTTP handler reads the raw body without Huma JSON pre-validation so signature verification runs over the exact bytes received.
  - Allowlisted canonical webhook event types only: `PAYMENT_SUCCEEDED`, `PAYMENT_FAILED`, `RENEWAL_SUCCEEDED`, `RENEWAL_FAILED`, `SUBSCRIPTION_CANCELLED`, `SUBSCRIPTION_EXPIRED`. Unknown event types and unknown JSON fields are rejected. Payment and renewal events must match a server-created pending, unexpired checkout across `account_id`, `provider`, `plan_code`, `currency`, `amount_minor`, and `payment_method`; renewal events require a checkout reference; cancellation/expiry events must match the stored subscription provider/account (and plan code when supplied).
  - Exact duplicate `(provider, event_id)` with identical `payload_sha256` returns idempotent success (`wasDuplicate: true`, zero extra invoices), including after restart or for an already-erased tombstoned account. Reusing an `event_id` with a different payload digest or account fails with conflict (`ErrWebhookReplayConflict`). Checkout and subscription updates run under PostgreSQL row locks (`FOR UPDATE`), with a per-account advisory lock serializing concurrent activations, in one transaction with the webhook replay row and invoice insert.
- **Lifecycle & Entitlement Rules**:
  - When `BILLING_ENABLED=false`, all features remain 100% unlocked (Feature-First policy).
  - When `BILLING_ENABLED=true`, paid entitlements hold while `ACTIVE` or `CANCELLED` before `current_period_end` (paid-period retention on cancellation), or while `GRACE_PERIOD` before `grace_until`.
  - `CreateCheckout` rejects plan changes while an unexpired paid or grace period exists (`ErrPlanChangeUnsupported`); same-plan checkouts remain available for renewal. `PAYMENT_SUCCEEDED` is rejected while an existing paid or grace period is unexpired (`ErrPaidPeriodActive`), so a new payment never overwrites remaining paid time. `RENEWAL_SUCCEEDED` extends from `max(current_period_end, now)` and preserves paid remainder.
  - `RENEWAL_FAILED` opens a single 7-day grace period (`GracePeriodDuration`) only before the paid period has elapsed; repeated renewal failures never extend `grace_until`. A failure after `current_period_end` expires the subscription instead of creating a past grace window.
  - `RENEWAL_SUCCEEDED` during `ACTIVE` or unexpired `GRACE_PERIOD` extends `current_period_end` and issues one invoice. Expired subscriptions transition to `EXPIRED` / `FREE_EXPLORER` lazily on read, on failed manual renewal (persisted even when the operation returns `ErrSubscriptionNotRenewable`), and via `ReconcileExpiredSubscriptions`; they cannot resume auto-renew without a new checkout.

### 2.4 Cross-Store Privacy Export & Erasure (Issue #25 — Gated)
> **Rollout Status**: `GET /api/v1/privacy/export` and `DELETE /api/v1/privacy/erasure` remain fail-closed (`503 Service Unavailable`) pending privacy/legal sign-off; `PrivacyHTTPReviewed` defaults to `false` and is not wired to any environment variable. The backend engine is verified locally against PostgreSQL and Redis using synthetic non-PII fixtures only; it is not enabled over HTTP and is not a claim of UU PDP/COPPA compliance certification.
>
> **Verified locally (synthetic only)**: PostgreSQL/Redis race tests cover parent-only authorization, cross-parent denial, OTP enforcement for both export and erasure when `otp_enabled=true` with separate OTP-disabled coverage, export completeness across 20 child tables + parent assignments + state/economy/billing/audit sections, no password hashes or temporary passwords in exports, shared crew/showcase/school roster scrubbing that preserves another family, durable persisted `showcase` student linkage created through the real `SaveBuddy` persistence path (hidden from public showcase responses), durable `privacy_jobs` receipts and lease queue crash/restart/reclaim across worker instances, row-level fiscal/audit anonymization with `anonymized_at` / `retention_until` timestamps, migration replay, and Redis token/OTP/throttle invalidation without disturbing another family. Synthetic data only.
>
> **Not verified / external gaps**: External privacy/legal review is required before enabling endpoints. Not covered or verified here: database backups/WAL/PITR and replicas, external log drains/SIEM, object storage/CDN/TTS caches, push notification providers, third-party payment provider records, browser/service-worker caches, and `admin_cms` shared state. The 7-year billing and 1-year audit windows are proposed retention targets pending legal review; records are tombstoned/redacted with retention timestamps now, and automated purge jobs after those windows are not yet implemented or verified. Export jobs are job-tracked synchronously; erasure supports a durable queue with lease claim/reclaim (`privacy_job_queue`), an API fast-path attempt, a synchronous test path (`EraseAccountDataCtx`), and a `cmd/worker` scheduled reconcile task (`privacy:reconcile_jobs` every minute). Live worker deployment/operation, external schedulers, and retention purges are not verified here.

- **Authorization**: Parent-only (`RoleParent`), rechecked against `user_accounts` in PostgreSQL, strictly scoped to the caller's own account (`ErrUnauthorizedPrivacyAction` for cross-account attempts), and enforces verified Parent OTP for both export and erasure when `otp_enabled = true` (`X-Parent-OTP` header / service request field). Exports never include `password_hash` or temporary class roster passwords.
- **Async Job & Per-Store Receipts**: Export and erasure create durable `privacy_jobs` records (`PENDING -> RUNNING -> COMPLETED | FAILED`) plus a leased `privacy_job_queue` row. Export jobs persist non-PII section counts in `summary`; erasure jobs persist `store_proofs` (`deletedCount`, `anonymizedCount`, `invalidatedCount`, `remainingPiiCount`, `verified`) across all 9 store groups. `privacy_jobs` rows contain only an account-ID hash, role, counts, proposed retention policy, and a job-ID tombstone (no raw PII); the queue row temporarily carries the raw account ID while pending/running and is deleted on terminal completion/failure. Export bundles have no compliance-certification field.
- **Retention Policy Summary (proposed targets pending privacy/legal review)**:

| Store Group | Action on Erasure | Retention Target | Basis |
|---|---|---|---|
| `user_accounts` | `IMMEDIATE_DELETE` | 0 days | UU PDP & COPPA right to erasure |
| `student_profiles` | `IMMEDIATE_DELETE` | 0 days | Child profile minimization |
| `learning_records` (20 child tables + parent assignments) | `IMMEDIATE_DELETE` | 0 days | Derived activity erased with student profile |
| `state_stores` (`phase2_state`, `shared_state`: `crew`, `showcase`, `school_portal`) | `IMMEDIATE_DELETE_AND_SCRUB` | 0 days | Per-student rows deleted; shared rosters scrubbed under row lock preserving other families. Persisted `showcase` entries created via `SaveBuddy` carry durable `studentId` linkage (omitted from public responses); seeded demo entries are synthetic/unlinked. |
| `economy_ledger` (`student_wallets`, `currency_transactions`) | `IMMEDIATE_DELETE` | 0 days | Erased with student profile |
| `billing_subscriptions` (`subscriptions`, `billing_subscriptions`) | `IMMEDIATE_DELETE` | 0 days | Account subscription links removed |
| `billing_fiscal_records` (`billing_checkout_transactions`, `billing_invoices`, `billing_webhook_events`) | `PSEUDONYMIZED_PROPOSED_7_YEARS` | 2,555 days (7 yrs) proposed | Unpaid checkouts deleted; paid checkout/invoice/webhook rows tombstoned (`ERASED:<job-id>`) with `sandbox_url`/`external_ref` cleared and `anonymized_at` / `retention_until` set; replay keys retained |
| `audit_logs` | `REDACTED_PROPOSED_1_YEAR` | 365 days proposed | `actor_id` zeroed, `entity_id` tombstoned, `diff_json` redacted, and `anonymized_at` / `retention_until` set (`created_at + 1 year`) for a tamper-evident security trail |
| `redis_sessions_and_cache` | `IMMEDIATE_INVALIDATE` | 0 days | Refresh tokens (`auth:rt:*`, matched by subject value), OTP codes/attempts, and login throttle keys deleted and re-verified; access tokens are rejected after account/profile deletion by the production auth PG store. Existing `auth:revoked_sid:*` SID tombstones are unrelated to account IDs and expire naturally; no raw IDs are added to Redis keys or `privacy_jobs` receipts (the leased queue row is temporary). |

---

## 3. Phased Implementation Roadmap (A–Z)

Historical Phase 0–5 task IDs are archived in [`TASKS.md`](../TASKS.md) (frozen / read-only); active work is tracked in GitHub Issues and Pull Requests.

### Phase 0 — Foundation & Architecture (Weeks 1–2)
- **Objective**: Stand up monorepo, PostgreSQL/Redis infrastructure, full DB schema v1, `en`/`id` i18n framework, PlanetLogi Galaxy Design System, Auth/RBAC, Persistent App Shell, PWA manifest, and Economy Ledger core.
- **Milestone Gate**: A test student can log in on mobile/tablet/desktop, toggle English/Indonesian, see the Galaxy shell, and install the PWA.

### Phase 1 — Core Learning Engine & Daily Orbit MVP (Weeks 3–6)
- **Objective**: Ship the heart of PlanetLogi — Unified Question Player, 4 Interactive Math Tools, Procedural Generator, Daily Orbit (10-Q path, 4 tiers, 3x Change Question), Orbit Streak + Nova Pet + Cryo Shields, Galaxy Training (6 curricula + HOTS 4-Quadrant Wheel), and Proficiency/High-Score Reports.
- **Milestone Gate**: Internal dogfooding with Grades 1–6 students completing Daily Orbit, solving word problems with Bar Model Builder, and viewing accurate Proficiency % reports.

### Phase 2 — Space Academy, AstroQuiz, Assignments & Parent Portal (Weeks 7–10)
- **Objective**: Add structured learning (*Space Academy* videos + *Do & Learn* with *Try Again* + *Self-Check*), timed & A4-printable *AstroQuiz* papers with Weekly Supply Pods, Student Assignments, and the **Parent Portal** (including Parent Custom Assignment Builder & OTP-protected Settings).
- **Milestone Gate**: Parents can review weak topics, hand-pick 5 questions to assign to their child, and print an A4 AstroQuiz worksheet.

### Phase 3 — Gamification, Planet Stories, Social & Cosmic Events (Weeks 11–14)
- **Objective**: Ignite retention & delight — *Super Nova Challenges* (*Super Sight* & *Super Warp*), *Planet Stories* (6 Grade Worlds + 20-page digital viewer), *My Astro Buddy* customizer & *Galaxy Showcase*, *Daily Star Badges* (4 tiers + 20 AC recovery), 8 Avatar packs, *Star Duels* (1v1, 3 energy/day), *Star Crew* (9-digit code), Redis-powered *Galaxy Leaderboards* (6 Open + 4 Seasonal), *Sunday Meteor Challenge*, Notifications, and Bonus Gifts.
- **Milestone Gate**: Full feature parity with the complete gamified social loop; leaderboard refreshes cleanly every 5 minutes with masked peer names.

### Phase 4 — Brain Galaxy, School/Teacher Portal & Admin CMS v2 (Weeks 15–18)
- **Objective**: Launch *Brain Galaxy* (5 cognitive HTML5 mini-game zones under strict 25-min/day server cap), *Teacher & School Portal* (CSV import, printable login slips, class mastery heatmap, bulk assignments, annual grade rollover), *Admin Bilingual CMS v2*, Server-side Neural TTS audio caching, and Release-Candidate G1–G6 content expansion.
- **Milestone Gate**: Pilot elementary school onboards a 30-student class via CSV and runs a 2-week classroom pilot cleanly.

### Phase 5 — Monetization, Security Audit, Scale & Public Launch (Weeks 19–22)
- **Objective**: Integrate Midtrans/Xendit + Stripe billing, build bilingual marketing site with interactive math sample, run UU PDP/COPPA security & privacy audit, execute 5,000-CCU k6 peak load tests, complete Lighthouse PWA audits, run Closed Beta, and launch publicly.
- **Milestone Gate**: Zero High/Critical security findings, P95 `<250ms` under peak evening traffic, live billing verified in IDR & USD, Production live.

---

## 4. Parallel Multi-Agent Staffing Matrix

Up to **6–8 specialized agents** can operate concurrently by following [`AGENTS.md`](../AGENTS.md) and coordinating independent tracks via GitHub Issues and Pull Requests:

| Agent Slot | Primary Track(s) | Parallel Focus Across Phases |
|---|---|---|
| **Agent 1 (`agent-infra`)** | `INFRA`, `DB` | Monorepo, Docker, Coolify/Cloudflare Pages CI/CD, PostgreSQL/`goose`/`sqlc`, PWA, Observability, Launch |
| **Agent 2 (`agent-ui`)** | `UI`, `SHARED` | Galaxy Design System, i18n framework, SVG Astro Buddy & Badge shaders |
| **Agent 3 (`agent-engine`)** | `ENGINE`, `GAMES` | `math-engine` procedural generator, 4 Math Tools, Question Player, Brain Galaxy mini-games |
| **Agent 4 (`agent-be-core`)** | `BE` (Core & Portal) | Auth/RBAC, Economy Ledger, Daily Orbit, Streak, Training, Academy, Parent/Teacher APIs, Billing |
| **Agent 5 (`agent-be-social`)** | `BE` (Social & CMS) | Super Nova, Stories, Badges, Star Duels, Star Crew, Redis Leaderboards, Events, Admin CMS, TTS |
| **Agent 6 (`agent-fe-1`)** | `FE` (Core Student) | Login, Shell, Dashboard, Daily Orbit, Streak, Training, HOTS Wheel, Reports, Space Academy |
| **Agent 7 (`agent-fe-2`)** | `FE` (Fun & Portals) | AstroQuiz + Printables, Stories Viewer, Super Nova, Duels, Leaderboards, Parent/Teacher/Admin UI |
| **Agent 8 (`agent-content-qa`)** | `CONTENT`, `QA` | Bilingual G1–G6 Curricula, Question Packs, Stories, Trivia, Playwright E2E, Security & Load Tests |

---

## 5. Key Success Metrics (KPIs)

- **Learning Habit**: Daily Orbit completion rate (`>= 65%` of active daily users), 7-day Orbit Streak retention (`>= 35%`).
- **Pedagogical Impact**: Average skill Proficiency lift (`+20%` accuracy after 4 weeks of consistent practice), Space Academy lesson completion rate (`>= 70%`).
- **Engagement & Balance**: Weekly Active Days (`>= 4.0 days/week`), healthy Brain Galaxy average usage (`<= 20 min/day`, zero bypasses).
- **Business & Technical Health**: Free-to-Premium conversion (`>= 6–8%`), Monthly Churn (`< 5%`), Crash-free sessions (`>= 99.5%`), API P95 latency (`< 250ms`), Bilingual QA parity (`100%`).

---

## 6. Risk Register & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| **Parallel agent merge conflicts** on shared schema/i18n files | High | Track active work in GitHub Issues/PRs (keep `TASKS.md` frozen/read-only), use namespaced per-feature locale JSONs, and follow directory ownership rules in `AGENTS.md` |
| **Question bank running dry or low quality** | High | Build deterministic Procedural Generator in Phase 1 + CMS dual-locale QA gate before publishing |
| **Screen-time / game addiction pushback from parents** | Medium | Server-enforced 25-min Brain Galaxy cap, operating hours, earn-to-play Astro Coins, and transparent Parent Portal controls |
| **Child privacy / UU PDP & COPPA non-compliance** | Critical | Zero ad trackers, zero free-text child chat, masked leaderboard names, Parent OTP gate, automated data deletion & Phase 5 security audit |
| **Evening peak traffic spikes (19:00–21:00 WIB)** | Medium | Redis-cached 5-minute leaderboards, CDN caching for stories/TTS/videos, and k6 load testing at 5,000+ CCU before launch |
| **Bilingual layout breaks (Indonesian text overflow)** | Medium | Design all components for +25% copy expansion and run Playwright visual/E2E suites in both `en` and `id` |
