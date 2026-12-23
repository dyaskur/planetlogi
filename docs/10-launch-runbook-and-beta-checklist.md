# PlanetLogi — Staged Beta Rollout & Production Launch Runbook

> **Task**: `P5-OPS-01` • **Current Compose Topology**: Single-VPS Docker Compose (`docker/docker-compose.prod.yml` + `docker/monitoring/docker-compose.monitoring.yml` overlay) with loopback-bound Go API (`127.0.0.1:18080:8080`, `GET /healthz`, `GET /readyz`, `GET /metrics`), `worker`, PostgreSQL, and Redis. Multi-VPS active-active nodes (`api-node-1`, `api-node-2`) and Cloudflare Pages static frontend are planned rollout targets, not deployed by the compose file alone.

> **Not a production-ready runbook.** The gates and restore procedure below are planned, not verified. Billing, privacy, backup integrity, restore and deployment require independent implementation and validation. Use synthetic data only for an isolated demo.

## 1. Pre-Launch Gates (All Green Required)
- [ ] **Code & Tests**: From `apps/api`, run `go vet ./...` and `go test -race ./...`; from the repository root, run pnpm i18n, typecheck, lint, test and build.
- [ ] **Metrics Endpoint Protection (`GET /metrics`)**: Confirm:
  - Direct loopback/private scrape (`http://127.0.0.1:18080/metrics` or `http://api:8080/metrics` on the internal Docker bridge) returns `200` with `Cache-Control: no-store`.
  - Requests arriving with any `X-Forwarded-*`, `Forwarded`, `Via`, `X-Real-IP`, `True-Client-IP`, or `CF-Connecting-IP` header (even empty) (when `METRICS_BEARER_TOKEN` is unset) return `403`, and the public reverse proxy explicitly denies `/metrics`.
  - When `METRICS_BEARER_TOKEN` is configured, unauthenticated requests return `401` and valid `Authorization: Bearer <token>` requests return `200`. If `METRICS_ALLOWED_CIDRS` is set, confirm non-matching peer IPs return `403`.
- [ ] **Prometheus Config, Targets & Alert Rules**:
  - Validate configs with `promtool check config /etc/prometheus/prometheus.yml` and `promtool check rules /etc/prometheus/alerts.yml`.
  - Confirm `job="planetlogi-api"` (`api:8080`) reports `up == 1` in Prometheus. Note that `worker`, `postgres`, and `redis` do not currently expose Prometheus scrape endpoints (DB/Redis availability is probed indirectly via `GET /readyz`).
  - Confirm alert rules (`PlanetLogiAPIDown`, `PlanetLogiHigh5xxErrorRate`, `PlanetLogiHighLatencyP95`, `PlanetLogiHTTPPanicsDetected`, `PlanetLogiHTTPTimeoutsSpike`, `PlanetLogiAPIRestarted`) are loaded and routed to an on-call receiver before public launch.
- [ ] **Logging Privacy Boundaries**: Review the audited surfaces and remaining boundaries in [`docs/08-technical-architecture-and-database.md`](./08-technical-architecture-and-database.md). Do **not** assume zero PII leakage: startup logs in `cmd/*`, external proxy/DB/Redis logs, and unstructured free-text names in non-sensitive fields are outside the Go API's regex scrubbing handler.
- [ ] **Security & Privacy Audit (`P5-QA-01`)**: Verify security controls and implement cross-store data export and erasure.
- [ ] **Feature-First Policy**: Keep `BILLING_ENABLED=false`; payment endpoints are disabled and gateway keys alone are insufficient to enable billing safely.
- [ ] **HA Failover & Load Balancing**: Verify deployment topology, health checks and failover.
- [ ] **Backups & DR (`P5-INFRA-01`)**: Implement and test authenticated backup integrity, safe storage, and restore before relying on these scripts.

## 2. Staged Beta Rollout Plan
1. **Stage 1 — Staging Soak (48h)**: Run `tests/load/peak-daily-orbit.k6.js` targeting P95 `<250ms` and `<1%` error rate; inspect Grafana dashboard (`docker/monitoring/grafana-dashboard.json`) using the monitoring overlay (`docker/monitoring/docker-compose.monitoring.yml`).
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
- **Database**: A verified restore procedure is not yet available; do not use the current scripts as a production recovery guarantee.
