# PlanetLogi Parent Portal Pilot & Registration Cutover Runbook (Phase 8 / #273)

This runbook documents the provisioning prerequisites, shared-device lock/reauthentication policy, #103/#104 coordination, rollback procedure, and local rollback rehearsal evidence for piloting `parent.planetlogi.yaskur.net` and switching public registration links.

---

## 1. Architecture & Pilot Topology

- **Parent Portal (`planetlogi-parent`)**: `https://parent.planetlogi.yaskur.net` → first-party `/api/*` Cloudflare Pages Edge Worker (`dist-portals/parent/_worker.js`) → `https://api.yaskur.net` (shared Go API).
- **Student Portal (Phase 8 pilot)**: remains on `https://planetlogi.yaskur.net` until Phase 9 (`learn.planetlogi.yaskur.net`). Cross-host links use `buildCurrentStudentUrl(locale, "login")`, which falls back to `VITE_PUBLIC_URL` (`https://planetlogi.yaskur.net`) until `VITE_STUDENT_URL` is configured in Phase 9.
- **Admin Portal (`planetlogi-admin`)**: unchanged on `https://admin.planetlogi.yaskur.net`.
- **Cookies**: host-only (`COOKIE_DOMAIN=` empty), `HttpOnly; Secure; SameSite=Lax`.
- **Edge proxy hardening (`portal-edge-worker.mjs`)**:
  - Blocks cross-origin `Origin` (`403`) on all `/api/*` requests.
  - Blocks `Sec-Fetch-Site` other than `same-origin` (`403`) on **all** credentialed requests — including `GET`/`HEAD` reads — preventing sibling-subdomain (`same-site`) and cross-site reads.
  - Strips all `Access-Control-*` response headers from upstream Go so `ALLOWED_ORIGINS` cannot grant sibling CORS access through a portal proxy.
  - Exempts exact `/api/v1/parent/digest/unsubscribe` (`GET`, `HEAD`, `POST`) for unauthenticated email/RFC 8058 1-click unsubscribe while stripping `Cookie` and `Authorization` headers (`Origin: null` from the `no-referrer` confirmation page is allowed exclusively on that path; non-null foreign `Origin` is still rejected with `403`). Go's `csrfOriginMiddleware` likewise allows `Origin: null` exclusively on exact `/api/v1/parent/digest/unsubscribe` and continues rejecting foreign non-null `Origin` values with `403`.

---

## 2. Shared-Device Lock, Timeout & Reauthentication Policy

| Control | Policy |
|---|---|
| **Manual lock** | **"Lock Portal"** button in desktop header and mobile menu clears React Query caches & password DOM inputs immediately, broadcasts lock via `BroadcastChannel` + `localStorage` (`planetlogi:parent-lock:v1`, zero credentials/tokens), and calls `POST /api/v1/auth/lock` (fail-closed locally even if offline). |
| **Inactivity timeout** | **15 minutes** (`PARENT_INACTIVITY_TIMEOUT_MS`) of no `pointerdown`, `keydown`, `touchstart`, or `scroll` triggers the same lock flow. |
| **Server reauthentication TTL** | `ParentReauthTTL = 15 * time.Minute`. Parent login and registration stamp `auth:reauth:<uid>:<sid>`; `POST /api/v1/auth/refresh` **never** unlocks a locked session or extends `auth:reauth:`. |
| **Server enforcement** | Locked parents receive HTTP `403` on profile/overview/children/digest/reports/assignments/billing endpoints. Sensitive mutations (`CreateChild`, `ResetChildPassword`, `UpdateSettings`, `UpdateChildSchoolGrade`, `UpdateDigestPreferences`, billing/privacy mutations) also enforce `RequireParentReauth` (`403`). Existing **OTP checks** (`otpEnabled`) remain enforced after reauthentication. |
| **Cross-tab & bfcache** | Sibling open parent tabs lock immediately on broadcast; `pagehide`/`pageshow` (`event.persisted`) wipes password fields, clears caches, and forces `hydrate()`. Opening the student portal never unlocks a parent tab. |
| **Password unlock** | `POST /api/v1/auth/reauthenticate` checks the parent's bcrypt password hash server-side (rate-limited at 10 attempts / 15 min -> `429`) and returns a fresh `reauthExpiresAt`. |

---

## 3. Issue Coordination (#103 & #104)

- **#103 (Safe post-login return paths & Redis rate limits)**:
  - Safe internal return-path validation is implemented in `apps/web/src/config/returnPath.ts` (`sanitizeReturnPath`, `PARENT_RETURN_ROUTES`, `parseParentAssignSkill`) and wired into `PortalRoleGate`, `LoginPage`, `parent/router.tsx`, and combined `router.tsx` (preserving only explicit per-route params like `skill` on `/parent/assignments/new` and blocking external/traversal/loop paths).
  - Global configurable per-IP/per-route Redis HTTP rate limits remain tracked in #103.
- **#104 (Email/SMTP, Web Push, Error tracking)**:
  - Real SMTP/Resend email delivery for OTP, password reset, and weekly digest remains deferred in #104.
  - Server-verified parent lock & unlock uses the parent's account password (`POST /api/v1/auth/reauthenticate`) and works immediately with zero email dependency.

---

> **Status:** live since 2026-12-30. Every step below is done except the preview API, which needs a separate staging host.

