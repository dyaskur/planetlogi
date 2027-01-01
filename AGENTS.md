# PlanetLogi — Multi-Agent Execution & Coordination Protocol

Use the [architecture map](docs/architecture-map.md) to find portal routes, API handlers and focused checks. Update the map in the same PR as changes to these boundaries or commands.

This file defines the mandatory workflow for all AI coding agents and human contributors working on **PlanetLogi** in parallel. Every agent MUST follow these rules strictly to avoid merge conflicts, duplicate work, broken dependencies, or inconsistent conventions.

---

## 1. Mandatory Task Lifecycle & Coordination Rules

All active work is tracked in **GitHub Issues and Pull Requests** — not in `TASKS.md`.

> **DO NOT EDIT `TASKS.md`:** [`TASKS.md`](./TASKS.md) is a **frozen, read-only historical archive** from the initial Phase 0–5 build. Never add `ISSUE-*` entries, PR review rounds, status checkboxes, or handoff log rows to `TASKS.md`. Editing a shared log file causes unnecessary merge conflicts across parallel PRs.

### Step-by-Step Execution Protocol
1. **Before Starting Any Work**:
   - Start from the latest `origin/main` on a dedicated feature/fix branch (see Section 5).
   - Check the assigned GitHub Issue (and any linked open PRs) for scope, dependencies, and acceptance criteria.
   - Track ownership and coordination on the **GitHub Issue / PR** (assignee, labels, or comments) rather than editing repository tracking files.
2. **During Execution**:
   - Read the exact linked spec section in `docs/` before implementing.
   - Only modify files within your task's declared **Scope / Directory Ownership** (see Section 2).
   - If you discover a required shared-file change (e.g., `apps/api/db/migrations/`, OpenAPI contract / `packages/api-client/`, or `packages/i18n/` base files), check open PRs touching that area and coordinate in the GitHub Issue/PR or split into a tiny prerequisite PR.
   - If blocked for any reason, document the exact, actionable blocker in the **GitHub Issue or PR comment**.
3. **Upon Completion (Verify Before Opening / Updating PR!)**:
   - Verify EVERY Acceptance Criterion listed in the GitHub Issue and referenced `docs/*.md`.
   - Run automated checks relevant to your track (`typecheck`, `lint`, `unit/integration tests`, `build`).
   - Confirm both **English (`en`)** and **Indonesian (`id`)** translation keys exist for every user-facing string you introduced.
   - Put a concise **Handoff & Verification Summary** in the **PR description** (not in `TASKS.md`) noting:
     - What was built & key file paths
     - Any new env vars, migrations, or API endpoints downstream agents need to know
     - Verification commands run and their results.
4. **Release Rule**:
   - If an agent stops mid-task without finishing, it MUST either revert incomplete breaking changes, OR leave a draft PR / GitHub Issue comment documenting exact partial progress and blockers so the next agent can resume cleanly.

---

## 2. Parallel Workstreams & Directory Ownership Matrix

To allow 4–8 agents to work simultaneously without file conflicts, the monorepo is partitioned into clean ownership zones:

| Track Code | Agent Role | Primary Directory Ownership | Shared Touchpoints (Coordinate!) |
|---|---|---|---|
| `INFRA` | Infra & DevOps Agent | `/`, `docker/`, `.github/`, `packages/config/` | `package.json`, `turbo.json`, `Makefile` |
| `DB` | Database & Schema Agent | `apps/api/db/` (`goose` SQL migrations, `sqlc` queries, seeds) | `apps/api/internal/db/` (generated) |
| `SHARED` | API Contract & i18n Agent | `packages/api-client/`, `packages/i18n/` | OpenAPI spec, locale JSONs |
| `UI` | Galaxy Design System Agent | `packages/ui/`, `apps/web/src/styles/` | Tailwind theme tokens |
| `BE` | Go Backend API & Workers Agent | `apps/api/internal/modules/<module>/` (one agent per module!) | `apps/api/internal/server/router.go` |
| `ENGINE` | Math Engine & Tools Agent | `apps/api/internal/mathengine/` (Go), `apps/web/src/components/question-player/` (React) | OpenAPI question DTOs |
| `FE` | Student & Portal Frontend Agent | `apps/web/src/routes/$locale/<feature>/` (one agent per route group!) | Navigation shell, root layout |
| `GAMES` | Brain Galaxy Mini-Games Agent | `packages/brain-games/`, `apps/web/src/routes/$locale/brain-galaxy/` | Session timer API |
| `CONTENT` | Curriculum & Bilingual Content Agent | `content/curricula/`, `content/questions/`, `content/stories/` | Go seed CLI |
| `QA` | Testing & Security Agent | `tests/e2e/`, `tests/security/`, `tests/load/` | Test fixtures |

### Conflict-Avoidance Rules
- **Modular Routing**: Use TanStack Router file-based routing (`apps/web/src/routes/$locale/...`) on the frontend and per-module `RegisterRoutes(api)` functions in Go (`apps/api/internal/modules/<module>/`) so parallel agents do not collide on giant route files.
- **OpenAPI Contract Sync**: Whenever a Go `BE` agent changes request/response DTOs, regenerate `openapi.json` and `packages/api-client/` (`pnpm api:gen`) so `FE` agents immediately get updated TypeScript types.
- **Per-Feature i18n Namespaces**: Store translations in namespaced files (`packages/i18n/locales/{en,id}/{feature}.json`, e.g., `daily-orbit.json`, `space-academy.json`, `astro-quiz.json`) instead of one giant `common.json` so parallel frontend agents never clash on locale files.
- **Additive SQL Migrations**: Never edit an already-applied `goose` SQL migration file; always add a new timestamped `.sql` migration and run `sqlc generate`.

---

## 3. Non-Negotiable Engineering & Product Guardrails

