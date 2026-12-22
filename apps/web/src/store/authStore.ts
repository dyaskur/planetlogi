import { create } from "zustand";
import { ApiError, createApiClient, type Principal } from "@planetlogi/api-client";
import { queryClient } from "./queryClient";

// Default to same-origin relative URLs in the browser so Vite's /api proxy and
// reverse-proxied deployments keep HttpOnly SameSite=Lax cookies first-party
// across localhost, 127.0.0.1, and LAN tablet/mobile devices.
const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (typeof window !== "undefined" ? "" : "http://localhost:8080");

export const apiClient = createApiClient(API_BASE);

export function isUnauthenticatedError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

interface AuthState {
  user: Principal | null;
  hydrated: boolean;
  hydrationError: boolean;
  setUser: (user: Principal | null) => void;
  hydrate: () => Promise<void>;
  logout: () => Promise<void>;
}

let sessionGeneration = 0;
let loginGeneration = 0;

// Cached queries hold one account's data. Drop them whenever the signed-in identity changes,
// on every path that can change it (login, hydration, refresh, logout).
function clearIfAccountChanged(previous: Principal | null, next: Principal | null) {
  if ((previous?.id ?? null) !== (next?.id ?? null)) {
    queryClient.clear();
  }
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
  setUser: (user) => {
    sessionGeneration += 1;
    if (user !== null) {
      loginGeneration += 1;
    }
    clearIfAccountChanged(get().user, user);
    set({ user, hydrated: true, hydrationError: false });
  },
  hydrate: async () => {
    const gen = ++sessionGeneration;
    set({ hydrationError: false });
    try {
      const res = await apiClient.me();
      if (gen === sessionGeneration) {
        clearIfAccountChanged(get().user, res.user);
        set({ user: res.user, hydrated: true, hydrationError: false });
      }
    } catch (meErr) {
      if (!isUnauthenticatedError(meErr)) {
        if (gen === sessionGeneration) {
          set(get().user !== null ? { hydrated: true } : { hydrationError: true });
        }
        return;
      }
      try {
        const refreshed = await apiClient.refresh();
        if (gen === sessionGeneration) {
          clearIfAccountChanged(get().user, refreshed.user);
          set({ user: refreshed.user, hydrated: true, hydrationError: false });
        }
      } catch (refreshErr) {
        if (gen !== sessionGeneration) return;
        if (isUnauthenticatedError(refreshErr)) {
          clearIfAccountChanged(get().user, null);
          set({ user: null, hydrated: true, hydrationError: false });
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
    try {
      await apiClient.logout();
    } catch {
      // Clear local session even if offline
    }
    if (startLoginGen === loginGeneration) {
      sessionGeneration += 1;
      queryClient.clear();
      set({ user: null, hydrated: true, hydrationError: false });
    }
  },
}));
