import { create } from "zustand";
import { createApiClient, type Principal } from "@planetlogi/api-client";
import {
  accountScope,
  isUnauthenticatedError,
  resolveApiUrlWithBase,
} from "./roles";

export type ApiClient = ReturnType<typeof createApiClient>;

export interface AccountChangeEvent {
  previous: Principal | null;
  next: Principal | null;
}

export interface AuthState {
  user: Principal | null;
  hydrated: boolean;
  hydrationError: boolean;
  hydrateVerified: boolean;
  sessionExpired: boolean;
  logoutError: boolean;
  setUser: (user: Principal | null) => void;
  patchCurrentUser: (
    patch: Partial<Principal>,
    expectedUserId: string,
    capturedGeneration: number
  ) => boolean;
  syncRefreshedUser: (user: Principal, capturedToken?: number) => void;
  markSessionExpired: (capturedToken?: number) => void;
  openLoginModal: () => void;
  dismissSessionExpired: () => void;
  clearLogoutError: () => void;
  hydrate: () => Promise<void>;
  logout: () => Promise<boolean>;
}

export interface CreateAuthStoreOptions {
  apiBaseUrl: string;
  onAccountChanged?: (event: AccountChangeEvent) => void;
  onSessionExpired?: (user: Principal) => void;
  onLogout?: (previousUser: Principal | null) => void;
  createClient?: typeof createApiClient;
}

