# PlanetLogi Web Portal Route, Link & Storage Inventory

**Phase 7 (#272) · Part of [Rollout #264](https://github.com/dyaskur/planetlogi/issues/264)**

This document inventories every route currently served by `apps/web`, its owning portal (`public`, `student`, `parent`, `teacher`, or retired `admin`), allowed path/query parameters, recovery/notification links, print views, ambiguous legacy URLs, and origin-scoped browser storage keys.

**Phases 9–10 (#274, #275):** students, parents and teachers have their own hosts. Students and parents also have their own apps. `planetlogi.yaskur.net` serves the `public` build. The combined build is only used for local development and tests. See [the old site](./learn-portal-runbook.md#the-old-site).

All four independent entry points live under `apps/web/src/portals/{public,student,parent,teacher}/` and build to isolated directories (`apps/web/dist-portals/{public,student,parent,teacher}/`).

---

## 1. Complete Route Inventory

| Route path (`/$locale/...`) | Owner portal | Also served in | Auth / Roles | Allowed params | Local expiry / session policy | Legacy combined fallback | Target host (Phases 8–10) |
|---|---|---|---|---|---|---|---|
| `/` | Root redirect | `public`→`/landing`, others→`/$locale` (portal home, then login when signed out) | Public | — | None | `detectInitialLocale()` → `/$locale/login` | Host-local |
| `/$locale` | `public` | All (redirect to portal home) | Public / Auth | `locale` (`en`/`id`) | None | `LandingPage` | Host-local |
| `/$locale/landing` | `public` | Combined `web` | Public | `locale` | Prerendered static HTML (EN/ID); no SW | `LandingPage` | `planetlogi.yaskur.net` |
| `/$locale/portals` | `public` | — | Public | `locale` | Chooser cards; locale-only handoffs | Not in combined `web` | `planetlogi.yaskur.net` |
| `/$locale/login` | Portal-local | `student`, `parent`, `teacher`, `public` (chooser) | Public | `locale`, optional `next` (sanitized via `apps/web/src/config/returnPath.ts` allowlist) | Synchronous password wipe + bfcache clear | `LoginPage` (`portalMode="all"`) | Each portal host |
| `/$locale/register` | `parent` | `public` (chooser) | Public | `locale` | Parent registration may issue session immediately | `RegisterPage` | `parent.planetlogi.yaskur.net` |
| `/$locale/forgot-password` | Shared auth | `student`, `parent`, `teacher`, `public` (chooser) | Public | `locale` | 6-digit OTP via `/api/v1/auth/password-reset/{request,confirm}` | `ForgotPasswordPage` | Each portal host |
| `/$locale/admin`, `/$locale/admin/$` | Retired → `apps/admin` | All (redirect card + public edge `_worker.js`) | Public redirect | `locale` only (query & fragment stripped) | `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `Location: .../{locale}#` | `AdminPortalRedirectPage` + `_worker.js` | `admin.planetlogi.yaskur.net` |
| `/$locale/pricing` | Shared | `public`, `student`, `parent` | Guest OK | `locale` | Public catalog; no session required | `PricingPage` | All listed portals |
| `/$locale/help` | Shared | `public`, `student`, `parent`, `teacher` | Guest OK (feedback requires auth) | `locale` | Local account session for feedback submission | `HelpPage` | All 4 portals |
| `/$locale/help/tickets` | Shared | `student`, `parent`, `teacher` (`public` chooser) | Authenticated | `locale` | Student keeps observed assignment exemption; parent/teacher clear all on expiry | `HelpTicketsPage` | Authenticated portals |
| `/$locale/whats-new` | Shared | `public`, `student`, `parent`, `teacher` | Guest OK | `locale` | Static changelog entries | `WhatsNewPage` | All 4 portals |
| `/$locale/privacy` | Shared | `public`, `parent` | Guest OK | `locale` | Static notice; its version is `PRIVACY_NOTICE_VERSION` | `PrivacyPage` | `planetlogi.yaskur.net`, `parent.planetlogi.yaskur.net` |
| `/$locale/leaderboard` | Student | `student` | `STUDENT` (`public` shows the portal chooser) | `locale` | Masked names only (no PII) | `LeaderboardPage` | `student` |
| `/$locale/profile-settings` | Shared | `student`, `parent`, `teacher` (`public` chooser) | Authenticated | `locale` | Parent edits require OTP when enabled; student read-only family controls | `ProfileSettingsPage` | Authenticated portals |
| `/$locale/profile-settings/subscription` | `parent` | `public` (chooser) | `PARENT` (API enforced) | `locale` | Parent/teacher `clearAllQueriesOnExpiry: true` | `SubscriptionPage` | `parent.planetlogi.yaskur.net` |
| `/$locale/assignments` | Shared (dual-role) | `student` (solver), `parent` (custom builder), `public` (chooser) | `STUDENT` / `PARENT` | `locale` | Student preserves observed `assignment-detail` on expiry; parent clears all on expiry and wraps in `ParentLockGate` | `AssignmentsPage` | `learn` & `parent` |
| `/$locale/parent/assignments/new` | `parent` | Combined `web` | `PARENT` | `locale`, optional `skill` (`parseParentAssignSkill`) & `childId` (`parseParentAssignChildId`) | Opens custom assignment builder with matching child & skill pre-selected; `ParentLockGate` + `ParentReauthTTL = 15m` | `AssignmentsPage` (`initialOpenBuilder`) | `parent.planetlogi.yaskur.net` |
| `/$locale/parent` | `parent` | — | `PARENT` | `locale` | Unmounts on expiry/lock (`ParentLockGate`, `ParentReauthTTL = 15m`); clears all queries on expiry; child switcher changes view only | `ParentPortalPage` | `parent.planetlogi.yaskur.net` |
| `/$locale/teacher` | `teacher` | — | `TEACHER`, `SCHOOL_ADMIN`, `ADMIN` | `locale` | Unmounts on expiry; clears all queries on expiry; `ADMIN` retains external link to Admin CMS | `TeacherPortalPage` | `teacher.planetlogi.yaskur.net` |
| `/$locale/dashboard` | `student` | — | `STUDENT` | `locale` | Student session policy; `TopNavShell` | `DashboardPreviewPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/daily-orbit` | `student` | — | `STUDENT` | `locale` | Server-authoritative 06:00–22:00 window | `DailyOrbitPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/streak` | `student` | — | `STUDENT` | `locale` | Student session policy | `StreakPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/training` | `student` | — | `STUDENT` | `curriculum`, `grade`, `skill`, `difficulty`, `mode` (`mastery-check`) | Student session policy | `TrainingPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/report` | `student` | — | `STUDENT` | `locale` | Student session policy | `ReportPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/exp-level` | `student` | — | `STUDENT` | `locale` | Student session policy | `ExpLevelPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/academy` | `student` | — | `STUDENT` | `curriculum`, `grade`, `lesson`, `skill`, `question`, `step` | Student session policy | `SpaceAcademyPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/astro-quiz` | `student` | — | `STUDENT` | `locale` | Student session policy | `AstroQuizPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/super-nova` | `student` | — | `STUDENT` | `locale` | Student session policy | `SuperNovaPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/stories` | `student` | — | `STUDENT` | `locale` | Student session policy | `PlanetStoriesPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/astro-buddy` | `student` | — | `STUDENT` | `locale` | Student session policy | `AstroBuddyPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/showcase` | `student` | — | `STUDENT` | `locale` | Student session policy | `GalaxyShowcasePage` | `learn.planetlogi.yaskur.net` |
| `/$locale/achievement` | `student` | — | `STUDENT` | `locale` | Student session policy | `AchievementBadgesPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/star-duels` | `student` | — | `STUDENT` | `tab` (`challenge` \| `incoming` \| `history` \| `rules`) | Draft answers cached locally per account+duel | `StarDuelsPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/star-crew` | `student` | — | `STUDENT` | `locale` | Student session policy | `StarCrewPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/events` | `student` | — | `STUDENT` | `locale` | Student session policy | `EventsPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/brain-galaxy` | `student` | — | `STUDENT` only | `locale` | Server-enforced 25-min daily cap; imports `@planetlogi/brain-games` | `BrainGalaxyPage` | `learn.planetlogi.yaskur.net` |
| `/$locale/$` | All | All | Fallback | `locale` | 404 card linking to portal home | `NotFoundRoute` | Host-local |

---

## 2. Print Views (Chromeless A4)

| Route path | Portals | Auth / Roles | Allowed params | Notes |
|---|---|---|---|---|
| `/$locale/astro-quiz/print/$paperCode` | `student` | Authenticated (answer key submission-gated) | `locale`, `paperCode` | Answer key fetched via separate request only when server reports `answerKeyAvailable`. |
| `/$locale/report/print` | `student`, `parent` (`public` chooser) | Authenticated (`PARENT` passes `childId`) | `curriculum`, `grade` (1–6), `childId`, `from` (`parent` \| `report`) | Parent portal wraps print view in `PortalRoleGate` (`hideOnExpiry: true`). |
| `/$locale/teacher/classes/$classId/report/print` | `teacher` | `TEACHER`, `SCHOOL_ADMIN`, `ADMIN` | `locale`, `classId` | Teacher portal wraps print view in `PortalRoleGate` (`hideOnExpiry: true`). |

---

## 3. Recovery, Notification & Go-Emitted External Links

| Source | Emitted URL | Current Status | Resolution Plan |
|---|---|---|---|
| `apps/api/internal/modules/profile/digest.go` (`BuildAssignDeepLinkForChild` / `BuildWeeklyDigestWithOrigins`) | `{PARENT_ORIGIN}/{locale}/parent/assignments/new[?skill=<code>&childId=<id>]` | **Resolved (Phase 8 / #273)** | Registered in both `parent` and combined `web` routers with validated `skill` and `childId` allowlists (`parseParentAssignSkill`, `parseParentAssignChildId`). Uses `PARENT_ORIGIN` when configured. |
| `apps/api/internal/modules/profile/digest.go` (`BuildWeeklyDigestWithOrigins`) | `{DIGEST_UNSUBSCRIBE_ORIGIN}/api/v1/parent/digest/unsubscribe?token=<token>` | Active direct Go API endpoint (`GET`/`POST`; `portal-edge-worker.mjs` also permits forwarding `HEAD` with stripped `Cookie`/`Authorization`) | Uses `DIGEST_UNSUBSCRIBE_ORIGIN` (point at Go API origin or a host with a verified `/api/*` proxy); `portal-edge-worker.mjs` and `csrfOriginMiddleware` exempt exact path (`Origin: null` from `no-referrer` confirmation form allowed only here; `Cookie`/`Authorization` stripped by worker; non-null foreign `Origin` still returns `403`). |
| Password recovery (`ForgotPasswordPage.tsx`) | `/{locale}/forgot-password` | Active 6-digit OTP flow (`/api/v1/auth/password-reset/{request,confirm}`) | No email link tokens; supported locally on `student`, `parent`, and `teacher` portals. |
| Legacy admin bookmarks | `/{locale}/admin`, `/{locale}/admin/$` | Active edge `_worker.js` + `AdminPortalRedirectPage.tsx` | Always strips query strings and emits `#` fragment to block RFC 9110 §10.2.2 inheritance. |
| Cross-portal navigation (`portalUrls.ts`) | `/{locale}[/login \| /register \| /forgot-password \| /pricing \| /help \| /whats-new]` | Strict allowlisted route names + HTTPS raw-origin validation | `buildCurrentStudentUrl` falls back from `VITE_STUDENT_URL` to `VITE_PUBLIC_URL` during the Phase 8 pilot (until Phase 9). Safe `?next=` return paths use one allowlist per portal in `returnPath.ts`. The combined site still uses the parent list (#103 partial). |

---

## 4. Ambiguous Legacy URLs (`PortalChooserPage`)

On `public` (`planetlogi.yaskur.net`), these URLs cannot infer a single role/portal when opened cold and render `PortalChooserPage` (`apps/web/src/portals/public/PortalChooserPage.tsx`) with `ambiguous={true}` and four locale-only portal cards (`student`, `parent`, `teacher`, `admin`):

- `/$locale/assignments`
- `/$locale/profile-settings`
- `/$locale/profile-settings/subscription`
- `/$locale/report/print`
- `/$locale/help/tickets`

`/$locale/portals`, `/$locale/login`, `/$locale/register`, and `/$locale/forgot-password` on `public` also render `PortalChooserPage` without the ambiguous-legacy banner.

---

## 5. Browser Origin-Scoped Storage & Cookie Inventory

Because `localStorage` is **origin-specific** (scheme + hostname + port) and host-only cookies are **hostname-scoped** (shared across ports on the same hostname, isolated across distinct hostnames like `learn.planetlogi.yaskur.net`, `parent.planetlogi.yaskur.net`, and `teacher.planetlogi.yaskur.net`), local dev uses distinct `*.localhost` hostnames (`public.localhost:5175`, `learn.localhost:5176`, `parent.localhost:5177`, `teacher.localhost:5178`) and production uses distinct subdomains. Server-backed progress persists in PostgreSQL.

| Key / Cookie | Mechanism | Owner file | Purpose | Migration impact |
|---|---|---|---|---|
| `pl_duel_<accountId>_<duelId>` | `localStorage` | `routes/$locale/star-duels/duelAnswers.ts` | Unsubmitted Star Duel draft answers (8-day TTL) | Not copied from the old site |
| `pl_training_curriculum:<userId>` | `localStorage` | `routes/$locale/training/practiceContext.ts` | Last selected Galaxy Training curriculum filter | Re-selected cleanly on Learn host |
| `pl_training_difficulty` | `localStorage` | `routes/$locale/training/practiceContext.ts` | Last selected Galaxy Training difficulty filter | Re-selected cleanly on Learn host |
| `planetlogi:academy-curriculum:<accountId>` | `localStorage` | `routes/$locale/academy/curriculumPreference.ts` | Optional Space Academy curriculum preference | Re-selected cleanly on Learn host |
| `planetlogi:onboarding:v1:<accountId>` | `localStorage` | `routes/$locale/dashboard/OnboardingTourModal.tsx` | Dashboard onboarding tour dismissed flag | May show tour once on Learn host |
| `planetlogi:profile-check:v1:<accountId>` | `localStorage` | `routes/$locale/dashboard/QuickProfileCheckModal.tsx` | Date until which the profile check stays closed | Help while offline; the account keeps `profileCheckLaterUntil` for every device |
| `planetlogi:parent-lock:v1` | `localStorage` + `BroadcastChannel` | `portals/parent/parentLock.ts` | Cross-tab shared-device lock/unlock signal (zero credentials or tokens) | Server-enforced via `POST /api/v1/auth/{lock,reauthenticate}` (`ParentReauthTTL = 15m`) |
| `planetlogi:parent-pending-lock:v1` | `localStorage` | `portals/parent/parentLock.ts` | Persists failed offline server lock request (`{userId, reason, ts}`, zero credentials) | Keeps portal locked across reloads and retries `POST /api/v1/auth/lock` when online |
| `planetlogi:portal-move-dismissed:v1` | `sessionStorage` | `components/portal-move/PortalMoveNotice.tsx` | Hides the "new home" notice for this visit | Old site only |
| `PLANETLOGI_LOCALE` | Cookie (`Path=/`, `SameSite=Lax`, 1 yr) | `packages/i18n/src/config.ts` | Host-local preferred locale (`en`/`id`) | URL prefix `/en` or `/id` always takes precedence |
| `pl_access` | `HttpOnly; Secure; SameSite=Lax` (host-only, `Path=/`) | Go API (`COOKIE_DOMAIN=` empty) | Access token cookie | Isolated per portal hostname via `/api/*` proxy |
| `pl_refresh` | `HttpOnly; Secure; SameSite=Lax` (host-only, `Path=/api/v1/auth`) | Go API (`COOKIE_DOMAIN=` empty) | Refresh token cookie | Isolated per portal hostname via `/api/*` proxy |
