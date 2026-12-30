import { create } from "zustand";
import { apiClient, useAuthStore } from "../../store/authStore";
import { queryClient } from "../../store/queryClient";

export type ParentLockReason = "manual" | "inactivity" | "reauth" | "server";

export const PARENT_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;
export const PARENT_LOCK_CHANNEL_NAME = "planetlogi-parent-lock";
export const PARENT_LOCK_STORAGE_KEY = "planetlogi:parent-lock:v1";

interface LockBroadcastMessage {
  type: "locked" | "unlocked";
  userId: string | null;
  reason?: ParentLockReason;
  ts: number;
}

interface ParentLockState {
  locked: boolean;
  lockReason: ParentLockReason | null;
  lockedUserId: string | null;
  lock: (reason: ParentLockReason, userId?: string | null) => void;
  unlock: () => void;
  reset: () => void;
}

export const useParentLockStore = create<ParentLockState>((set) => ({
  locked: false,
  lockReason: null,
  lockedUserId: null,
  lock: (reason, userId = null) =>
    set({ locked: true, lockReason: reason, lockedUserId: userId }),
  unlock: () => set({ locked: false, lockReason: null, lockedUserId: null }),
  reset: () => set({ locked: false, lockReason: null, lockedUserId: null }),
}));

export function clearParentSensitiveDomAndCaches(): void {
  void queryClient.cancelQueries();
  queryClient.removeQueries();
  queryClient.getMutationCache().clear();
  if (typeof document !== "undefined") {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
      input.value = "";
    }
  }
}

export function broadcastParentLockEvent(
  type: "locked" | "unlocked",
  userId: string | null,
  reason?: ParentLockReason
): void {
  const payload: LockBroadcastMessage = { type, userId, reason, ts: Date.now() };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(PARENT_LOCK_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore unsupported BroadcastChannel environments.
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(PARENT_LOCK_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

export function parseParentLockBroadcast(raw: string | null): LockBroadcastMessage | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LockBroadcastMessage>;
    if (parsed.type !== "locked" && parsed.type !== "unlocked") return null;
    if (typeof parsed.ts !== "number") return null;
    const reason: ParentLockReason =
      parsed.reason === "manual" ||
      parsed.reason === "inactivity" ||
      parsed.reason === "reauth" ||
      parsed.reason === "server"
        ? parsed.reason
        : "manual";
    return {
      type: parsed.type,
      userId: typeof parsed.userId === "string" ? parsed.userId : null,
      reason,
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

/**
 * Locks the parent portal immediately in this tab, notifies sibling parent tabs,
 * clears all cached queries & password inputs, and tells the Go API to lock
 * this session server-side (failing closed locally even if the network drops).
 */
export async function lockParentNow(
  reason: ParentLockReason = "manual",
  options?: { notifyServer?: boolean; broadcast?: boolean }
): Promise<void> {
  const currentUser = useAuthStore.getState().user;
  const userId = currentUser?.id ?? null;
  clearParentSensitiveDomAndCaches();
  useParentLockStore.getState().lock(reason, userId);
  if (currentUser && currentUser.role === "PARENT") {
    // Update the in-memory snapshot immediately without advancing authEpoch.
    useAuthStore.setState({
      user: {
        ...currentUser,
        sessionLocked: true,
        reauthExpiresAt: null,
      },
    });
  }
  if (options?.broadcast !== false) {
    broadcastParentLockEvent("locked", userId, reason);
  }
  if (options?.notifyServer !== false) {
    try {
      await apiClient.lockParentSession();
    } catch {
      // Fail closed locally: the lock screen stays active even if offline.
    }
  }
}

export async function unlockParentWithPassword(password: string): Promise<{
  verified: boolean;
  reauthExpiresAt: string;
}> {
  const res = await apiClient.reauthenticateParent(password);
  const currentUser = useAuthStore.getState().user;
  if (currentUser) {
    useAuthStore.setState({
      user: {
        ...currentUser,
        sessionLocked: false,
        reauthExpiresAt: res.reauthExpiresAt,
      },
    });
  }
  useParentLockStore.getState().unlock();
  broadcastParentLockEvent("unlocked", currentUser?.id ?? null);
  return res;
}
