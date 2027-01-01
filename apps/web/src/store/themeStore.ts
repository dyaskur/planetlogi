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
import { apiClient, currentSessionGeneration, useAuthStore } from "./authStore";

const THEME_OWNER_STORAGE_KEY = "planetlogi:theme-owner:v1";

export interface ThemeStoreState {
  theme: ThemeId;
  saving: boolean;
  saveError: boolean;
  savedNonce: number;
  selectTheme: (next: ThemeId) => Promise<void>;
  syncFromAccount: (preferredTheme: unknown) => void;
}

let sessionEpoch = 0;
let selectionSeq = 0;
let initialized = false;
let lastAccountId: string | null = null;
let lastSyncedAccountKey = "";
let activeFlush: { epoch: number; promise: Promise<void> } | null = null;
let pendingWrite: {
  theme: ThemeId;
  epoch: number;
  selectionSeq: number;
  userId: string;
  sessionGen: number;
} | null = null;

function currentOwnerKey(): string {
  return useAuthStore.getState().user?.id ?? "guest";
}

function writeThemeForOwner(theme: ThemeId, owner: string): void {
  writeStoredTheme(theme);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_OWNER_STORAGE_KEY, owner);
  } catch {
    // Ignore restricted/private-mode storage failures.
  }
}

function readStoredThemeOwner(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(THEME_OWNER_STORAGE_KEY);
  } catch {
    return null;
  }
}

const initialTheme: ThemeId = typeof window !== "undefined" ? readStoredTheme() : DEFAULT_THEME_ID;
if (typeof document !== "undefined") {
  applyThemeToDocument(initialTheme);
}

function hasPendingForEpoch(epoch: number): boolean {
  return pendingWrite !== null && pendingWrite.epoch === epoch;
}

async function flushThemeWrites(
  set: (
    partial: Partial<ThemeStoreState> | ((s: ThemeStoreState) => Partial<ThemeStoreState>)
  ) => void,
  epoch: number
): Promise<void> {
  if (activeFlush && activeFlush.epoch === epoch) {
    return activeFlush.promise;
  }

  const runPromise: Promise<void> = (async () => {
    while (pendingWrite && pendingWrite.epoch === epoch && epoch === sessionEpoch) {
      const job = pendingWrite;
      pendingWrite = null;

      if (
        job.selectionSeq !== selectionSeq ||
        currentSessionGeneration() !== job.sessionGen ||
        useAuthStore.getState().user?.id !== job.userId
      ) {
        continue;
      }

      set({ saving: true, saveError: false });
      try {
        const res = await apiClient.updatePreferredTheme(job.theme);
        if (job.epoch !== sessionEpoch || useAuthStore.getState().user?.id !== job.userId) {
          return;
        }
        // If sessionGeneration changed (e.g. same-account hydration) or a newer local/storage
        // selection superseded this save, skip committing its echo and continue draining any newer queued work.
        if (
          job.selectionSeq !== selectionSeq ||
          currentSessionGeneration() !== job.sessionGen
        ) {
          continue;
        }
        if (!hasPendingForEpoch(epoch)) {
          const patched = useAuthStore
            .getState()
            .patchCurrentUser({ preferredTheme: res.preferredTheme }, job.userId, job.sessionGen);
          if (patched) {
            lastSyncedAccountKey = `${job.userId}:${res.preferredTheme}`;
          }
          applyThemeToDocument(res.preferredTheme);
          writeThemeForOwner(res.preferredTheme, job.userId);
          set((s) => ({
            theme: res.preferredTheme,
            saving: false,
            saveError: false,
            savedNonce: s.savedNonce + 1,
          }));
        }
      } catch {
        if (job.epoch !== sessionEpoch || useAuthStore.getState().user?.id !== job.userId) {
          return;
        }
        if (
          job.selectionSeq !== selectionSeq ||
          currentSessionGeneration() !== job.sessionGen
        ) {
          continue;
        }
        if (!hasPendingForEpoch(epoch)) {
          set({ saving: false, saveError: true });
        }
      }
    }
    if (epoch === sessionEpoch && !hasPendingForEpoch(epoch)) {
      set({ saving: false });
    }
  })().finally(() => {
    if (activeFlush?.promise === runPromise) {
      activeFlush = null;
    }
  });

  activeFlush = { epoch, promise: runPromise };
  return runPromise;
}

export const useThemeStore = create<ThemeStoreState>((set) => ({
  theme: initialTheme,
  saving: false,
  saveError: false,
  savedNonce: 0,

  syncFromAccount: (preferredTheme: unknown) => {
    if (!isThemeId(preferredTheme)) return;
    selectionSeq += 1;
    applyThemeToDocument(preferredTheme);
    writeThemeForOwner(preferredTheme, currentOwnerKey());
    set({ theme: preferredTheme, saveError: false });
  },

  selectTheme: async (next: ThemeId) => {
    const seq = ++selectionSeq;
    const owner = currentOwnerKey();
    applyThemeToDocument(next);
    writeThemeForOwner(next, owner);
    set({ theme: next, saveError: false });

    const { user } = useAuthStore.getState();
    if (!user || (user.role === "PARENT" && user.sessionLocked)) {
      pendingWrite = null;
      set((s) => ({ saving: false, savedNonce: s.savedNonce + 1 }));
      return;
    }

    const epoch = sessionEpoch;
    pendingWrite = {
      theme: next,
      epoch,
      selectionSeq: seq,
      userId: user.id,
      sessionGen: currentSessionGeneration(),
    };
    await flushThemeWrites(set, epoch);
  },
}));

export function initThemeSync(): void {
  if (initialized) return;
  initialized = true;

  const stored = readStoredTheme();
  applyThemeToDocument(stored);
  useThemeStore.setState({ theme: stored });

  const syncUserTheme = (user: ReturnType<typeof useAuthStore.getState>["user"]) => {
    const nextId = user?.id ?? null;
    if (nextId !== lastAccountId) {
      lastAccountId = nextId;
      sessionEpoch += 1;
      selectionSeq += 1;
      pendingWrite = null;
      activeFlush = null;
      lastSyncedAccountKey = "";
      useThemeStore.setState({ saving: false, saveError: false });
    }
    if (!user) return;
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
      const storedOwner = readStoredThemeOwner();
      if (storedOwner && storedOwner !== currentOwnerKey()) return;
      selectionSeq += 1;
      applyThemeToDocument(event.newValue);
      useThemeStore.setState({ theme: event.newValue, saveError: false });
    });
  }
}

export function resetThemeSyncForTests(): void {
  sessionEpoch += 1;
  selectionSeq += 1;
  pendingWrite = null;
  activeFlush = null;
  lastAccountId = useAuthStore.getState().user?.id ?? null;
  lastSyncedAccountKey = "";
  applyThemeToDocument(DEFAULT_THEME_ID);
  useThemeStore.setState({
    theme: DEFAULT_THEME_ID,
    saving: false,
    saveError: false,
    savedNonce: 0,
  });
}
