# Web development

Follow the [root instructions](../../AGENTS.md) and [architecture map](../../docs/architecture-map.md). Use GitHub issues and PRs for coordination.

- Keep feature components and tests beside the owning route in `src/routes/$locale/`. Register combined routes in `src/router.tsx` and portal-specific compositions in `src/portals/{public,student,parent,teacher}/`. Shared portal shell/gate helpers live in `src/portals/shared/` and must never import a specific portal. Coordinate edits to the shell, router, authentication and shared packages before parallel work.
- Import workspace code through declared package exports. Keep web redirects and query clearing here (via `configureWebSessionPolicy` per portal). Enforce permissions in Go. Preserve unsaved student answers during expiry and clear private data on an account change (parent/teacher/public clear all cached queries on expiry).
- Add new copy to both language namespaces and check layouts at 375 px, 768–1024 px and 1440 px or wider. Check existing PWA launches and old links when changing entry routes.
- See [docs/portal-route-inventory.md](../../docs/portal-route-inventory.md) for the complete route, parameter, recovery-link, print-view, and browser-storage inventory.

## Commands from the repository root

| Goal | Command |
|---|---|
| Start web with a running API on port 8080 | `pnpm --filter @planetlogi/web dev` |
| Start one isolated portal dev server (`5175`–`5178`) | `pnpm dev:public` / `pnpm dev:student` / `pnpm dev:parent` / `pnpm dev:teacher` |
| Start combined web, all portals, and admin together | `pnpm dev:portals` |
| Build and verify all 4 isolated portals (`dist-portals/*`) | `pnpm build:portals && pnpm verify:portals` |
| Check a single portal end-to-end | `pnpm check:public` / `pnpm check:student` / `pnpm check:parent` / `pnpm check:teacher` |
| Run multi-portal + legacy web E2E suite | `pnpm test:e2e:family` |
| Focus on school onboarding (moved to `apps/admin`, see [apps/admin/AGENTS.md](../admin/AGENTS.md)) | `pnpm test:admin AdminSchoolsOnboarding` |
| Check JS/TS imports and test fixtures | `pnpm check:boundaries` |
| Check translations | `pnpm i18n:check` |
| Build and verify the web PWA | `pnpm --filter @planetlogi/web build && pnpm pwa:verify` (set `VITE_ADMIN_URL` to emit and test `dist/_worker.js` + `dist/_routes.json`; `dist/_redirects` is removed) |
| Enforce zero retired CMS modules | `pnpm measure:portal` (fails non-zero if any retired CMS module leaks into the Vite graph) |
| Exercise admin workflows | `pnpm test:e2e:admin` (set `E2E_LIVE_API=1` with a seeded test API to auto-start both web & admin servers for live `admin-cms-durable.spec.ts` cases; add `E2E_TTS_CONFIGURED=1` when neural TTS is configured) |

The import checker reads literal imports, re-exports, dynamic imports, type imports, CommonJS calls, Vite import.meta.glob patterns and CSS @import statements. Keep aliases in TypeScript paths so CI can resolve them. Computed import paths require review. Before review run the full root checks, including consumers of any shared code you changed.
