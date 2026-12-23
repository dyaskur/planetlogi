# PlanetLogi — Staged Beta Rollout & Production Launch Runbook

> **Task**: `P5-OPS-01` • **Architecture**: Cloudflare Pages (Static Web + PWA) + Multi-VPS Stateless Go API (`GET /healthz`, `GET /readyz`, `GET /metrics`) + Managed PostgreSQL 16 + Redis 7 + Cloudflare R2.

> **Not a production-ready runbook.** The gates and restore procedure below are planned, not verified. Billing, privacy, backup integrity, restore and deployment require independent implementation and validation. Use synthetic data only for an isolated demo.

## 1. Pre-Launch Gates (All Green Required)
- [ ] **Code & Tests**: From `apps/api`, run `go vet ./...` and `go test -race ./...`; from the repository root, run pnpm i18n, typecheck, lint, test and build.
- [ ] **Security & Privacy Audit (`P5-QA-01`)**: Verify security controls and implement cross-store data export and erasure.
- [ ] **Feature-First Policy**: Keep `BILLING_ENABLED=false`; payment endpoints are disabled and gateway keys alone are insufficient to enable billing safely.
- [ ] **HA Failover & Load Balancing**: Verify deployment topology, health checks and failover.
- [ ] **Backups & DR (`P5-INFRA-01`)**: Implement and test authenticated backup integrity, safe storage, and restore before relying on these scripts.

## 2. Staged Beta Rollout Plan
1. **Stage 1 — Staging Soak (48h)**: Run `tests/load/peak-daily-orbit.k6.js` targeting P95 `<250ms` and `<1%` error rate; inspect Grafana dashboard (`docker/monitoring/grafana-dashboard.json`).
2. **Stage 2 — Closed Pilot Beta (G1–G6 Families & 2 Pilot Schools)**: Onboard 100–300 elementary students (`en` & `id`). Track D1 retention (`>=45%`), D7 retention (`>=25%`), Daily Orbit completion rate (`>=60%`), and crash-free sessions (`>=99.5%`).
3. **Stage 3 — Public Launch Cutover**:
   - Promote static build to Cloudflare Pages production (`planetlogi.com`).
   - **Star Duel transaction cutover (PR #37)**. Before the first upgrade, block all traffic to `/api/v1/duels/*` at every ingress, including lobby GETs that can seed invitations. Drain in-flight requests and stop all legacy API processes with database access. Disable automatic restarts of legacy images. Verify zero legacy replicas and no in-flight requests before starting the new version. Keep traffic blocked if this cannot be confirmed.
   - Start only transaction-aware nodes. Check readiness on each node, then use a synthetic account to start on one node and resume on another. Verify a single energy debit and one reward after retry before reopening duel traffic.
   - For subsequent upgrades with compatible writers, run a zero-downtime rolling deploy across Go API VPS nodes (`api-node-1`, `api-node-2`) verifying `/readyz` returns `200` on each node before draining the next.
   - Verify Prometheus `/metrics` scraping and uptime alerts active.

## 3. Instant Rollback Procedure
- **Frontend (Cloudflare Pages)**: One-click rollback to previous deployment hash in Cloudflare Pages Dashboard (`<15s` global edge propagation).
- **Backend (Go API on Coolify / VPS)**: Use a previous immutable image only if it supports the current transactional duel writes. Before rolling back across the cutover, block all duel routes and drain all writers again. Keep duel traffic disabled until compatible writers are restored and the cross-node check passes.
- **Database**: A verified restore procedure is not yet available; do not use the current scripts as a production recovery guarantee.
