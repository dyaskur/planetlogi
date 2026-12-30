# Shared auth package

Follow the [root instructions](../../AGENTS.md) and [architecture map](../../docs/architecture-map.md). Use GitHub issues and PRs for coordination.

## Ownership and boundaries

- Owns the per-instance session store factory (`createAuthStore`) and pure role/error helpers (`roles.ts`), exported solely through `src/index.ts`.
- Keep this package free of `import.meta.env`, `window`/DOM assumptions, TanStack Query cache policy, UI components, and routing. Apps inject `apiBaseUrl` and lifecycle callbacks (`onAccountChanged`, `onSessionExpired`, `onLogout`).
- Coordinate changes here with all frontend consumers (`apps/web`, `apps/admin`) and `packages/api-client`. Changes to auth logic must exercise every consumer's test suite.

## Session invariants

- All mutable counters (`sessionGeneration`, `loginGeneration`, `authEpoch`, `logoutInFlight`) and refresh locks stay strictly per store instance; never hoist them to module scope. Between tabs, the API client uses one Web Lock per API base URL and must keep working without it.
- `logout()` fails closed on API error: keep the local user intact, surface `logoutError: true`, block background refresh until retry succeeds or a new `setUser()` runs (`clearLogoutError()` only dismisses the UI error flag), and only fire `onLogout` after confirmed revocation.
- Set `sessionExpired: true` before invoking `onSessionExpired` so callbacks observe the expired state and nested calls stay idempotent. Keep the user snapshot mounted on confirmed expiry so apps can preserve unsaved work.
- Advance `authEpoch` whenever `syncRefreshedUser` observes a different account ID so `apiClient` skips replaying the previous account's request against the new cookie.
- Emit `onAccountChanged`, `onSessionExpired`, and `onLogout` separately so each portal chooses its own cache clearing and navigation policy.
- Post-login return paths (coordinate with [#103](https://github.com/dyaskur/planetlogi/issues/103)) stay app-local in each portal's router and login flow, validating portal, role, locale, allowed routes, and loop prevention.

## Commands from the repository root

| Goal | Command |
|---|---|
| Run auth package unit tests | `pnpm --filter @planetlogi/auth test` |
| Run API client refresh tests | `pnpm --filter @planetlogi/api-client test` |
| Run web auth regression suite | `pnpm --filter @planetlogi/web test authStore` |
| Run admin auth regression suite | `pnpm test:admin authStore` |
| Verify shared packages and both consumers | `pnpm check:shared` |
| Check workspace import boundaries | `pnpm check:boundaries` |
