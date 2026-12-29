# Web development

Follow the [root instructions](../../AGENTS.md) and [architecture map](../../docs/architecture-map.md). Use GitHub issues and PRs for coordination.

- Keep feature components and tests beside the owning route in `src/routes/$locale/`. Register routes in `src/router.tsx`. Coordinate edits to the shell, router, authentication and shared packages before parallel work.
- Import workspace code through declared package exports. Keep web redirects and query clearing here. Enforce permissions in Go. Preserve unsaved student answers during expiry and clear private data on an account change.
- Add new copy to both language namespaces and check layouts at 375 px, 768–1024 px and 1440 px or wider. Check existing PWA launches and old links when changing entry routes.

## Commands from the repository root

| Goal | Command |
|---|---|
| Start web with a running API on port 8080 | `pnpm --filter @planetlogi/web dev` |
| Focus on school onboarding | `pnpm --filter @planetlogi/web test AdminSchoolsOnboarding` |
| Check JS/TS imports and test fixtures | `pnpm check:boundaries` |
| Check translations | `pnpm i18n:check` |
| Build and verify the web PWA | `pnpm --filter @planetlogi/web build && pnpm pwa:verify` |
| Exercise admin workflows | `pnpm test:e2e admin-cms-durable.spec.ts` with `E2E_LIVE_API=1` and a seeded test API for live cases |

The import checker reads literal imports, re-exports, dynamic imports, type imports, CommonJS calls, Vite import.meta.glob patterns and CSS @import statements. Keep aliases in TypeScript paths so CI can resolve them. Computed import paths require review. Before review run the full root checks, including consumers of any shared code you changed.