## 4. Provisioning Prerequisites (Operator Steps)

### Cloudflare Pages (`planetlogi-parent`)
1. Create Pages project `planetlogi-parent` and attach custom domain `parent.planetlogi.yaskur.net` (Active TLS).
2. Configure environment variables:
   - Production: `PARENT_API_UPSTREAM_ORIGIN=https://api.yaskur.net`, `PARENT_EXPECTED_ORIGIN=https://parent.planetlogi.yaskur.net`, `PARENT_DEPLOY_ENV=production`
   - Preview: `PARENT_API_UPSTREAM_ORIGIN=https://api.yaskur.net`, `PARENT_PREVIEW_API_UPSTREAM_ORIGIN=https://<staging-api-host>` (must differ from prod), `PARENT_DEPLOY_ENV=preview`

### GitHub Actions Repository Variables
- `CF_PARENT_PAGES_PROJECT=planetlogi-parent`
- `PARENT_SITE_ORIGIN=https://parent.planetlogi.yaskur.net`
- `PARENT_API_UPSTREAM_ORIGIN=https://api.yaskur.net`
- `PARENT_PREVIEW_API_UPSTREAM_ORIGIN=https://<staging-api-host>`
- `VITE_PARENT_URL=https://parent.planetlogi.yaskur.net` (set only after `parent.planetlogi.yaskur.net` passes smoke tests. Then run `deploy-web.yml`, and `deploy-portals.yml` for `student` and `teacher`, plus `public` once it is deployed. Every one of these builds contains the link, and none changes until it is redeployed.)
- `VITE_PUBLIC_URL=https://planetlogi.yaskur.net` (passed into `deploy-portal-parent` automatically via fallback to `vars.SITE_ORIGIN`)

### Go API & Worker (`.env.prod` on VPS)
```env
APP_ENV=production
WEB_ORIGIN=https://planetlogi.yaskur.net
PARENT_ORIGIN=https://parent.planetlogi.yaskur.net
DIGEST_UNSUBSCRIBE_ORIGIN=https://api.yaskur.net
ALLOWED_ORIGINS=https://planetlogi.yaskur.net,https://admin.planetlogi.yaskur.net,https://parent.planetlogi.yaskur.net
COOKIE_DOMAIN=
COOKIE_SECURE=true
COOKIE_SAME_SITE=lax
```

> **Routing prerequisite for `DIGEST_UNSUBSCRIBE_ORIGIN`:** The combined web bundle (`apps/web/dist`) emits only `/admin` edge redirects and contains **no** `/api/*` proxy worker. Point `DIGEST_UNSUBSCRIBE_ORIGIN` directly at the Go API origin (`https://api.yaskur.net`), or at `https://parent.planetlogi.yaskur.net` (whose `_worker.js` proxies `/api/v1/parent/digest/unsubscribe` with stripped `Cookie`/`Authorization`). Use `https://planetlogi.yaskur.net` only if an external reverse proxy routes `/api/*` to the Go API and has been verified live for `GET` and `POST`.

---

## 5. Rollback Procedure & Local Rehearsal Evidence

### Reverting a Parent Pilot or Registration Cutover
1. **Pause registration cutover (optional, zero downtime)**: unset `VITE_PARENT_URL`, re-run `deploy-web.yml`, and re-run `deploy-portals.yml` for `student` and `teacher`, plus `public` once it is deployed, which also contain the link, so `https://planetlogi.yaskur.net` serves local `/en/register` and `/id/register` links again.
2. **Rollback `planetlogi-parent` independently**: redeploy the archived `portal-parent-bundle-<previous-sha>` artifact (or promote the prior deployment ID in Cloudflare Pages) and verify every file hash against `parent-rollback.json`. Combined `planetlogi` and `planetlogi-admin` remain untouched.
3. **Emergency isolation failure**: restrict the `planetlogi-parent` Pages project immediately while keeping `ALLOWED_ORIGINS` and host-only cookies intact.

### Local Rollback Rehearsal
- Executed `2026-12-30T07:35:34.454Z` (`2026-12-30 14:35:34 WIB`) against `apps/web/dist-portals/parent` using `node scripts/ci/verify-web-portals.mjs --portal parent --write-manifest /tmp/parent-rollback-rehearsal/parent-rollback.json`:
  - **131 files** verified by both byte size and SHA-256 (`initial` mismatch count `0`).
  - Appending `/*mutated*/` to `_headers` in the staged copy produced a single expected mismatch on `_headers`.
  - Restoring from the saved `v1` snapshot returned all **131/131** files to exact byte + SHA-256 parity and passed `node scripts/ci/verify-web-portals.mjs --portal parent`.
  - Key restored hashes: `assets/index-BPjQOGkq.js` (`948,641 B`, `sha256:535b94ca11aa113c8d90a61bcf886561bb9534a4c7812ce53c22852535f6e6e7`), `assets/index-BkmYthVC.css` (`106,135 B`, `sha256:b79631fc550c0cd12fb259aef02d43976b98bf170ae30e612f7138d7583adfa3`).
  - Combined web `apps/web/dist/index.html` remained untouched (`sha256:44620f8d9cc6ee9fe39eaea3fa0001f24afc18ba10e1d3a2c6cbd265ca6a32c5`). Temporary rehearsal artifacts were deleted after verification.
