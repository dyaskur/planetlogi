# PlanetLogi Admin Deployment & Isolation Runbook (Phase 4 / #269)

This runbook covers provisioning, verifying, and rolling back the standalone `apps/admin` deployment on Cloudflare Pages (`planetlogi-admin`) with a first-party `/api/*` proxy and RFC 6265 host-only session cookies.

> Phase 5 (#270) cutover is live (`3e3c657`, web deployment `18053876.planetlogi.pages.dev`). `apps/web/src/routes/$locale/admin/` is retired; `/en/admin` and `/id/admin` (+ subpaths) redirect via `dist/_worker.js` + `_routes.json` (verified 5/5 on `https://planetlogi.yaskur.net`).

---

## 1. Architecture Summary

```text
Web browser   → https://planetlogi.yaskur.net  → https://api.yaskur.net (existing web API route)
Admin browser → https://admin.planetlogi.yaskur.net/api/* (Pages Function) → https://api.yaskur.net (same Go API)
```

- **Pages Function proxy:** [apps/admin/functions/api/[[path]].ts](../apps/admin/functions/api/[[path]].ts) delegates to [proxy.ts](../apps/admin/functions/_lib/proxy.ts).
- **Routing:** [apps/admin/public/_routes.json](../apps/admin/public/_routes.json) routes `/api/*` exclusively to the Pages Function so SPA fallback never intercepts API requests.
- **Headers:** [apps/admin/public/_headers](../apps/admin/public/_headers) applies strict security headers plus `X-Robots-Tag: noindex, nofollow`. Proxy responses force `Cache-Control: no-store, private`, `Pragma: no-cache`, `Vary: Origin, Cookie`, and `X-Robots-Tag: noindex, nofollow`.
- **Cookies:** Go leaves `COOKIE_DOMAIN` empty so `pl_access` (`Path=/`) and `pl_refresh` (`Path=/api/v1/auth`) are **host-only**, `HttpOnly`, `Secure`, `SameSite=Lax`. The proxy appends every `Set-Cookie` header separately via `Headers.getSetCookie()`.
- **Origin protection:** The proxy blocks cross-origin `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `OPTIONS` (`403`, zero `Access-Control-*` headers) and checks `Sec-Fetch-Site` on mutations without `Origin`. The Go API also enforces `ALLOWED_ORIGINS` using the forwarded browser `Origin`.

---

## 2. External Provisioning Prerequisites (Operator Steps)

### 2.1 Cloudflare Pages project & DNS/TLS
1. Create a separate Cloudflare Pages project named `planetlogi-admin` (do **not** reuse `planetlogi`).
2. Attach custom domain `admin.planetlogi.yaskur.net` and confirm DNS + TLS certificate status is **Active** (`HTTPS` enforced, minimum TLS 1.2).
3. Optional defense-in-depth: attach a Cloudflare Access policy for staff emails (Go still enforces RBAC on every request).
4. Record the known-good deployment ID after the first verified production deploy.

### 2.2 Cloudflare Pages runtime environment variables (per environment!)
Configure strictly separate values inside **Cloudflare Pages → `planetlogi-admin` → Settings → Environment variables** and set the Pages compatibility date to **`2024-01-01` or newer** (minimum `2023-03-01` for `Headers.prototype.getSetCookie()`, with `getAll("Set-Cookie")` fallback built into `proxy.ts`):

| Variable | Production | Preview |
|---|---|---|
| `ADMIN_API_UPSTREAM_ORIGIN` | `https://api.yaskur.net` *(required)* | `https://api.yaskur.net` *(required for preview config validation)* |
| `ADMIN_PREVIEW_API_UPSTREAM_ORIGIN` | *(unset)* | `https://api.yaskur.net` or `https://<staging-api-host>` (**required; may equal prod when no staging API exists**) |
| `ADMIN_EXPECTED_ORIGIN` | `https://admin.planetlogi.yaskur.net` | `https://admin.planetlogi.yaskur.net` |
| `ADMIN_DEPLOY_ENV` | `production` | `preview` |

The Pages Function **fails closed (`503`)** on previews if `ADMIN_API_UPSTREAM_ORIGIN` or `ADMIN_PREVIEW_API_UPSTREAM_ORIGIN` is missing or malformed. An origin equal to production is permitted for frontend-only previews: unauthenticated reads/login reach `https://api.yaskur.net`, while cookie-authenticated mutations and `POST /api/v1/auth/refresh` are rejected with `403` by the Go API's `csrfOriginMiddleware` unless the API allows the preview origin suffix (staging-only per section 2.4–2.5).

### 2.3 GitHub Actions repository variables & secrets
Existing secrets reused by [.github/workflows/deploy-admin.yml](../.github/workflows/deploy-admin.yml):
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

New repository variables (no legacy static fallback defaults):
- `CF_ADMIN_PAGES_PROJECT` (optional; defaults to `planetlogi-admin`)
- `ADMIN_SITE_ORIGIN` = `https://admin.planetlogi.yaskur.net`
- `ADMIN_API_UPSTREAM_ORIGIN` = `https://api.yaskur.net`
- `ADMIN_PREVIEW_API_UPSTREAM_ORIGIN` = `https://api.yaskur.net` or `https://<staging-api-host>` (required for PR previews; may equal `ADMIN_API_UPSTREAM_ORIGIN`)

Until these secrets/variables are set, `deploy-admin.yml` logs a notice and skips deployment cleanly.

### 2.4 Go API production environment (`.env.prod` on VPS)
```env
APP_ENV=production
WEB_ORIGIN=https://planetlogi.yaskur.net
ALLOWED_ORIGINS=https://planetlogi.yaskur.net,https://admin.planetlogi.yaskur.net
COOKIE_DOMAIN=
COOKIE_SECURE=true
COOKIE_SAME_SITE=lax
```
Do **not** set `PREVIEW_ALLOWED_ORIGIN_SUFFIX` to bare `pages.dev` or on production `.env.prod`. Keep preview origins off production sessions and databases.

Coordinate with [#105](https://github.com/dyaskur/planetlogi/issues/105) before changing VPS deploy scripts, PostgreSQL major versions, or observability exporters.

### 2.5 Staging Go API environment for PR previews (separate from prod)
On the **staging** Go API only (never production), allow PR preview origins for the admin Pages project so cookie-authenticated preview mutations pass CSRF checks:
```env
APP_ENV=staging
ALLOWED_ORIGINS=https://<staging-admin-origin>
PREVIEW_ALLOWED_ORIGIN_SUFFIX=planetlogi-admin.pages.dev
COOKIE_DOMAIN=
COOKIE_SECURE=true
COOKIE_SAME_SITE=lax
```
Note: `ValidatePreviewOriginSuffix` rejects bare shared suffixes like `pages.dev` and requires a project-specific DNS suffix (for Cloudflare Pages admin previews, `planetlogi-admin.pages.dev` matches `^https://pr-[0-9]+\.planetlogi-admin\.pages\.dev$`).

---

## 3. Staging & Production Verification Checklist

Use approved **synthetic** test accounts only (`STUDENT`, `SCHOOL_ADMIN`, `CONTENT_EDITOR`, `ADMIN`). **Never record passwords, JWTs, or cookie values** in PRs, logs, or screenshots.

### 3.1 Automated pre-flight (local & CI)
```sh
pnpm check:admin
node --test scripts/ci/validate-admin-deploy.test.mjs scripts/ci/detect-changed-tracks.test.mjs
node scripts/ci/validate-admin-deploy.mjs --check-dist
pnpm test:e2e:admin
cd apps/api && go test -v -race -run "TestLoadAllowedOrigins|TestEnvExampleCompatibleWithAdminDev|TestAdminDevOriginCookieLifecycle|TestAdminProxyTwoHostIsolation" ./internal/config/... ./internal/server/...
```

### 3.2 Live two-host smoke test (one browser context, two tabs)
1. **Verify response headers** (using browser DevTools Network tab, inspecting header names/attributes only — redact cookie values):
   - `GET https://admin.planetlogi.yaskur.net/en/login` returns `200`, `X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
   - `GET https://admin.planetlogi.yaskur.net/sw.js` and `/manifest.webmanifest` are **not** PWA assets.
   - `POST /api/v1/auth/login` returns **two separate** `Set-Cookie` headers: `pl_access` (`Path=/; HttpOnly; Secure; SameSite=Lax`, no `Domain`) and `pl_refresh` (`Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax`, no `Domain`).
   - API responses include `Cache-Control: no-store, private`, `Pragma: no-cache`, `Vary: Origin, Cookie`, and **no** `Access-Control-Allow-Origin`.
2. **Verify isolation:**
   - Sign in as `STUDENT` on `https://planetlogi.yaskur.net`. Open `https://admin.planetlogi.yaskur.net/en` in the same browser context → redirects to `/en/login`.
   - Sign in as `STUDENT` and `SCHOOL_ADMIN` on admin → localized Access Denied; direct `GET /api/v1/admin/cms/overview` and `/api/v1/admin/schools` return `403`.
   - Sign in as `CONTENT_EDITOR` on admin → CMS loads without Schools Onboarding; direct `GET/POST /api/v1/admin/schools` returns `403`.
   - Sign in as `ADMIN` on admin → allowed write succeeds (`201`), cross-origin request with `Origin: https://planetlogi.yaskur.net` to admin `/api/*` returns `403`.
3. **Verify independent refresh and logout:**
   - Refresh both tabs → both identities remain valid.
   - Sign out of admin → web student remains signed in after reload.
   - Sign in on admin again, sign out of web → admin remains signed in after reload.
4. **Verify EN/ID responsiveness:** Check `en` and `id` at `375px`, `768px–1024px`, and `1440px+` on Login, Access Denied, CMS, and Schools Onboarding.

---

## 4. Rollback Rehearsal & Emergency Containment

1. **Rollback admin frontend only:** In Cloudflare Pages → `planetlogi-admin` → **Deployments**, promote the previous known-good deployment ID via **Rollback to this deployment**. Confirm `https://planetlogi.yaskur.net` remains unaffected.
2. **Emergency restriction (session isolation or RBAC issue):** Immediately enable a Cloudflare Access block rule (or WAF rule returning `503`) on `admin.planetlogi.yaskur.net`, remove `https://admin.planetlogi.yaskur.net` from VPS `ALLOWED_ORIGINS`, restart the Go API, and verify `apps/web` stays operational.
3. **Rehearsal record (Phase 5 / #270):**
   - Previous known-good `planetlogi-admin` deployment ID: `33289a35-9e55-4d6e-bd18-fb5cbf4760a2` (`3bd0e0a`)
   - Verified post-cutover `planetlogi` web deployment (retains `/en/admin` and `/id/admin` redirects to `apps/admin`): `18053876.planetlogi.pages.dev` (`3e3c657`, live edge redirects verified 5/5)
   - Pre-cutover `planetlogi` web rollback target: `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc` (`dc4003c`) — **warning:** restoring this pre-cutover build re-enables the legacy web admin UI instead of the `/en/admin` and `/id/admin` redirects to `apps/admin`.
   - Operator: `dyaskur` (automated via Cloudflare Pages API), `2026-12-29T22:32:57Z–22:33:07Z` (`2026-12-30 05:32:57–05:33:07 WIB`)
   - Result: Rolled `planetlogi` `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc` → `e4620318-6588-4859-9b0f-54dab98fae60` (`12a7cd0`) → restored `f9d95f69-3f1a-42df-a0e4-8a9168c23ccc`, confirming `canonical_deployment.id` transitions and HTTP `200` on `planetlogi.yaskur.net/`, `/en/landing`, and unaffected `admin.planetlogi.yaskur.net/` (zero secrets or cookie values recorded).
