import {
  accountScope,
  canAccessAdminCms,
  canManageSchools,
  createAuthStore,
  isUnauthenticatedError,
  type AuthState,
} from "@planetlogi/auth";
import type { Principal } from "@planetlogi/api-client";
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
  onLogout: () => {
    rememberAccount("");
    clearAdminQueries();
  },
});

export const {
  apiClient,
  useAuthStore,
  useAccountScope,
  currentSessionGeneration,
  resolveApiUrl,
} = auth;

/**
 * Who last signed in or out in this browser: the account ID, empty after signing out, then the
 * time, so that every change reaches the other tabs. Only signing in or out may change it. The
 * answer to a session check can be older than the last sign-out.
 */
const ACCOUNT_KEY = "planetlogi-admin:account";

function rememberAccount(id: string) {
  try {
    window.localStorage.setItem(ACCOUNT_KEY, `${id} ${Date.now()}`);
  } catch {
    // Other tabs then find out from their next request.
  }
}

function accountIn(record: string | null): string | null {
  return record?.split(" ")[0] ?? null;
}

function lastAccount(): string | null {
  try {
    return accountIn(window.localStorage.getItem(ACCOUNT_KEY));
  } catch {
    return null;
  }
}

/** Use this, not setUser(), when someone signs in with their password. */
export function signIn(user: Principal) {
  rememberAccount(user.id);
  useAuthStore.getState().setUser(user);
}

// Someone who signed in before this record existed.
useAuthStore.subscribe(({ user }) => {
  if (user && lastAccount() === null) rememberAccount(user.id);
});

function hidePage(hidden: boolean) {
  document.documentElement.style.visibility = hidden ? "hidden" : "";
}

if (typeof document !== "undefined") {
  // Safari sends storage events only to pages that have already used storage.
  lastAccount();

  // Counts restored pages and sign-outs, so that an older check cannot show the page again.
  let checks = 0;

  // Someone signed out, or signed in with another account, in another tab. The event's own value
  // counts: the record may have changed again since.
  window.addEventListener("storage", (event) => {
    if (event.key !== ACCOUNT_KEY) return;
    const { user, hydrated } = useAuthStore.getState();
    if (hydrated && (!user || user.id === accountIn(event.newValue))) return;
    checks += 1;
    hidePage(true);
    window.location.reload();
  });

  // The Back button can restore a page exactly as it was, with the previous person's data on it.
  // Show it, with any unsaved text, only once the server confirms that the same person is signed in.
  window.addEventListener("pageshow", async (event) => {
    if (!event.persisted) return;
    const check = ++checks;
    hidePage(true);
    const { user, hydrate } = useAuthStore.getState();
    await hydrate();
    if (check !== checks) return; // Restored again, or already leaving.
    const now = useAuthStore.getState();
    if (now.hydrateVerified && !now.sessionExpired && now.user?.id === user?.id) hidePage(false);
    else window.location.reload();
  });
}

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
