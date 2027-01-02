# PlanetLogi — Multi-Agent Execution & Coordination Protocol

Use [architecture map](docs/architecture-map.md) to find portal routes, API handlers, focused checks. Update map in same PR as changes to these boundaries or commands.

Mandatory workflow for all AI agents and humans working on **PlanetLogi** in parallel. Follow strictly: avoid merge conflicts, duplicate work, broken deps, inconsistent conventions.

---

## 1. Mandatory Task Lifecycle & Coordination Rules

All active work tracked in **GitHub Issues and PRs**, not `TASKS.md`.

> **DO NOT EDIT `TASKS.md`:** [`TASKS.md`](./TASKS.md) is **frozen, read-only archive** of initial Phase 0–5 build. Never add `ISSUE-*` entries, PR review rounds, status checkboxes, or handoff log rows. Shared log edits cause merge conflicts across parallel PRs.

### Step-by-Step Execution Protocol
1. **Before Starting**:
   - Start from latest `origin/main` on dedicated feature/fix branch (Section 5).
   - Check assigned GitHub Issue (and linked open PRs) for scope, deps, acceptance criteria.
   - Track ownership/coordination on **Issue / PR** (assignee, labels, comments), not repo tracking files.
2. **During Execution**:
   - Read exact linked spec section in `docs/` before implementing.
   - Only modify files within task's declared **Scope / Directory Ownership** (Section 2).
   - Required shared-file change (e.g. `apps/api/db/migrations/`, OpenAPI contract / `packages/api-client/`, `packages/i18n/` base files): check open PRs touching that area, coordinate in Issue/PR or split into tiny prerequisite PR.
   - Blocked: document exact, actionable blocker in **Issue or PR comment**.
3. **Upon Completion (verify before opening / updating PR!)**:
   - Verify EVERY acceptance criterion in Issue and referenced `docs/*.md`.
   - Run checks for your track (`typecheck`, `lint`, `unit/integration tests`, `build`).
   - Confirm **`en`** and **`id`** translation keys exist for every user-facing string you added.
   - Put concise **Handoff & Verification Summary** in **PR description** (not `TASKS.md`):
     - What was built, key file paths
     - New env vars, migrations, API endpoints downstream agents need
     - Verification commands run + results
4. **Release Rule**:
   - Stopping mid-task: MUST revert incomplete breaking changes, OR leave draft PR / Issue comment with exact partial progress and blockers so next agent can resume.

---

## 2. Parallel Workstreams & Directory Ownership Matrix

Ownership zones let 4–8 agents work without file conflicts:

| Track Code | Agent Role | Primary Directory Ownership | Shared Touchpoints (Coordinate!) |
|---|---|---|---|
| `INFRA` | Infra & DevOps | `/`, `docker/`, `.github/`, `packages/config/` | `package.json`, `turbo.json`, `Makefile` |
| `DB` | Database & Schema | `apps/api/db/` (`goose` SQL migrations, `sqlc` queries, seeds) | `apps/api/internal/db/` (generated) |
| `SHARED` | API Contract & i18n | `packages/api-client/`, `packages/i18n/` | OpenAPI spec, locale JSONs |
| `UI` | Galaxy Design System | `packages/ui/`, `apps/web/src/styles/` | Tailwind theme tokens |
| `BE` | Go Backend API & Workers | `apps/api/internal/modules/<module>/` (one agent per module!) | `apps/api/internal/server/router.go` |
| `ENGINE` | Math Engine & Tools | `apps/api/internal/mathengine/` (Go), `apps/web/src/components/question-player/` (React) | OpenAPI question DTOs |
| `FE` | Student & Portal Frontend | `apps/web/src/routes/$locale/<feature>/` (one agent per route group!) | Navigation shell, root layout |
| `GAMES` | Brain Galaxy Mini-Games | `packages/brain-games/`, `apps/web/src/routes/$locale/brain-galaxy/` | Session timer API |
| `CONTENT` | Curriculum & Bilingual Content | `content/curricula/`, `content/questions/`, `content/stories/` | Go seed CLI |
| `QA` | Testing & Security | `tests/e2e/`, `tests/security/`, `tests/load/` | Test fixtures |

