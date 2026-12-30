# PlanetLogi architecture map

[Rollout #264](https://github.com/dyaskur/planetlogi/issues/264) tracks the multi-portal rollout. Release 1 (Phases 0–5, #265–#270) is live at `3e3c657` and audited in Phase 6 (#271); the Phase 0 baseline at `9c6daa4` (2026-12-29) is preserved below for comparison. Keep this map current when moving a route, dependency or command.

## Find a workflow

Start at [apps/web/src/main.tsx](../apps/web/src/main.tsx) and [apps/web/src/router.tsx](../apps/web/src/router.tsx) for public/student/parent/teacher routes, or [apps/admin/src/main.tsx](../apps/admin/src/main.tsx) and [apps/admin/src/app/router.tsx](../apps/admin/src/app/router.tsx) for staff CMS and school onboarding. Both apps serve `/en` and `/id`. Requests use [the shared client](../packages/api-client/src/index.ts) and `/api/v1`. [The Go server](../apps/api/cmd/server/main.go) wires handlers under `apps/api/internal/modules/`. Check authorization there even when a control is hidden in React.

| Workflow | Entry point and client | Go implementation | Regression checks |
|---|---|---|---|
| School onboarding | `apps/admin/src/main.tsx` → `apps/admin/src/app/router.tsx` (`/en`, `/id`) → `src/features/cms/AdminCmsPage.tsx` → `src/features/schools/AdminSchoolsOnboarding.tsx` (web `/$locale/admin` redirects to `VITE_ADMIN_URL`). List, create and manage staff via `getAdminSchools`, `createAdminSchool`, `addAdminSchoolMember` and `revokeAdminSchoolMember`. | [school/onboarding.go](../apps/api/internal/modules/school/onboarding.go) enforces `ADMIN` in `resolveAdmin` and `registerAdminOnboardingRoutes` (plus service-level role checks) on `/api/v1/admin/schools` and membership routes. | `apps/admin/src/features/schools/AdminSchoolsOnboarding.test.tsx`, `school/onboarding_test.go` and `onboarding_pg_test.go` |
| Report a question | [QuestionReportDialog](../apps/web/src/components/question-player/QuestionReportDialog.tsx) calls `reportQuestion`. Staff read the feedback queue in `apps/admin` (`src/features/cms/cmsApi.ts` and `AdminCmsPage.tsx`). | [admincms/question_report.go](../apps/api/internal/modules/admincms/question_report.go) accepts a signed-in user's `POST /help/question-reports`. [admincms/service.go](../apps/api/internal/modules/admincms/service.go) serves `/admin/cms/overview` and feedback triage. | `admincms/help_feedback_test.go`, `pg_handler_test.go`, `tests/e2e/admin-cms-durable.spec.ts` |
| Register a family | `/register` → `(auth)/register/RegisterPage.tsx` → `registerParent` with consent and optional first child. If `sessionIssued` is false, prompt for login. Otherwise open `/parent` with a child or `/profile-settings` without one. | [auth/handler.go](../apps/api/internal/modules/auth/handler.go) handles `POST /auth/register` and session cookies. [auth/service.go](../apps/api/internal/modules/auth/service.go) handles registration rules. | `auth/service_test.go` covers consent, conflicts and limits. Include both registration destinations and the login fallback in the parent pilot. |

## Navigation and identity

- The shell waits for hydration except for pricing, help, leaderboard and What's New. Public landing pages and auth routes live outside the shell. Students start at `/dashboard`. `/brain-galaxy` explicitly requires `STUDENT`. Parent overview queries in `parent/ParentPortalPage.tsx` require `PARENT` and scope data to the selected linked child.
- `/teacher` accepts `TEACHER`, `SCHOOL_ADMIN` and `ADMIN`. The web CMS has moved to `apps/admin` (`https://admin.planetlogi.yaskur.net`). [adminUrl.ts](../apps/web/src/config/adminUrl.ts) validates `VITE_ADMIN_URL` strictly (defaulting to `http://127.0.0.1:5174` only in local dev, failing closed in prod, and preventing self-origin loops) for `TopNavShell`, `HelpPage`, `LoginPage` and `SessionExpiredModal`. Legacy `/en/admin`, `/id/admin`, and `/$locale/admin/$` bookmarks render [AdminPortalRedirectPage.tsx](../apps/web/src/routes/$locale/admin-redirect/AdminPortalRedirectPage.tsx) (handling offline installed PWAs) alongside the Cloudflare Pages Advanced Mode edge redirect worker (`dist/_worker.js` + `dist/_routes.json`) emitted by [admin-redirect-worker.mjs](../apps/web/scripts/admin-redirect-worker.mjs) during production builds (strips incoming query parameters and emits an empty `#` fragment to block RFC 9110 §10.2.2 fragment inheritance, with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex, nofollow`; verified post-deploy by [verify-web-admin-redirect-live.mjs](../scripts/ci/verify-web-admin-redirect-live.mjs)). Preserve authorized teacher access and old bookmarks.
- [authStore.ts](../apps/web/src/store/authStore.ts) instantiates [createAuthStore](../packages/auth/src/createAuthStore.ts) from `@planetlogi/auth` (per-instance session counters, role predicates and lifecycle hooks) and keeps web's `API_BASE` configuration and account-scoped query clearing local. The API client coordinates single-flight refresh per instance. The web portals (student, parent, teacher) share `apps/web`'s session in one browser profile, while `apps/admin` maintains an isolated host-only session on `admin.planetlogi.yaskur.net`. Switching the child report does not sign in as that student.
- **Shared package entry points** — Import `@planetlogi/i18n/config` (pure path/cookie/precedence locale helpers), `@planetlogi/i18n/format`, `@planetlogi/i18n/namespaces/<ns>` (paired bilingual namespace modules), or `@planetlogi/i18n/locales/{en,id}/<ns>.json` directly; keep DOM/cookie writes in apps. `@planetlogi/ui` exports explicit components (`./GalaxyButton`, `./GalaxyCard`, `./CurrencyPill`, `./DifficultyMeter`, `./ProficiencyPill`, `./StarRating`, `./planets`) and `./tokens.css` (marked in `sideEffects`). `@planetlogi/api-client` stays unsplit after Phase 3 measurement (33,750 / 1,181,060 rendered bytes = 2.86% of `apps/admin`).
- **Admin app (`apps/admin`, Phase 3 / #268, cutover Phase 5 / #270)** — Separate Vite + React SPA (no PWA manifest, service worker, or marketing prerender); web's `apps/web/src/routes/$locale/admin/` is retired and replaced by `admin-redirect/AdminPortalRedirectPage.tsx`. [router.tsx](../apps/admin/src/app/router.tsx) serves `/en` and `/id` (plus `/$locale/login` and `/$locale/admin` redirect). [authStore.ts](../apps/admin/src/auth/authStore.ts) always uses same-origin `/api` in the browser (never inheriting shared `VITE_API_BASE_URL`), instantiates `@planetlogi/auth`, and clears **all** cached admin queries and mutations on expiry, logout, and account switch; `queryClient.ts` sets `networkMode: "always"`, `gcTime: 0` (immediate eviction once unobserved), and `retry: false`, while sensitive school mutations reset on settle and strip temporary passwords before returning. [AdminLoginPage.tsx](../apps/admin/src/auth/AdminLoginPage.tsx) gates login submission on hydration completion with transient-error retry. [AdminRoleGate.tsx](../apps/admin/src/auth/AdminRoleGate.tsx) unmounts private views immediately on expiry and enforces `ADMIN` / `CONTENT_EDITOR` for CMS (`ADMIN` only for school onboarding in `src/features/schools/AdminSchoolsOnboarding.tsx`; [StaffCredentialModal.tsx](../apps/admin/src/features/schools/StaffCredentialModal.tsx) is owned by `AdminCmsPage` so one-time credentials survive CMS tab switches while clearing on expiry/account switch). `src/i18n/init.ts` imports only `common`, `auth`, and `teacher-admin` namespaces alongside local `admin-app` and `admin-cms`.
- **Verified deployment** — The [deploy workflow](../.github/workflows/deploy-web.yml) reads `SITE_ORIGIN` and `VITE_API_BASE_URL`, which resolve to `https://planetlogi.yaskur.net` and `https://api.yaskur.net` in production (verified from the public `/en/login` entry and manifest). The [manifest](https://planetlogi.yaskur.net/manifest.webmanifest) starts at `/` with root scope. The SPA redirects the root to localized login. [Vite](../apps/web/vite.config.ts) registers the auto-updating worker and proxies local `/api` to port 8080.
- **Verified live session isolation & cookies (Phases 4–5)** — Production auth uses **host-only** `HttpOnly; Secure; SameSite=Lax` cookies (`COOKIE_DOMAIN=` empty): `pl_access` at `Path=/` and `pl_refresh` at `Path=/api/v1/auth`, emitted as separate `Set-Cookie` headers with zero CORS headers on the admin `/api/*` proxy. Live single-context two-host smoke test passed 10/10 (separate sessions, RBAC, independent refresh and logout; ephemeral accounts deleted). Phase 5 cutover (`3e3c657`, web deploy `18053876.planetlogi.pages.dev`) is live on `planetlogi.yaskur.net` and passed 5/5 live edge redirect checks (`verify-web-admin-redirect-live.mjs`) plus HTTP `200` on `/`, `/en/landing`, and `admin.planetlogi.yaskur.net/`. Never record cookie values. See [origin checks](../apps/api/internal/server/server.go) and [configuration](../apps/api/internal/config/config.go).
- **Live deployment, rollback IDs & rehearsal (Phase 4 / #269 & Phase 5 / #270)** — `https://admin.planetlogi.yaskur.net` is live on Cloudflare Pages project `planetlogi-admin` (Google-issued TLS active; proxied CNAME on `yaskur.net`; VPS `aicsbench-vps` `ALLOWED_ORIGINS` includes both portals with empty `COOKIE_DOMAIN`). Known-good rollback deployments: Web (`planetlogi`) post-cutover `18053876.planetlogi.pages.dev` (`3e3c657`; preserves `/en/admin` & `/id/admin` edge redirects), pre-cutover `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc` (`dc4003c`; restores legacy web admin UI instead of redirecting to `apps/admin`), Admin (`planetlogi-admin`) `33289a35-9e55-4d6e-bd18-fb5cbf4760a2` (`3bd0e0a`). Web rollback rehearsal executed by `dyaskur` (automated via Cloudflare Pages API) on `2026-12-29T22:32:57Z–22:33:07Z` (`2026-12-30 05:32:57–05:33:07 WIB`): rolled `planetlogi` back from `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc` to `e4620318-6588-4859-9b0f-54dab98fae60` (`12a7cd0`), verified `200` on `/`, `/en/landing`, and unaffected `admin.planetlogi.yaskur.net/`, then restored `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc` (`200` on all three URLs).
- **Planned / Phase 7 entries in place** — Independent `public`, `student`, `parent`, and `teacher` portal entry points live under `apps/web/src/portals/` (Phase 7 / #272; full inventory in [portal-route-inventory.md](./portal-route-inventory.md)), building to isolated `apps/web/dist-portals/{public,student,parent,teacher}` without moving live users yet. Phases 8–10 (#273–#275) cut users over one portal at a time. Keep one Go API.
- **Admin deployment & proxy (Phase 4 / #269)** — [apps/admin/functions/api/[[path]].ts](../apps/admin/functions/api/[[path]].ts) delegates to [proxy.ts](../apps/admin/functions/_lib/proxy.ts) (`proxy.test.ts`), paired with [apps/admin/public/_headers](../apps/admin/public/_headers) (`X-Robots-Tag: noindex, nofollow`) and [apps/admin/public/_routes.json](../apps/admin/public/_routes.json) (`/api/*`). [deploy-admin.yml](../.github/workflows/deploy-admin.yml) validates explicit origins and dist artifacts via [validate-admin-deploy.mjs](../scripts/ci/validate-admin-deploy.mjs) (`validate-admin-deploy.test.mjs`) before deploying to the separate `planetlogi-admin` Cloudflare Pages project; previews require an isolated `ADMIN_PREVIEW_API_UPSTREAM_ORIGIN` strictly different from production. See [admin-deployment-runbook.md](./admin-deployment-runbook.md) for provisioning, live smoke tests, and rollback.

## Root commands and local hosts

Start the shared Go API on `http://localhost:8080` with host-only cookies (`COOKIE_DOMAIN=` empty, matching `.env.example`), then run one or both frontends on distinct hostnames so cookies stay isolated per RFC 6265. In non-production environments (`APP_ENV != production`), Go's default `ALLOWED_ORIGINS` allows both `WEB_ORIGIN` (`http://localhost:5173`) and `ADMIN_ORIGIN` (`http://127.0.0.1:5174`); production keeps only `WEB_ORIGIN` unless `ALLOWED_ORIGINS` is explicitly configured. Keep `VITE_API_BASE_URL` empty locally so Vite's `/api` proxy stays first-party (`apps/admin` always uses same-origin `/api` in the browser):

- `apps/web`: `http://localhost:5173` (`pnpm dev:web`)
- `apps/admin`: `http://127.0.0.1:5174` (`pnpm dev:admin`)

| Command | Purpose |
|---|---|
| `pnpm dev:web` / `pnpm dev:admin` | Start one frontend against the running Go API proxy on port `8080` |
| `pnpm dev:all` | Start both `apps/web` (`localhost:5173`) and `apps/admin` (`127.0.0.1:5174`) in parallel |
| `pnpm test:web [filter]` / `pnpm test:admin [filter]` | Run unit tests for one app with optional Vitest filter forwarding |
| `pnpm i18n:check:packages` | Check EN/ID key parity across 16 namespaces, module exports, and JSX literals for present apps (no web changelog dependency) |
| `pnpm check:web` | Boundaries, full `i18n:check` (incl. web changelog), Turbo typecheck/lint/test/build for `@planetlogi/web...`, and `pwa:verify` |
| `pnpm check:admin` | Boundaries, `i18n:check:packages`, and Turbo typecheck/lint/test/build for `@planetlogi/admin...` |
| `pnpm check:shared` | Boundaries, `i18n:check`, and Turbo typecheck/lint/test/build across `packages/*`, `apps/web`, and `apps/admin` |
| `pnpm verify:admin:independent` | Stage `apps/admin` + its 5 workspace packages in a temp dir without `apps/web` or `packages/brain-games`, install offline, run `check:admin`, `validate-admin-deploy.mjs --check-dist`, and `measure:admin` |
| `pnpm measure:admin` | Build `apps/admin` in a temp dir, assert no PWA/web/game modules, and report JS/CSS/`@planetlogi/api-client` sizes |
| `pnpm test:e2e:admin` | Run `tests/e2e/admin-app.spec.ts`, `tests/e2e/admin-cms-durable.spec.ts`, and `tests/e2e/admin-session-isolation.spec.ts` via `tests/e2e/playwright.admin.config.ts` (set `E2E_LIVE_API=1` with a seeded API to auto-start both web & admin Vite servers for cross-portal report tests; set `E2E_TTS_CONFIGURED=1` to assert live audio playback; override hosts via `E2E_WEB_BASE_URL` / `E2E_ADMIN_BASE_URL`) |
| `pnpm test:e2e:isolation` | Run two-host web (`localhost`) vs admin (`127.0.0.1` + real Pages Function proxy) session isolation E2E test |
| `pnpm dev:public` / `dev:student` / `dev:parent` / `dev:teacher` | Start one isolated web portal dev server (`5175`–`5178`) against the Go API proxy on port `8080` |
| `pnpm dev:portals` | Start combined web (`5173`), admin (`5174`), and all 4 web portals (`5175`–`5178`) in parallel |
| `pnpm build:portals` / `pnpm verify:portals` | Build all 4 isolated portals (`dist-portals/*`, sequentially for Vite 8 build lock) and verify dist isolation, forbidden-module exclusion, manifests, SW caches, and prerender rules |
| `pnpm check:public` / `check:student` / `check:parent` / `check:teacher` | Run boundaries, i18n, typecheck, lint, isolated portal build, portal router tests, and `verify-web-portals.mjs --audit-modules` for one portal |
| `pnpm test:e2e:family` | Run `tests/e2e/portal-entries.spec.ts` across all 4 isolated portals (`5175`–`5178`) plus legacy combined web (`5173`) |

CI track selection lives in [detect-changed-tracks.mjs](../scripts/ci/detect-changed-tracks.mjs) (`detect-changed-tracks.test.mjs`): `apps/admin/**` and `scripts/ci/verify-admin-independent.*` select only `admin-app`; portal-specific files (`apps/web/src/portals/{public,student,parent,teacher}/**` and owning route folders) select `web` plus only the owning `portal_<name>` job (`deploy-portals.yml` and `ci.yml`); multi-portal shared web files fan out only to consuming portals; combined-only files (`apps/web/src/router.tsx`, `deploy-web.yml`, `verify-pwa-dist.mjs`) select only `web`; shared frontend packages (incl. `packages/auth/**`) and root config select `admin` and all 4 web portals; and `packages/api-client/**` selects all 8 tracks.

## Reproduce the baseline

From the repository root with Node 24.1.0 and pnpm 9.15.4, run the following. [The measurement script](../apps/web/scripts/measure-portal.mjs) runs a production Vite build in a temporary directory and reads the actual chunk graph and Workbox manifest. Marketing HTML prerendering runs separately in the normal build.

```sh
pnpm install --frozen-lockfile
SITE_ORIGIN=https://planetlogi.yaskur.net VITE_API_BASE_URL=https://api.yaskur.net VITE_APP_NAME=PlanetLogi pnpm measure:portal
```

| Phase 0 metric | Raw bytes | Gzip bytes |
|---|---:|---:|
| SPA entry `assets/index-B5LKkUx1.js` | 1,443,277 | 381,720 |
| All emitted JS including lazy chunks and worker code | 1,880,968 | 502,870 |
| 20 unique precache URLs across file types | 1,982,180 | — |

The live entry filename matched the local build. Gzip uses level 9 per file. Workbox reports 22 entries because each of the two icons appears twice. Count each URL once. These overlapping measurements are not additive. The entry included `AdminCmsPage.tsx`, `AdminSchoolsOnboarding.tsx`, `cmsApi.ts` and `cmsI18n.ts`. For #270, rerun with the same inputs, compare byte counts and check both the module list and boundary tests. Moving CMS code into a lazy web chunk alone would still ship it in the PWA.

### Phase 5 post-cutover web measurement (`pnpm measure:portal`)

Re-run with `SITE_ORIGIN=https://planetlogi.yaskur.net VITE_API_BASE_URL=https://api.yaskur.net VITE_APP_NAME=PlanetLogi VITE_ADMIN_URL=https://admin.planetlogi.yaskur.net pnpm measure:portal`:

| Metric | Phase 0 raw (gzip) | Phase 5 raw (gzip) | Delta |
|---|---:|---:|---:|
| SPA entry (`assets/index-BoCNlX8a.js`) | 1,443,277 (381,720) | 1,378,370 (360,051) | **−64,907 B (−4.50%)** / gzip **−21,669 B (−5.68%)** |
| All emitted JS | 1,880,968 (502,870) | 1,816,061 (481,201) | **−64,907 B (−3.45%)** / gzip **−21,669 B (−4.31%)** |
| 20 unique precache URLs | 1,982,180 | 1,914,085 | **−68,095 B (−3.44%)** |
| Retired CMS modules (`cms`) | 4 modules in entry | **`[]` (0)** | Removed |

### Phase 6 `apps/admin` post-cutover measurement (`pnpm measure:admin`)

| Metric | Raw bytes | Gzip bytes |
|---|---:|---:|
| Admin entry & total JS (`assets/index-D8yx89w9.js`) | 554,344 | 164,575 |
| Admin CSS (`assets/index-pFqCytbk.css`) | 42,817 | 7,988 |
| `@planetlogi/api-client` rendered share | 33,750 / 1,182,088 (2.86%) | — |

Zero PWA artifacts (`sw.js`, `manifest.webmanifest`), zero `apps/web` or `@planetlogi/brain-games` modules, and only `["auth", "common", "teacher-admin"]` from `@planetlogi/i18n` were emitted. Splitting `@planetlogi/api-client` is intentionally skipped because its share is 2.86%.

### Phase 7 isolated web portal measurements (`pnpm verify:portals`)

| Portal | Out dir | Entry JS raw (gzip) | All JS raw (gzip) | CSS raw (gzip) | PWA / Prerender | Forbidden modules |
|---|---|---:|---:|---:|---|---|
| `public` | `dist-portals/public` | 744,218 (235,343) | 744,218 (235,343) | 106,088 (16,787) | No PWA · EN/ID prerender | `[]` |
| `student` | `dist-portals/student` | 1,307,468 (350,265) | 1,745,225 (471,479) | 106,088 (16,787) | `PlanetLogi Learn` (`planetlogi-student`), 20 URLs / 1,843,304 B · No prerender | `[]` |
| `parent` | `dist-portals/parent` | 919,521 (264,123) | 936,324 (270,349) | 106,088 (16,787) | `PlanetLogi Parent` (`planetlogi-parent`), 7 URLs / 1,034,860 B · No prerender | `[]` |
| `teacher` | `dist-portals/teacher` | 804,680 (238,926) | 804,680 (238,926) | 106,088 (16,787) | No PWA · No prerender | `[]` |
| Combined (`all`) | `dist` | 1,389,271 (362,576) | 1,826,962 (483,725) | — | Existing root PWA, 20 URLs / 1,925,273 B · EN/ID prerender | `cms: []` |

## Phase 6 Audit, Plan C Deferral & Release 2 Handoff

- **Independent web-less build**: `pnpm verify:admin:independent` (wired into `ci.yml`'s `admin-app` job) proves the 5 workspace packages consumed by `apps/admin` (`api-client`, `auth`, `config`, `i18n`, `ui`) declare explicit `exports` and that `apps/admin` installs offline with `--frozen-lockfile` without `apps/web` or `packages/brain-games`, passes `check:boundaries`, `i18n:check:packages`, typecheck, lint, unit tests, Vite build, `validate-admin-deploy.mjs --check-dist`, and `measure:admin`.
- **Clean-checkout workflow trace & boundary enforcement**: Traced school onboarding from `apps/admin/src/main.tsx` → `src/app/router.tsx` → `src/features/cms/AdminCmsPage.tsx` → `src/features/schools/AdminSchoolsOnboarding.tsx` to Go `resolveAdmin` / `registerAdminOnboardingRoutes` in `apps/api/internal/modules/school/onboarding.go`. Confirmed `packages/auth/src/createAuthStore.ts` selects both `web` and `admin` tracks while `apps/admin/src/features/schools/AdminSchoolsOnboarding.tsx` selects only `admin`. Confirmed forbidden cross-app (`@planetlogi/web`) and private-package (`@planetlogi/ui/src/components/GalaxyButton`) imports fail `check:boundaries` with exact file:line diagnostics.
- **Plan C deferral (separate admin repository)**: **Deferred.** Package publishing, registry/organization setup, Changesets, and separate-repo extraction remain deferred until a concrete trigger occurs (restricted source access for a separate team, a second product reusing `apps/admin`, recurring release blocking, or a compliance mandate). Content editors use app permissions on the portal, not repo separation.
- **Release 2 & deferred items**: Next phases are #272 (separate web entry points without moving users), #273 (parent pilot & registration cutover), #274 (student Learn & independent PWAs), and #275 (teacher portal & optional extractions). #103 (safe post-login return paths & configurable API rate limits) remains open and deferred; cross-portal handoffs stay locale-only (`/{locale}`).

See [web development checks](../apps/web/AGENTS.md) and [admin development checks](../apps/admin/AGENTS.md). For focused API tests run `go test ./internal/modules/{school,admincms,auth}` in `apps/api` with the test database configured for integration coverage.
