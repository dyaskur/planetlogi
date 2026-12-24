# PlanetLogi — Staged Beta Rollout & Production Launch Runbook

> **Task**: `P5-OPS-01` • **Current Deployment Topology**: Single-VPS Docker Compose (`docker/docker-compose.prod.yml` + `docker/monitoring/docker-compose.monitoring.yml` overlay) with loopback-bound Go API (`127.0.0.1:18080:8080`, `GET /healthz`, `GET /readyz`, `GET /metrics`), `worker`, PostgreSQL, and Redis (deployed via `.github/workflows/deploy.yml`). The static frontend/PWA is deployed separately to **Cloudflare Pages** via `.github/workflows/deploy-web.yml` (with `X-Robots-Tag: noindex, nofollow` on PR previews). Multi-VPS active-active nodes (`api-node-1`, `api-node-2`) and custom domains (`planetlogi.com`, `api.planetlogi.com`) remain planned rollout targets.

> **Not a production-ready runbook.** The gates and restore procedure below are planned, not verified. Billing, privacy, backup integrity, restore and deployment require independent implementation and validation. Use synthetic data only for an isolated demo.

## 1. Pre-Launch Gates (All Green Required)
- [ ] **CI/CD Pipelines**: Ensure `.github/workflows/ci.yml` (`Go API & Workers`, `OpenAPI & TS Schema Freshness`, `Web PWA & TS Packages`) and `.github/workflows/visual-size-diff.yml` (14-day screenshot diff gallery + bundle size diff comment for frontend PRs) pass before merging. Production deploys run via `.github/workflows/deploy-web.yml` (requires `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `VITE_API_BASE_URL`; production deploys locked to `refs/heads/main`) and `.github/workflows/deploy.yml` (requires `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`; runs `seed` with `goose.WithAllowMissing()` and verifies `/readyz`).
- [ ] **Code & Tests**: From `apps/api`, run `go vet ./...` and `go test -race ./...`; from the repository root, run pnpm i18n, typecheck, lint, test and build, then run `node scripts/ci/verify-pwa-dist.mjs` against the built `apps/web/dist/` (validates manifest fields, icon files, emitted `sw.js` with localized landing `navigateFallbackDenylist`, offline shell precache, crawlable non-`noindex` localized landing HTML, and Cloudflare Pages `_headers`). Automated API security-header/HSTS/CORS, RBAC, disabled billing/privacy HTTP 503, and child-privacy (`showcase`, `leaderboards`, `duels/lobby`) HTTP tests must also pass.
- [ ] **Metrics Endpoint Protection (`GET /metrics`)**: Confirm:
  - Direct loopback/private scrape (`http://127.0.0.1:18080/metrics` or `http://api:8080/metrics` on the internal Docker bridge) returns `200` with `Cache-Control: no-store`.
  - Requests arriving with any `X-Forwarded-*`, `Forwarded`, `Via`, `X-Real-IP`, `True-Client-IP`, or `CF-Connecting-IP` header (even empty) (when `METRICS_BEARER_TOKEN` is unset) return `403`, and the public reverse proxy explicitly denies `/metrics`.
  - When `METRICS_BEARER_TOKEN` is configured, unauthenticated requests return `401` and valid `Authorization: Bearer <token>` requests return `200`. If `METRICS_ALLOWED_CIDRS` is set, confirm non-matching peer IPs return `403`.
- [ ] **Prometheus Config, Targets & Alert Rules**:
  - Validate configs with `promtool check config /etc/prometheus/prometheus.yml` and `promtool check rules /etc/prometheus/alerts.yml`.
  - Confirm `job="planetlogi-api"` (`api:8080`) reports `up == 1` in Prometheus. Note that `worker`, `postgres`, and `redis` do not currently expose Prometheus scrape endpoints (DB/Redis availability is probed indirectly via `GET /readyz`).
  - Confirm alert rules (`PlanetLogiAPIDown`, `PlanetLogiHigh5xxErrorRate`, `PlanetLogiHighLatencyP95`, `PlanetLogiHTTPPanicsDetected`, `PlanetLogiHTTPTimeoutsSpike`, `PlanetLogiAPIRestarted`) are loaded and routed to an on-call receiver before public launch.
- [ ] **Logging Privacy Boundaries**: Review the audited surfaces and remaining boundaries in [`docs/08-technical-architecture-and-database.md`](./08-technical-architecture-and-database.md). Do **not** assume zero PII leakage: startup logs in `cmd/*`, external proxy/DB/Redis logs, and unstructured free-text names in non-sensitive fields are outside the Go API's regex scrubbing handler.
- [ ] **Security & Privacy Audit (`P5-QA-01`)**: Verify security controls and cross-store data export/erasure end-to-end. A gated billing/privacy engine with synthetic PostgreSQL/Redis tests exists (see `docs/09` §2.3–2.4), including a durable leased privacy job queue and worker reconcile task, but HTTP privacy/billing mutation endpoints remain `503`; privacy/legal review, live worker scheduling/operation, automated retention purges, and external-store coverage (backups, log drains, object storage, push/payment providers) remain pending.
- [ ] **Feature-First Policy**: Keep `BILLING_ENABLED=false`; payment endpoints are disabled and gateway keys alone are insufficient to enable billing safely.
- [ ] **HA Failover & Load Balancing**: Verify deployment topology, health checks and failover.
- [ ] **Backups & DR (`P5-INFRA-01`)**: Authenticated backup/restore scripts ([`scripts/ops/backup-postgres.sh`](../scripts/ops/backup-postgres.sh), [`scripts/ops/restore-postgres.sh`](../scripts/ops/restore-postgres.sh)) and automated staged PostgreSQL 16 drill ([`tests/ops/run-all.sh`](../tests/ops/run-all.sh)) are implemented and verified (see Section 4). **Still required before live launch**: provision production KMS/key rotation, live off-host object storage credentials with lifecycle/Object Lock, scheduled production backup jobs with failure alerting, and confirm `pg_dump`/`psql` major version parity with the production PostgreSQL container.

## 2. Staged Beta Rollout Plan
1. **Stage 1 — Staging Soak (48h)**: Run `tests/load/peak-daily-orbit.k6.js` against dedicated staging infrastructure with seeded synthetic student accounts, targeting P95 `<250ms`, `checks` rate `>0.99`, and `http_req_failed` `<0.01`; inspect Grafana dashboard (`docker/monitoring/grafana-dashboard.json`) using the monitoring overlay (`docker/monitoring/docker-compose.monitoring.yml`).
   - Example 5,000-CCU staging run (requires dedicated staging API/PostgreSQL/Redis, synthetic accounts, and sessions valid for setup + run; **not** a local mock smoke and **not yet executed**):
     `docker run --rm -i --network=<staging-network> -e BASE_URL=http://api:8080 -e VUS=5000 -e DURATION=30m -e RAMP_UP=3m -e SETUP_TIMEOUT=5m -e LOAD_TEST_ACCOUNTS="load-student-0001,..." -e LOAD_TEST_PASSWORD="<synthetic-password>" grafana/k6:0.55.0 run - < tests/load/peak-daily-orbit.k6.js`
   - `SETUP_TIMEOUT` (default `5m`) bounds the sequential login/setup phase and must be sized for the account count; ensure the staging session access lifetime covers setup time plus the full run duration. Student-capacity acceptance mode (default; `SMOKE_MODE` not `true`) requires `LOAD_TEST_ACCOUNTS` to contain at least `VUS` unique accounts and `setup()` verifies at least `VUS` distinct authenticated `user.id` values; `SMOKE_MODE=true` is only for local smoke runs that intentionally reuse fewer accounts.
   - The script drives authenticated representative student endpoints (`/api/v1/auth/me`, `/api/v1/daily-orbit/today`, `/api/v1/brain-galaxy/hub`, `/api/v1/leaderboards/HERO_OF_DAY`, `/api/v1/stories/planets`) with `expectedStatuses(200)` so real 4xx/5xx errors fail the gate. Defaults are small (`VUS=25`, `DURATION=2m`) to avoid claiming peak volume from a local smoke. Target the 19:00–21:00 WIB peak-traffic window for representative load; `GET /api/v1/brain-galaxy/hub` itself returns `200` with `isOpen: false` outside operating hours (closed-hours `403` applies to game entry, not this GET-only workload).
   - PWA dist checks (`node scripts/ci/verify-pwa-dist.mjs`) run locally/CI after `pnpm --filter @planetlogi/web build`; full Lighthouse CI scoring (`tests/load/lighthouserc.json`) and real-device tablet/mobile installability still require a dedicated staging run and are not verified by the local dist script.
2. **Stage 2 — Closed Pilot Beta (G1–G6 Families & 2 Pilot Schools)**: Onboard 100–300 elementary students (`en` & `id`). Track D1 retention (`>=45%`), D7 retention (`>=25%`), Daily Orbit completion rate (`>=60%`), and crash-free sessions (`>=99.5%`).
3. **Stage 3 — Public Launch Cutover**:
   - Promote static build to Cloudflare Pages production (`planetlogi.com`).
   - **First Star Duel transaction upgrade**. Keep old and new API writers separate. On the single VPS, Docker Compose replaces the single named API container. Confirm no other API instance writes to the same database. For multiple nodes, block all `/api/v1/duels/*` traffic including lobby reads, drain in-flight requests, disable legacy restarts and stop all old API nodes before enabling new writers.
   - Deploy the API and worker with `docker/docker-compose.prod.yml`. Verify `/readyz` returns `200` on every new node. Use a synthetic account to start and resume a duel, across nodes when available. Verify one energy debit and one reward after retry before reopening traffic. Keep duel traffic blocked if legacy writers remain.
   - For subsequent upgrades with compatible writers, a rolling deployment can proceed once multi-VPS hosting is available. Verify readiness on each updated node before draining the next.
   - Verify Prometheus `/metrics` scraping (`planetlogi-api` target `up == 1`), alert routing, and external `/metrics` denial are active.

## 3. Instant Rollback Procedure
- **Frontend (Cloudflare Pages)**. Deploy the compatible web build before reopening duel traffic. Roll back only to a build that supports `active`, `rewardPending`, `scoreUnavailable` and unavailable lobbies. Verify the retry flow and a 503 lobby with an empty cache. Older cached clients can show misleading scores or energy. Require a client refresh before resuming play if these checks fail.
- **Backend (Go API on Coolify / VPS)**: Use a previous immutable image only if it supports the current transactional duel writes. Before rolling back across the cutover, block all duel routes and drain all writers again. Keep duel traffic disabled until compatible writers are restored and the cross-node check passes.
- **Database**: Follow Section 4 (`scripts/ops/restore-postgres.sh`) to verify and restore into an isolated target database (`CREATE_ISOLATED_TARGET=1`) before cutting traffic over. Live production off-host backup schedules and KMS key custody remain unverified pre-launch items; do not claim live production recoverability until scheduled off-host restores are exercised in production.

## 4. PostgreSQL Backup & Disaster Recovery Procedure (`scripts/ops/`)

### Usage — Encrypted Off-Host Backup
```bash
# Preferred: pass encryption key via a mode 0600 file (never inline CLI args).
BACKUP_ENCRYPTION_KEY_FILE=/etc/planetlogi/backup.key \
DATABASE_URL="postgres://backup_role@db:5432/planetlogi?sslmode=require" \
BACKUP_DIR=/var/backups/planetlogi \
BACKUP_OFFHOST_TARGET="s3://planetlogi-dr/postgres" \
BACKUP_S3_ENDPOINT_URL="https://<account-id>.r2.cloudflarestorage.com" \
BACKUP_RETENTION_DAYS=14 \
BACKUP_RETENTION_MIN_KEEP=3 \
./scripts/ops/backup-postgres.sh
```
- **Key requirements**: Set **either** `BACKUP_ENCRYPTION_KEY_FILE` (preferred, regular readable file with mode `0600` or stricter) **or** `BACKUP_ENCRYPTION_KEY` (not both). Empty, short (`<32` chars), low-distinct (`<8` distinct chars), multi-line/control-character, and placeholder keys are rejected before connecting to PostgreSQL.
- **Off-host modes (`BACKUP_OFFHOST_MODE`)**:
  - `required` (default): requires `BACKUP_OFFHOST_TARGET` (`s3://<bucket>/<prefix>`, `rclone:<remote>:<path>`, `dir:<absolute-path>`, or `hook:<absolute-executable-path>`) and fails closed before dumping if unconfigured or missing required tooling/permissions.
  - `dry-run`: requires and validates `BACKUP_OFFHOST_TARGET`, prints the planned upload action, and warns explicitly that the archive is **local only**.
  - `local-only`: explicitly opts out of replication with a warning.
- **Retention**: Runs only after backup and off-host transfer succeed. Prunes archives older than `BACKUP_RETENTION_DAYS` (and beyond optional `BACKUP_RETENTION_COUNT`) while always preserving the newly created archive and at least `BACKUP_RETENTION_MIN_KEEP` newest archives (plus mirroring retention on `dir:` off-host targets).

### Usage — Safe Isolated Restore
```bash
BACKUP_ENCRYPTION_KEY_FILE=/etc/planetlogi/backup.key \
TARGET_DATABASE_URL="postgres://restore_role@db:5432/planetlogi_dr_isolated?sslmode=require" \
EXPECTED_TARGET_DB=planetlogi_dr_isolated \
CREATE_ISOLATED_TARGET=1 \
./scripts/ops/restore-postgres.sh /path/to/planetlogi-YYYYMMDDTHHMMSSZ.sql.gz.enc
```
- Restoring into an existing **non-empty** database is refused unless `CONFIRM_DESTRUCTIVE_RESTORE="DESTROY:${EXPECTED_TARGET_DB}"` is set explicitly. System databases (`postgres`, `template0`, `template1`) and URL/expected-DB mismatches are always refused.
- Legacy `ALLOW_UNVERIFIED_BACKUP=1` is rejected unconditionally (HMAC-SHA256 authentication cannot be bypassed). Set `ALLOW_MISSING_CHECKSUM=1` only if the optional unkeyed `.sha256` transport sidecar is absent; mandatory Encrypt-then-MAC verification still executes before decryption or database access.

### Security & Integrity Controls
- **Authenticated envelope (`PLANETLOGI-PG-BACKUP-V2`)**: Streams `pg_dump --no-owner --no-acl | gzip -9 | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256` (zero plaintext SQL on disk), then computes an RFC 2104 **HMAC-SHA256** tag over the canonical header and ciphertext using a domain-separated PBKDF2-HMAC-SHA256 key (`planetlogi-pgbackup-v2:mac:...` vs `:enc:...`).
- **Transport checksum (`.sha256`)**: Verified strictly against the explicitly selected archive basename; never invokes `sha256sum -c` and rejects producer-supplied paths (`/`/`\`/`..`) or filename mismatches. Unkeyed `.sha256` is treated strictly as a transport check, never a security guarantee.
- **Connection settings**. Use the URL host, port and database path. The scripts accept only `sslmode`, `connect_timeout`, `application_name`, `sslrootcert`, `sslcert`, `sslkey` and `target_session_attrs` as forwarded query options. They strip `passfile` and reject encoded option names, `sslpassword`, `dbname`, `service` and other overrides. Both restore modes check `current_database()` before restore and again on the writing connection.
- **Credential and file handling**. Supply a protected `PGPASSFILE` or use a password in URL userinfo or the `password` query parameter. The scripts move inline passwords into a private passfile. Child processes receive neither original database URL, the encryption key, its file setting nor password variables. Only PostgreSQL clients receive the selected passfile setting. Private staging directories include temporary `dir:` copies and are removed on exit, SIGINT or SIGTERM.
- **Atomic restore and rollback**. After archive authentication, `psql -X -v ON_ERROR_STOP=1` executes schema drops and dump SQL inside an explicit transaction. The producer sends `COMMIT` only after successful decryption and decompression. A SQL error or premature EOF leaves the open transaction to roll back on disconnect. For a failed isolated restore, cleanup also attempts to drop the database created by that run.

### Staged Verification Evidence (Synthetic Non-PII Data Only)
Run the automated suites with `./tests/ops/run-all.sh` (`bash -n`, optional `shellcheck`, security/failure-path suite, and isolated `postgres:16-alpine` drill).

| Metric | Local synthetic result (`2026-12-23T15:43:50Z`) |
|---|---|
| **Test Suites** | `tests/ops/test-backup-restore-security.sh`: **138 passed, 0 failed**; `tests/ops/test-postgres16-drill.sh`: **21 passed, 0 failed** |
| **PostgreSQL Environment** | `postgres:16-alpine` (`server_version=16.16`) on a unique internal Docker network per run with no published ports |
| **Schema & Fixture** | 5 migrations applied (`apps/api/db/migrations/*.sql`), 42 user tables + `pgcrypto` extension, synthetic `*.synthetic.planetlogi.test` rows (zero real child data) |
| **Backup Duration** | **12,014 ms** (default 600,000 PBKDF2 iterations + Encrypt-then-MAC + local `dir:` simulation of off-host copying & SHA-256 verification) |
| **Archive Size** | **8,607 bytes** (synthetic fixture volume; production archives scale with row count and media metadata) |
| **Isolated Restore RTO** | **26,072 ms** (transport `.sha256` check + mandatory HMAC-SHA256 verification + `CREATE DATABASE` + single-transaction restore + table-count verification) |
| **Logical Snapshot RPO** | Measure exposure from the snapshot start of the newest verified, recoverable off-host copy to the incident. For daily starts, allow 24 h plus dump, encryption, replication and verification time. Each missed or failed daily run adds another day until a new copy is verified. Drill confirmed pre-backup `T0` rows restored and post-backup `T1` marker absent. |
| **Tamper & Rollback Checks** | 1-byte ciphertext flip (with recomputed `.sha256`) rejected before DB creation; non-empty overwrite refused without confirmation; late producer failure preserved the sentinel row, mid-restore SQL error rolled back `DROP SCHEMA` on existing DB and dropped newly created `planetlogi_rollback_db`; zero secret leaks in client `argv` |

### Remaining External & Production Gaps (Not Verified Yet)
- **Live KMS & Key Rotation**: Store `BACKUP_ENCRYPTION_KEY_FILE` in a dedicated secret manager / KMS (separate from the PostgreSQL host), document break-glass recovery, and run scheduled key rotation drills.
- **Live Off-Host Storage**: Provision Cloudflare R2 / S3 credentials with least-privilege append/put permissions, versioning, Object Lock / immutability, and bucket lifecycle rules; verify real `s3://` or `rclone:` upload and download restore.
- **Production Schedule & Alerting**: Configure automated cron/systemd/container scheduling with dead-man's-switch / Prometheus alerts on missed or failed backups and run periodic automated restore tests into ephemeral staging DBs.
- **Near-Zero RPO (Optional)**: Alert on the age of the last verified snapshot. Repeated failures can leave the recovery point arbitrarily old. Add continuous WAL archiving / point-in-time recovery (PITR) if tighter RPO is required.
- **Major-Version Parity**: `docker/docker-compose.prod.yml` currently references `postgres:19-alpine`, while CI (`.github/workflows/ci.yml`) and the verified drill use `postgres:16-alpine`. Verify backup client (`pg_dump`/`psql`) major-version compatibility before enabling production backups.