### Parallel Academy movies
- Claim one curriculum lesson code per PR. Run `pnpm movie:new <code>` from the repository root. Replace the counting example with the actual lesson before review.
- Own only `apps/web/src/routes/$locale/academy/movie/lessons/<code>/` for a standalone movie. Keep its art, bilingual JSON, tests and preview there. The player, audit and visual checks discover it automatically.
- Leave the shared movie lists, legacy fixtures and Academy translations alone. Coordinate shared player, audio, artwork or curriculum changes in a separate prerequisite PR.
- Run `pnpm movie:check` and verify both languages at all three viewports. See the [architecture map](docs/architecture-map.md#academy-movies).

### Conflict-Avoidance Rules
- **Modular Routing**: TanStack Router file-based routing (`apps/web/src/routes/$locale/...`) on frontend, per-module `RegisterRoutes(api)` functions in Go (`apps/api/internal/modules/<module>/`), so agents don't collide on giant route files.
- **OpenAPI Contract Sync**: When `BE` agent changes request/response DTOs, regenerate `openapi.json` and `packages/api-client/` (`pnpm api:gen`) so `FE` gets updated TS types.
- **Per-Feature i18n Namespaces**: Translations go in namespaced files (`packages/i18n/locales/{en,id}/{feature}.json`, e.g. `daily-orbit.json`, `space-academy.json`, `astro-quiz.json`), not one giant `common.json`.
- **Additive SQL Migrations**: Never edit applied `goose` migration; add new timestamped `.sql` migration and run `sqlc generate`.

---

## 3. Non-Negotiable Engineering & Product Guardrails

1. **Original Branding Only**:
   - Every string, comment, identifier, asset filename, CSS token, doc uses **PlanetLogi** galaxy terminology. Never reference external competitor brand names in code, docs, tests, or git history.
2. **Grades 1–6 Scope**:
   - All UI, curricula, content for **Elementary School Grades 1–6 (Primary 1–6, ages 6–12)**.
3. **Bilingual Parity (`en` & `id`)**:
   - Zero hardcoded user-facing strings in TSX/TS components. Every label, toast, error message, math hint, story page MUST resolve via i18n in both `en` and `id`.
   - Keep math notation localization consistent (decimal separator, currency display rules: [`docs/07-i18n-multilanguage-architecture.md`](./docs/07-i18n-multilanguage-architecture.md)).
4. **Responsive Web + PWA First**:
   - Every screen MUST be tested on **3 viewports**: Mobile (`375px`), Tablet/iPad (`768px–1024px`, primary learning device), Desktop (`1440px+`).
   - Child UI touch targets MUST be at least `44x44px` (`48x48px` preferred for Grades 1–2).
5. **Server-Side Authority for Economy & Timing**:
   - Never trust client clocks or client-submitted scores for **Star Points (SP)**, **Astro Coins (AC)**, **XP**, **Daily Orbit operating hours (06:00–22:00)**, **Change Question daily limit (3/day)**, **Star Duel energy (3/day)**, or **Brain Galaxy 25-minute daily cap**. Backend MUST enforce all, using user's configured timezone.
6. **Child Privacy & Safety**:
   - Never expose raw student full names, emails, phone numbers on public/school/national leaderboards or Peer Challenge matchmaking. Always masked display names + avatars/Astro Buddies.
   - Parent-sensitive endpoints (settings, OTP, billing, profile edits) require authenticated parent session / OTP verification.
7. **Feature-First Delivery (Monetization Deferred to Phase 5)**:
   - **Phases 0–4**: ALL features MUST stay **100% unlocked for all users** (no paywalls, locked modals, payment gates).
   - No payment gateways or plan-tier restrictions until **Phase 5** (`P5-BE-01`, `P5-FE-01`), after all core Student, Parent, Teacher, Brain Galaxy, CMS features are done. Keep entitlement checks behind simple default-allow interface so Phase 5 wires in plans without rewriting feature code.

---

## 4. Definition of Done (DoD) Checklist

Before marking PR ready for review / merge, confirm:
- [ ] All acceptance criteria in Issue and referenced `docs/*.md` met.
- [ ] Compiles with zero errors (`pnpm typecheck` for web/packages; `go vet ./...` & `go build ./...` for Go API).
- [ ] Lint/format pass (`pnpm lint` for TS/React; `golangci-lint run` for Go).
- [ ] Unit/integration tests added and passing for core business logic and API endpoints.
- [ ] `en` and `id` keys exist, render without missing-key warnings or layout overflow.
- [ ] Responsive verified on mobile, tablet, desktop (UI tasks).
- [ ] No hardcoded secrets, PII leaks, competitor brand strings.
- [ ] `TASKS.md` NOT modified; handoff notes and verification results in PR description.

---

## 5. Git Branch & Commit Convention (When Using Git)

- **Branch naming**: `<track>/<issue-or-task-id>-<short-slug>` (e.g. `be/issue-212-astro-buddy`, `fe/p1-fe-03-question-player`).
- **Commit format**: `<type>(<scope>): [<ISSUE-OR-TASK-ID>] <concise summary>`
  - Example: `feat(daily-orbit): [ISSUE-212] implement Astro Buddy save state`
- **Small, Frequent Merges**: Merge completed atomic tasks into `main` promptly to unblock downstream tasks.
- **Review Before Merge**: every PR, including when user asks for autonomous work:
  1. After opening PR, start review subthread with Opencode `deepseek-4.1-flash` effort max.
  2. Wait for CodeRabbit and other reviewers. CodeRabbit reviews once per PR. If rate-limited, comment `@coderabbitai review` when limit ends.
  3. Check each finding, fix real ones, have subthread reviewer review changes again. Repeat until no blockers remain.
  4. Merge only after at least 2 completed reviews. Rate-limited, skipped or neutral check does not count.
- **Squash Merge Only**: ALWAYS **squash merge** (`gh pr merge --squash` / GitHub `squash` method) into `main` for clean linear history. Never regular merge commits or multi-commit merges into `main`.

---

## 6. Canonical Bilingual Terminology Glossary (`en` / `id`)

Use these exact terms in UI strings, reports, new copy:

| Concept | English (`en`) | Indonesian (`id`) |
|---|---|---|
| Daily Orbit | Daily Orbit | Orbit Harian |
| Streak / Orbit Streak | Streak / Orbit Streak | Runtutan / Runtutan Orbit |
| Star Crew | Star Crew | Kru Bintang |
| Super Nova Games | Super Sight, Super Warp | Super Sight, Super Warp |
| Division Remainder | `R` (e.g. `2 R 5`) | `sisa` (e.g. `2 sisa 5`) |
| Weekday Labels | Mon Tue Wed Thu Fri Sat Sun | Sen Sel Rab Kam Jum Sab Min |
