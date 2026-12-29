import {
  accountScope,
  canAccessAdminCms,
  canManageSchools,
  createAuthStore,
  isUnauthenticatedError,
  type AuthState,
} from "@planetlogi/auth";
import { queryClient } from "./queryClient";

// Always use same-origin relative `/api` in the browser so Vite's dev proxy and the
// production Pages Function proxy keep admin HttpOnly cookies host-only and isolated.
// Never inherit shared `VITE_API_BASE_URL` (used by apps/web), so exporting the repo
// `.env` cannot bypass the admin proxy or share cookies across hosts.
const API_BASE = typeof window !== "undefined" ? "" : "http://localhost:8080";

// Unlike apps/web (which preserves actively observed assignment drafts on expiry),
// apps/admin holds sensitive CMS, support, and school credential data, so every
// identity transition cancels in-flight requests and removes all cached queries and mutations.
export function clearAdminQueries(): void {
  void queryClient.cancelQueries();
  queryClient.removeQueries();
  queryClient.getMutationCache().clear();
}

const auth = createAuthStore({
  apiBaseUrl: API_BASE,
  onAccountChanged: clearAdminQueries,
  onSessionExpired: clearAdminQueries,
  onLogout: clearAdminQueries,
});

export const {
  apiClient,
  useAuthStore,
  useAccountScope,
  currentSessionGeneration,
  resolveApiUrl,
} = auth;

export function isSessionCurrent(expectedGen: number, expectedScope: string): boolean {
  const state = useAuthStore.getState();
  return (
    expectedGen === currentSessionGeneration() &&
    !state.sessionExpired &&
    state.user !== null &&
    accountScope(state.user) === expectedScope
  );
}

export function isSchoolAdminSessionCurrent(expectedGen: number, expectedScope: string): boolean {
  return (
    isSessionCurrent(expectedGen, expectedScope) &&
    canManageSchools(useAuthStore.getState().user)
  );
}

export {
  accountScope,
  canAccessAdminCms,
  canManageSchools,
  isUnauthenticatedError,
  type AuthState,
};
