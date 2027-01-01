import { create } from "zustand";
import {
  DEFAULT_THEME_ID,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  isThemeId,
  readStoredTheme,
  writeStoredTheme,
  type ThemeId,
} from "@planetlogi/ui/themes";
import { apiClient, useAuthStore } from "./authStore";

export interface ThemeStoreState {
  theme: ThemeId;
  saving: boolean;
  saveError: boolean;
  savedNonce: number;
  selectTheme: (next: ThemeId) => Promise<void>;
  syncFromAccount: (preferredTheme: unknown) => void;
}

let requestSeq = 0;
let initialized = false;
let lastSyncedAccountKey = "";

const initialTheme: ThemeId = typeof window !== "undefined" ? readStoredTheme() : DEFAULT_THEME_ID;
if (typeof document !== "undefined") {
  applyThemeToDocument(initialTheme);
}

export const useThemeStore = create<ThemeStoreState>((set) => ({
  theme: initialTheme,
  saving: false,
  saveError: false,
  savedNonce: 0,

  syncFromAccount: (preferredTheme: unknown) => {
    if (!isThemeId(preferredTheme)) return;
    applyThemeToDocument(preferredTheme);
    writeStoredTheme(preferredTheme);
    set({ theme: preferredTheme, saveError: false });
  },

  selectTheme: async (next: ThemeId) => {
    const seq = ++requestSeq;
    applyThemeToDocument(next);
    writeStoredTheme(next);
    set({ theme: next, saveError: false });

    const { user, setUser } = useAuthStore.getState();
    if (!user || (user.role === "PARENT" && user.sessionLocked)) {
      set((s) => ({ savedNonce: s.savedNonce + 1 }));
      return;
    }

    const requestUserId = user.id;
    set({ saving: true });
    try {
      const res = await apiClient.updatePreferredTheme(next);
      if (seq !== requestSeq) return;
      const latestUser = useAuthStore.getState().user;
      if (latestUser && latestUser.id === requestUserId) {
        lastSyncedAccountKey = `${latestUser.id}:${res.preferredTheme}`;
        setUser({ ...latestUser, preferredTheme: res.preferredTheme });
      }
      set((s) => ({
        theme: res.preferredTheme,
        saving: false,
        saveError: false,
        savedNonce: s.savedNonce + 1,
      }));
    } catch {
      if (seq !== requestSeq) return;
      set({ saving: false, saveError: true });
    }
  },
}));

export function initThemeSync(): void {
  if (initialized) return;
  initialized = true;

  const stored = readStoredTheme();
  applyThemeToDocument(stored);
  useThemeStore.setState({ theme: stored });

  const syncUserTheme = (user: ReturnType<typeof useAuthStore.getState>["user"]) => {
    if (!user) {
      lastSyncedAccountKey = "";
      return;
    }
    if (!isThemeId(user.preferredTheme)) return;
    const key = `${user.id}:${user.preferredTheme}`;
    if (key === lastSyncedAccountKey) return;
    lastSyncedAccountKey = key;
    useThemeStore.getState().syncFromAccount(user.preferredTheme);
  };

  syncUserTheme(useAuthStore.getState().user);
  useAuthStore.subscribe(({ user }) => syncUserTheme(user));

  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      if (!isThemeId(event.newValue)) return;
      applyThemeToDocument(event.newValue);
      useThemeStore.setState({ theme: event.newValue, saveError: false });
    });
  }
}

export function resetThemeSyncForTests(): void {
  requestSeq = 0;
  lastSyncedAccountKey = "";
  applyThemeToDocument(DEFAULT_THEME_ID);
  useThemeStore.setState({
    theme: DEFAULT_THEME_ID,
    saving: false,
    saveError: false,
    savedNonce: 0,
  });
}