1. **Original Branding Only**:
   - Every string, comment, code identifier, asset filename, CSS token, and doc must use **PlanetLogi** galaxy terminology. Never reference external competitor brand names anywhere in code, docs, tests, or git history.
2. **Grades 1–6 Scope**:
   - Design all UI, curricula, and content for **Elementary School Grades 1–6 (Primary 1–6, ages 6–12)**.
3. **Bilingual Parity (`en` & `id`)**:
   - Zero hardcoded user-facing strings in TSX/TS components. Every label, toast, error message, math hint, and story page MUST resolve via the i18n system in both `en` and `id`.
   - Maintain consistent math notation localization (e.g., decimal separator & currency display rules defined in [`docs/07-i18n-multilanguage-architecture.md`](./docs/07-i18n-multilanguage-architecture.md)).
4. **Responsive Web + PWA First**:
   - Every screen MUST be tested across **3 viewports**: Mobile (`375px`), Tablet/iPad (`768px–1024px`, primary elementary learning device), and Desktop (`1440px+`).
   - Touch targets for child UI controls MUST be at least `44x44px` (`48x48px` preferred for Grades 1–2).
5. **Server-Side Authority for Economy & Timing**:
   - Never trust client clocks or client-submitted scores for **Star Points (SP)**, **Astro Coins (AC)**, **XP**, **Daily Orbit operating hours (06:00–22:00)**, **Change Question daily limit (3/day)**, **Star Duel energy (3/day)**, or **Brain Galaxy 25-minute daily cap**. All rules MUST be enforced authoritatively on the backend using the user's configured timezone.
6. **Child Privacy & Safety**:
   - Never expose raw student full names, emails, or phone numbers on public/school/national leaderboards or in Peer Challenge matchmaking. Always use masked display names + avatars/Astro Buddies.
   - Parent-sensitive endpoints (settings, OTP, billing, profile edits) require authenticated parent session / OTP verification.
7. **Feature-First Delivery (Monetization Deferred to Phase 5)**:
   - During **Phases 0–4**, ALL product features MUST remain **100% unlocked for all users** (no paywalls, locked modals, or payment gates).
   - Do not implement payment gateways or plan-tier restrictions until **Phase 5** (`P5-BE-01`, `P5-FE-01`), after all core Student, Parent, Teacher, Brain Galaxy, and CMS features are finished. Keep any entitlement checks behind a simple default-allow interface so Phase 5 can wire in plans cleanly without rewriting feature code.

---

## 4. Definition of Done (DoD) Checklist

Before marking a PR ready for review / merge, confirm:
- [ ] All acceptance criteria in the GitHub Issue and referenced `docs/*.md` are met.
- [ ] Code compiles cleanly (`pnpm typecheck` for web/packages; `go vet ./...` & `go build ./...` for Go API) with zero errors.
- [ ] Linter and formatter pass (`pnpm lint` for TS/React; `golangci-lint run` for Go).
- [ ] Unit/integration tests added and passing for core business logic and API endpoints.
- [ ] Both `en` and `id` locale keys exist and render without missing-key warnings or layout overflow.
- [ ] Responsive behavior verified on mobile, tablet, and desktop widths (for UI tasks).
- [ ] No hardcoded secrets, PII leaks, or competitor brand strings.
- [ ] `TASKS.md` was NOT modified; handoff notes and verification results are documented in the PR description.

---

## 5. Git Branch & Commit Convention (When Using Git)

- **Branch naming**: `<track>/<issue-or-task-id>-<short-slug>` (e.g., `be/issue-212-astro-buddy`, `fe/p1-fe-03-question-player`).
- **Commit format**: `<type>(<scope>): [<ISSUE-OR-TASK-ID>] <concise summary>`
  - Example: `feat(daily-orbit): [ISSUE-212] implement Astro Buddy save state`
- **Small, Frequent Merges**: Merge completed atomic tasks into `main` promptly so downstream dependent tasks unblock quickly.
- **Review Before Merge**: every PR follows this process, including when the user asks for autonomous work:
  1. After opening the PR, check the remaining Antigravity quota with `agy usage --json`. With more than 50% left, start a review subthread with Antigravity `gemini-4-neon` (provider instance `antigravity`). With 50% or less, or if the quota cannot be read, ask the user before starting it. Use Codex `gpt-6.3-astra` for reviews only when the user asks.
  2. Wait for CodeRabbit and the other reviewers. CodeRabbit reviews once per PR. If it is rate-limited, comment `@coderabbitai review` when the limit ends.
  3. Check each finding, fix the real ones, and have the subthread reviewer review the changes again. Repeat until no blockers remain.
  4. Merge only after at least 2 completed reviews. A rate-limited, skipped or neutral check does not count.
- **Squash Merge Only**: ALWAYS use **squash merge** (`gh pr merge --squash` / GitHub `squash` method) when merging PRs into `main` to keep commit history clean and linear. Never use regular merge commits or messy multi-commit merges into `main`.

---

## 6. Canonical Bilingual Terminology Glossary (`en` / `id`)

Use these exact terms across UI strings, reports, and new copy so every page stays consistent:

| Concept | English (`en`) | Indonesian (`id`) |
|---|---|---|
| Daily Orbit | Daily Orbit | Orbit Harian |
| Streak / Orbit Streak | Streak / Orbit Streak | Runtutan / Runtutan Orbit |
| Star Crew | Star Crew | Kru Bintang |
| Super Nova Games | Super Sight, Super Warp | Super Sight, Super Warp |
| Division Remainder | `R` (e.g. `2 R 5`) | `sisa` (e.g. `2 sisa 5`) |
| Weekday Labels | Mon Tue Wed Thu Fri Sat Sun | Sen Sel Rab Kam Jum Sab Min |
