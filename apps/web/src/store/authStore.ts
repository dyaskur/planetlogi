import { create } from "zustand";
import { ApiError, createApiClient, type Principal } from "@planetlogi/api-client";
import { queryClient } from "./queryClient";

// Default to same-origin relative URLs in the browser so Vite's /api proxy and
// reverse-proxied deployments keep HttpOnly SameSite=Lax cookies first-party
// across localhost, 127.0.0.1, and LAN tablet/mobile devices.
const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (typeof window !== "undefined" ? "" : "http://localhost:8080");

export function resolveApiUrl(path: string): string {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  const base = API_BASE.replace(/\/+$/, "");
  if (!base) return path;
  return path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;
}

export const apiClient = createApiClient(API_BASE, {
  captureSessionToken: () => authEpoch,
  canRefresh: () => {
    if (logoutInFlight > 0) return false;
    const { user, hydrated, logoutError } = useAuthStore.getState();
    if (logoutError) return false;
    return user !== null || !hydrated;
  },
  onSessionRefreshed: (user, token) => {
    useAuthStore.getState().syncRefreshedUser(user, token);
  },
  onSessionExpired: (token) => {
    useAuthStore.getState().markSessionExpired(token);
  },
});

export function isUnauthenticatedError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

interface AuthState {
  user: Principal | null;
  hydrated: boolean;
  hydrationError: boolean;
  sessionExpired: boolean;
  logoutError: boolean;
  setUser: (user: Principal | null) => void;
  syncRefreshedUser: (user: Principal, capturedToken?: number) => void;
  markSessionExpired: (capturedToken?: number) => void;
  openLoginModal: () => void;
  dismissSessionExpired: () => void;
  clearLogoutError: () => void;
  hydrate: () => Promise<void>;
  logout: () => Promise<boolean>;
}

let sessionGeneration = 0;
let loginGeneration = 0;
let authEpoch = 0;
let logoutInFlight = 0;

// Billing, subscription, children, and portal queries hold one account's private data.
const ACCOUNT_SCOPED_QUERY_PREFIXES = [
  "billing",
  "invoice",
  "subscription",
  "profile",
  "parent",
  "assignments",
  "assignment-detail",
  "reports",
  "shell-notifications",
  "shell-bonus-gift",
  "teacher",
  "admin-",
  "customization-options",
  "astro-quiz-papers",
  "astro-quiz-attempt",
  "astro-quiz-print",
  "training-review-queue",
  "training-active-session",
  "mistakes",
  "galaxy-showcase",
  "duels-lobby",
  "star-crew",
  "lb-",
  "help-tickets",
  "help-ticket-detail",
];

function isAccountScopedQueryKey(key: readonly unknown[]): boolean {
  const root = key[0];
  if (typeof root !== "string") return false;
  return ACCOUNT_SCOPED_QUERY_PREFIXES.some(
    (prefix) => root === prefix || root.startsWith(`${prefix}-`) || (prefix.endsWith("-") && root.startsWith(prefix))
  );
}

// Cached queries hold one account's data. Drop unused queries and restart the ones still
// mounted so previous-account data is cleared immediately without leaving in-flight pages
// waiting on a removed query, and re-run them on every path that can change identity.
function resetAccountQueries() {
  queryClient.removeQueries({ type: "inactive" });
  void queryClient.resetQueries();
}

function clearIfAccountChanged(previous: Principal | null, next: Principal | null) {
  if ((previous?.id ?? null) !== (next?.id ?? null)) {
    resetAccountQueries();
  }
}

// On confirmed session expiry keep the mounted user/draft queries alive (issue #32),
// but drop sensitive account-scoped cached data such as subscriptions, invoices, and children.
// ONLY an actively observed assignment-detail query is exempt because AssignmentsPage keeps
// unsaved QuestionPlayer answers in local component state; logout and account switches still
// reset every mounted query unconditionally and drop the rest.
function clearAccountScopedQueries() {
  queryClient.removeQueries({
    predicate: (query) => {
      if (!isAccountScopedQueryKey(query.queryKey)) return false;
      if (query.queryKey[0] === "assignment-detail" && query.getObserversCount() > 0) {
        return false;
      }
      return true;
    },
  });
}

/** Identity segment for query keys of account-scoped data, so late responses for a previous
 * account can never be read by the next one. */
export function accountScope(user: Principal | null): string {
  return user?.id ?? "guest";
}

export function useAccountScope(): string {
  return useAuthStore((s) => accountScope(s.user));
}