export function createAuthStore(options: CreateAuthStoreOptions) {
  // All mutable session counters live per store instance so separate portal
  // stores (web, admin, tests) never share epochs or refresh coordination.
  let sessionGeneration = 0;
  let loginGeneration = 0;
  let authEpoch = 0;
  let logoutInFlight = 0;
  let logoutFailedEpoch: number | null = null;
  let apiClient!: ApiClient;

  function notifyIfAccountChanged(previous: Principal | null, next: Principal | null) {
    if ((previous?.id ?? null) !== (next?.id ?? null)) {
      options.onAccountChanged?.({ previous, next });
    }
  }

  const useAuthStore = create<AuthState>((set, get) => ({
    user: null,
    hydrated: false,
    hydrationError: false,
    hydrateVerified: false,
    sessionExpired: false,
    logoutError: false,
    setUser: (user) => {
      sessionGeneration += 1;
      authEpoch += 1;
      logoutFailedEpoch = null;
      if (user !== null) {
        loginGeneration += 1;
      }
      notifyIfAccountChanged(get().user, user);
      set({
        user,
        hydrated: true,
        hydrationError: false,
        hydrateVerified: true,
        sessionExpired: false,
        logoutError: false,
      });
    },
    patchCurrentUser: (patch, expectedUserId, capturedGeneration) => {
      if (logoutInFlight > 0 || sessionGeneration !== capturedGeneration) {
        return false;
      }
      const current = get().user;
      if (!current || current.id !== expectedUserId) {
        return false;
      }
      set({ user: { ...current, ...patch } });
      return true;
    },
    syncRefreshedUser: (user, capturedToken) => {
      if (logoutInFlight > 0) return;
      if (capturedToken !== undefined && capturedToken !== authEpoch) return;
      const previous = get().user;
      if (previous?.id !== user.id) {
        // Advance authEpoch when refresh returns a different account so request()
        // skips replaying the originating account's action against the new cookie.
        authEpoch += 1;
      }
      notifyIfAccountChanged(previous, user);
      set({
        user,
        hydrated: true,
        hydrationError: false,
        hydrateVerified: true,
        sessionExpired: false,
      });
    },
    markSessionExpired: (capturedToken) => {
      if (logoutInFlight > 0) return;
      if (capturedToken !== undefined && capturedToken !== authEpoch) return;
      // Only signal session expiry when the user had an active session (so
      // anonymous visitors on public/preview routes are not interrupted).
      // Keep the current user snapshot mounted so apps can preserve active drafts.
      const state = get();
      if (state.user === null) return;
      // Idempotent: concurrent 401s must not repeatedly trigger expiry callbacks.
      if (state.sessionExpired) return;
      set({ sessionExpired: true });
      options.onSessionExpired?.(state.user);
    },
    openLoginModal: () => {
      if (logoutInFlight > 0) return;
      set({ sessionExpired: true });
    },
    dismissSessionExpired: () => {
      set({ sessionExpired: false });
    },
    clearLogoutError: () => {
      // Dismisses only the UI error flag; refresh remains blocked via
      // logoutFailedEpoch until a logout retry succeeds or setUser() runs.
      set({ logoutError: false });
    },
    hydrate: async () => {
      const gen = ++sessionGeneration;
      const startEpoch = authEpoch;
      set({ hydrationError: false, hydrateVerified: false });
      try {
        const res = await apiClient.me();
        if (gen === sessionGeneration && startEpoch === authEpoch) {
          notifyIfAccountChanged(get().user, res.user);
          set({
            user: res.user,
            hydrated: true,
            hydrationError: false,
            hydrateVerified: true,
            sessionExpired: false,
          });
        }
      } catch (meErr) {
        if (gen !== sessionGeneration || startEpoch !== authEpoch) return;
        if (!isUnauthenticatedError(meErr)) {
          set(
            get().user !== null
              ? { hydrated: true, hydrateVerified: false }
              : { hydrationError: true, hydrateVerified: false }
          );
          return;
        }
        try {
          const refreshed = await apiClient.refresh(startEpoch);
          if (gen === sessionGeneration && logoutInFlight === 0) {
            notifyIfAccountChanged(get().user, refreshed.user);
            set({
              user: refreshed.user,
              hydrated: true,
              hydrationError: false,
              hydrateVerified: true,
              sessionExpired: false,
            });
          }
        } catch (refreshErr) {
          if (gen !== sessionGeneration || logoutInFlight > 0) return;
          if (isUnauthenticatedError(refreshErr)) {
            const currentUser = get().user;
            if (currentUser !== null) {
              // Flip sessionExpired first so expiry callbacks see the expired state
              // and any nested markSessionExpired() call becomes a no-op.
              const alreadyExpired = get().sessionExpired;
              set({
                hydrated: true,
                hydrationError: false,
                hydrateVerified: true,
                sessionExpired: true,
              });
              if (!alreadyExpired) options.onSessionExpired?.(currentUser);
            } else {
              set({
                user: null,
                hydrated: true,
                hydrationError: false,
                hydrateVerified: true,
                sessionExpired: false,
              });
            }
          } else if (get().user !== null) {
            set({ hydrated: true, hydrateVerified: false });
          } else {
            set({ hydrationError: true, hydrateVerified: false });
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
        logoutFailedEpoch = authEpoch;
        set({ logoutError: true });
        return false;
      }
      logoutFailedEpoch = null;
      const previousUser = get().user;
      options.onLogout?.(previousUser);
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

  const clientFactory = options.createClient ?? createApiClient;
  apiClient = clientFactory(options.apiBaseUrl, {
    captureSessionToken: () => authEpoch,
    canRefresh: () => {
      if (logoutInFlight > 0) return false;
      const { user, hydrated, logoutError } = useAuthStore.getState();
      if (logoutError) return false;
      if (logoutFailedEpoch === authEpoch && user !== null) return false;
      return user !== null || !hydrated;
    },
    onSessionRefreshed: (user, token) => {
      useAuthStore.getState().syncRefreshedUser(user, token);
    },
    onSessionExpired: (token) => {
      useAuthStore.getState().markSessionExpired(token);
    },
  });

  return {
    useAuthStore,
    apiClient,
    useAccountScope: () => useAuthStore((s) => accountScope(s.user)),
    currentSessionGeneration: () => sessionGeneration,
    resolveApiUrl: (path: string) => resolveApiUrlWithBase(options.apiBaseUrl, path),
  };
}

export type AuthStoreInstance = ReturnType<typeof createAuthStore>;
