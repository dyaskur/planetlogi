# Admin development

Follow the [root instructions](../../AGENTS.md) and [architecture map](../../docs/architecture-map.md). Coordinate shared-package, contract, and rollout changes on GitHub issues and PRs.

- `apps/admin` is an isolated Vite + React SPA for authorized staff (`ADMIN` and `CONTENT_EDITOR` for CMS; `ADMIN` only for school onboarding). No service worker, PWA manifest, or marketing prerender belongs here.
- Keep session state, login, access denial, and cache clearing inside `src/auth/`. `authStore.ts` always uses same-origin `/api` in the browser (never inheriting shared `VITE_API_BASE_URL`). Every identity transition (`onAccountChanged`, `onSessionExpired`, `onLogout`) cancels and removes **all** cached admin queries and clears `MutationCache`; keep `networkMode: "always"`, `gcTime: 0` (immediate eviction once unobserved), and `retry: false` on mutations, explicitly reset sensitive school mutations on settle, guard mutation execution and callbacks with `isSessionCurrent(gen, startScope)`, and never return one-time `tempPassword` values into `MutationCache`. `AdminCmsPage` owns `StaffCredentialModal` so one-time credentials survive CMS tab switches while clearing on expiry/switch. `AdminLoginPage` gates submission on hydration, and `AdminRoleGate` unmounts private views immediately on expiry.
- In local dev (`APP_ENV != production`), `.env.example` leaves `COOKIE_DOMAIN=` and `VITE_API_BASE_URL=` empty for host-only first-party cookies, and `apps/api/internal/config` defaults `ALLOWED_ORIGINS` to both `http://localhost:5173` and `http://127.0.0.1:5174` (`ADMIN_ORIGIN`); production allows only `WEB_ORIGIN` unless `ALLOWED_ORIGINS` is explicitly set.
- Import workspace code only through explicit package exports. In `src/i18n/init.ts`, import only the namespaces admin uses (`common`, `auth`, `teacher-admin`, plus local `admin-app` and `admin-cms`) instead of the full `@planetlogi/i18n` barrel.
- Keep every user-facing string localized in both `en` and `id` with zero legacy exemptions in `check-jsx-literals.mjs`. Verify layouts at `375px`, `768px` (tablet), and `1440px+` with `>=44x44px` controls.
- During Phases 3–5 (#268–#270), `apps/web/src/routes/$locale/admin/` remains live in parallel until cutover. Keep behavior in sync across both copies for any urgent CMS or school fix until #270 deletes the web copy.

## Commands from the repository root

| Goal | Command |
|---|---|
| Start admin on `127.0.0.1:5174` (isolated from web on `localhost:5173`) | `pnpm dev:admin` |
| Start both web and admin against a running Go API on port `8080` | `pnpm dev:all` |
| Run focused school onboarding tests | `pnpm test:admin AdminSchoolsOnboarding` |
| Run full admin verification (boundaries, i18n, typecheck, lint, test, build) | `pnpm check:admin` |
| Measure admin bundle and `@planetlogi/api-client` share | `pnpm measure:admin` |
| Run admin Playwright tests (desktop/tablet/mobile) | `pnpm test:e2e:admin` |