export function currentSessionGeneration(): number {
  return sessionGeneration;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hydrated: false,
  hydrationError: false,
  sessionExpired: false,
  logoutError: false,
  setUser: (user) => {
    sessionGeneration += 1;
    authEpoch += 1;
    if (user !== null) {
      loginGeneration += 1;
    }
    clearIfAccountChanged(get().user, user);
    set({
      user,
      hydrated: true,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
    });
  },
  syncRefreshedUser: (user, capturedToken) => {
    if (logoutInFlight > 0) return;
    if (capturedToken !== undefined && capturedToken !== authEpoch) return;
    if (get().user?.id !== user.id) {
      // Advance authEpoch when refresh returns a different account so request()
      // skips replaying the originating account's action against the new cookie.
      authEpoch += 1;
    }
    clearIfAccountChanged(get().user, user);
    set({ user, hydrated: true, hydrationError: false, sessionExpired: false });
  },
  markSessionExpired: (capturedToken) => {
    if (logoutInFlight > 0) return;
    if (capturedToken !== undefined && capturedToken !== authEpoch) return;
    // Only pop up the re-login modal automatically when the user had an active
    // session (so anonymous visitors on public/preview routes are not interrupted).
    // Keep the current user snapshot mounted so active drafts (e.g. Daily Orbit)
    // are not unmounted before the user signs back in.
    const state = get();
    if (state.user === null) return;
    // Idempotent: concurrent 401s must not repeatedly remove queries or thrash state.
    if (state.sessionExpired) return;
    set({ sessionExpired: true });
    clearAccountScopedQueries();
  },
  openLoginModal: () => {
    if (logoutInFlight > 0) return;
    set({ sessionExpired: true });
  },
  dismissSessionExpired: () => {
    set({ sessionExpired: false });
  },
  clearLogoutError: () => {
    set({ logoutError: false });
  },
  hydrate: async () => {
    const gen = ++sessionGeneration;
    const startEpoch = authEpoch;
    set({ hydrationError: false });
    try {
      const res = await apiClient.me();
      if (gen === sessionGeneration) {
        clearIfAccountChanged(get().user, res.user);
        set({ user: res.user, hydrated: true, hydrationError: false, sessionExpired: false });
      }
    } catch (meErr) {
      if (gen !== sessionGeneration || startEpoch !== authEpoch) return;
      if (!isUnauthenticatedError(meErr)) {
        set(get().user !== null ? { hydrated: true } : { hydrationError: true });
        return;
      }
      try {
        const refreshed = await apiClient.refresh(startEpoch);
        if (gen === sessionGeneration && logoutInFlight === 0) {
          clearIfAccountChanged(get().user, refreshed.user);
          set({
            user: refreshed.user,
            hydrated: true,
            hydrationError: false,
            sessionExpired: false,
          });
        }
      } catch (refreshErr) {
        if (gen !== sessionGeneration) return;
        if (isUnauthenticatedError(refreshErr)) {
          if (get().user !== null) {
            // An already-signed-in user's session expired: open the re-login modal
            // without unmounting the current page or wiping unsaved answers.
            // Flip sessionExpired first so removal callbacks see the expired state
            // and any nested markSessionExpired() call becomes a no-op.
            const alreadyExpired = get().sessionExpired;
            set({ hydrated: true, hydrationError: false, sessionExpired: true });
            if (!alreadyExpired) clearAccountScopedQueries();
          } else {
            clearIfAccountChanged(get().user, null);
            set({ user: null, hydrated: true, hydrationError: false, sessionExpired: false });
          }
        } else if (get().user !== null) {
          set({ hydrated: true });
        } else {
          set({ hydrationError: true });
        }
      }
    }
  },
  logout: async () => {
    const startLoginGen = loginGeneration;
    sessionGeneration += 1;
    authEpoch += 1;
    logoutInFlight += 1;
    set({ logoutError: false });
    let succeeded = false;
    try {
      await apiClient.logout();
      succeeded = true;
    } catch {
      // Fail closed: keep local session intact and surface the error so the user
      // can retry server-side session revocation once the backend/Redis recovers.
    } finally {
      logoutInFlight = Math.max(0, logoutInFlight - 1);
      if (startLoginGen === loginGeneration) {
        sessionGeneration += 1;
        authEpoch += 1;
      }
    }
    if (startLoginGen !== loginGeneration) {
      return false;
    }
    if (!succeeded) {
      set({ logoutError: true });
      return false;
    }
    resetAccountQueries();
    set({
      user: null,
      hydrated: true,
      hydrationError: false,
      sessionExpired: false,
      logoutError: false,
    });
    return true;
  },
}));
