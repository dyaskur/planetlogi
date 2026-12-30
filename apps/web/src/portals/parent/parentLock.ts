import { useEffect, useRef } from "react";
import { create } from "zustand";
import { apiClient, useAuthStore } from "../../store/authStore";
import { queryClient } from "../../store/queryClient";

export type ParentLockReason = "manual" | "inactivity" | "reauth" | "server";
export type ParentRestoreState = "idle" | "checking" | "failed";

export const PARENT_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;
export const PARENT_LOCK_CHANNEL_NAME = "planetlogi-parent-lock";
export const PARENT_LOCK_STORAGE_KEY = "planetlogi:parent-lock:v1";
export const PARENT_PENDING_LOCK_STORAGE_KEY = "planetlogi:parent-pending-lock:v1";

interface LockBroadcastMessage {
  type: "locked" | "unlocked" | "signed_out";
  userId: string | null;
  reason?: ParentLockReason;
  ts: number;
}

interface PendingLockRecord {
  userId: string;
  reason: ParentLockReason;
  ts: number;
}

interface ParentLockState {
  locked: boolean;
  lockReason: ParentLockReason | null;
  lockedUserId: string | null;
  lockVersion: number;
  restoreState: ParentRestoreState;
  restoreToken: number;
  restoreUserId: string | null;
  lock: (reason: ParentLockReason, userId?: string | null) => void;
  unlock: () => void;
  setRestoreState: (state: ParentRestoreState, userId?: string | null) => void;
  nextRestoreToken: () => number;
  reset: () => void;
}

export const useParentLockStore = create<ParentLockState>((set, get) => ({
  locked: false,
  lockReason: null,
  lockedUserId: null,
  lockVersion: 0,
  restoreState: "idle",
  restoreToken: 0,
  restoreUserId: null,
  lock: (reason, userId = null) =>
    set((s) => ({
      locked: true,
      lockReason: reason,
      lockedUserId: userId,
      lockVersion: s.lockVersion + 1,
    })),
  unlock: () => set({ locked: false, lockReason: null, lockedUserId: null }),
  setRestoreState: (restoreState, userId = null) =>
    set({
      restoreState,
      restoreUserId: restoreState === "idle" ? null : userId,
    }),
  nextRestoreToken: () => {
    const next = get().restoreToken + 1;
    set({ restoreToken: next });
    return next;
  },
  reset: () =>
    set((s) => ({
      locked: false,
      lockReason: null,
      lockedUserId: null,
      lockVersion: s.lockVersion + 1,
      restoreState: "idle",
      restoreToken: s.restoreToken + 1,
      restoreUserId: null,
    })),
}));

export function clearParentSensitiveDomAndCaches(): void {
  void queryClient.cancelQueries();
  queryClient.removeQueries();
  queryClient.getMutationCache().clear();
  if (typeof document !== "undefined") {
    for (const input of document.querySelectorAll<HTMLInputElement>(
      'input[type="password"], input[autocomplete="current-password"], #parent-lock-password, #relogin-password, #parent-reauth-password'
    )) {
      input.value = "";
      input.type = "password";
    }
  }
}

export function broadcastParentLockEvent(
  type: "locked" | "unlocked" | "signed_out",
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

function normalizeLockReason(value: unknown): ParentLockReason {
  return value === "manual" ||
    value === "inactivity" ||
    value === "reauth" ||
    value === "server"
    ? value
    : "manual";
}

// `ts` identifies one lock, so it must differ even for two locks in the same millisecond.
let lastPendingLockTs = 0;

export function writePendingParentLock(userId: string, reason: ParentLockReason): void {
  if (!userId) return;
  lastPendingLockTs = Math.max(Date.now(), lastPendingLockTs + 1);
  const payload: PendingLockRecord = { userId, reason, ts: lastPendingLockTs };
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(PARENT_PENDING_LOCK_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

export function readPendingParentLock(userId?: string | null): PendingLockRecord | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PARENT_PENDING_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingLockRecord>;
    if (typeof parsed.userId !== "string" || !parsed.userId) return null;
    if (typeof parsed.ts !== "number") return null;
    if (userId && parsed.userId !== userId) return null;
    return {
      userId: parsed.userId,
      reason: normalizeLockReason(parsed.reason),
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

export function clearPendingParentLock(expectedUserId?: string | null): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (expectedUserId) {
      const current = readPendingParentLock();
      if (current && current.userId !== expectedUserId) return;
    }
    window.localStorage.removeItem(PARENT_PENDING_LOCK_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

let pendingLockInFlight: {
  userId: string;
  ts: number | null;
  promise: Promise<boolean>;
} | null = null;

export async function flushPendingParentLock(
  userId: string,
  options?: { force?: boolean }
): Promise<boolean> {
  const pending = readPendingParentLock(userId);
  if (!options?.force && !pending) return true;
  // Join an in-flight request only for the same lock; a newer lock sends its own request.
  if (pending && pendingLockInFlight?.userId === userId && pendingLockInFlight.ts === pending.ts) {
    return pendingLockInFlight.promise;
  }
  const entry = { userId, ts: pending?.ts ?? null, promise: Promise.resolve(false) };
  entry.promise = (async () => {
    try {
      await apiClient.lockParentSession();
      const stillSameUser = useAuthStore.getState().user?.id === userId;
      if (stillSameUser && pending && readPendingParentLock(userId)?.ts === pending.ts) {
        clearPendingParentLock(userId);
      }
      return true;
    } catch {
      return false;
    } finally {
      if (pendingLockInFlight === entry) {
        pendingLockInFlight = null;
      }
    }
  })();
  pendingLockInFlight = entry;
  return entry.promise;
}

export function broadcastParentSignedOut(userId: string | null): void {
  clearPendingParentLock(userId ?? undefined);
  useParentLockStore.getState().reset();
  broadcastParentLockEvent("signed_out", userId);
}

export function applyParentSignedOutLocally(userId: string | null): void {
  clearParentSensitiveDomAndCaches();
  clearPendingParentLock(userId ?? undefined);
  useParentLockStore.getState().reset();
  useAuthStore.getState().setUser(null);
}

export function parseParentLockBroadcast(raw: string | null): LockBroadcastMessage | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LockBroadcastMessage>;
    if (
      parsed.type !== "locked" &&
      parsed.type !== "unlocked" &&
      parsed.type !== "signed_out"
    ) {
      return null;
    }
    if (typeof parsed.ts !== "number") return null;
    return {
      type: parsed.type,
      userId: typeof parsed.userId === "string" ? parsed.userId : null,
      reason: normalizeLockReason(parsed.reason),
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

/**
 * Locks the parent portal immediately in this tab, notifies sibling parent tabs,
 * clears all cached queries & password inputs, persists a pending lock so reloads
 * fail closed if offline, and tells the Go API to lock this session server-side.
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
  if (userId && options?.notifyServer !== false) {
    writePendingParentLock(userId, reason);
  }
  if (options?.broadcast !== false) {
    broadcastParentLockEvent("locked", userId, reason);
  }
  if (options?.notifyServer !== false) {
    if (userId) {
      await flushPendingParentLock(userId, { force: true });
    } else {
      try {
        await apiClient.lockParentSession();
      } catch {
        // Fail closed locally even if offline.
      }
    }
  }
}

export function applyParentLockBroadcastMessage(
  msg: LockBroadcastMessage | null,
  currentUserId: string | null,
  hydrate: () => Promise<void> | void
): void {
  if (!msg) return;
  if (msg.userId && currentUserId && msg.userId !== currentUserId) return;
  if (msg.type === "locked") {
    clearParentSensitiveDomAndCaches();
    useParentLockStore.getState().lock(msg.reason ?? "manual", msg.userId ?? currentUserId);
    const currentUser = useAuthStore.getState().user;
    if (
      currentUser &&
      currentUser.role === "PARENT" &&
      (!currentUserId || currentUser.id === currentUserId)
    ) {
      useAuthStore.setState({
        user: {
          ...currentUser,
          sessionLocked: true,
          reauthExpiresAt: null,
        },
      });
    }
  } else if (msg.type === "signed_out") {
    applyParentSignedOutLocally(msg.userId ?? currentUserId);
  } else if (msg.type === "unlocked") {
    const expectedUserId = msg.userId ?? currentUserId;
    const startLockVersion = useParentLockStore.getState().lockVersion;
    void Promise.resolve(hydrate()).then(() => {
      if (useParentLockStore.getState().lockVersion !== startLockVersion) return;
      const st = useAuthStore.getState();
      if (
        st.hydrateVerified &&
        !st.hydrationError &&
        st.user?.role === "PARENT" &&
        (!expectedUserId || st.user.id === expectedUserId) &&
        !st.user.sessionLocked &&
        !readPendingParentLock(st.user.id)
      ) {
        useParentLockStore.getState().unlock();
      }
    });
  }
}

export async function unlockParentWithPassword(password: string): Promise<{
  verified: boolean;
  reauthExpiresAt: string;
  applied: boolean;
}> {
  const requestUserId = useAuthStore.getState().user?.id ?? null;
  const startLockVersion = useParentLockStore.getState().lockVersion;
  const res = await apiClient.reauthenticateParent(password);
  const currentUser = useAuthStore.getState().user;
  if (
    (currentUser?.id ?? null) !== requestUserId ||
    useParentLockStore.getState().lockVersion !== startLockVersion
  ) {
    return { ...res, applied: false };
  }
  clearPendingParentLock(requestUserId);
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
  return { ...res, applied: true };
}

/**
 * Keeps parent inactivity locking and pending-lock server sync active across
 * all parent-shell routes (including Help, Pricing, and What's New).
 */
export function useParentSessionGuard(inactivityTimeoutMs = PARENT_INACTIVITY_TIMEOUT_MS): void {
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const locked = useParentLockStore((s) => s.locked);
  const timerRef = useRef<number | null>(null);

  const isParent = user?.role === "PARENT";
  const userId = isParent ? user?.id ?? null : null;
  const serverLocked = Boolean(user?.sessionLocked);
  const hasPendingLock = Boolean(userId && readPendingParentLock(userId));
  const effectiveLocked = isParent && !sessionExpired && (locked || serverLocked || hasPendingLock);

  useEffect(() => {
    if (!userId) return;
    const pending = readPendingParentLock(userId);
    if (pending) {
      clearParentSensitiveDomAndCaches();
      useParentLockStore.getState().lock(pending.reason, userId);
      void flushPendingParentLock(userId);
    }
    const onOnline = () => {
      if (readPendingParentLock(userId)) {
        void flushPendingParentLock(userId);
      }
    };
    const handleBroadcastMessage = (msg: LockBroadcastMessage | null) => {
      applyParentLockBroadcastMessage(msg, userId, useAuthStore.getState().hydrate);
    };
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(PARENT_LOCK_CHANNEL_NAME);
        channel.onmessage = (event) => {
          handleBroadcastMessage(parseParentLockBroadcast(JSON.stringify(event.data)));
        };
      }
    } catch {
      channel = null;
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PARENT_LOCK_STORAGE_KEY) return;
      handleBroadcastMessage(parseParentLockBroadcast(event.newValue));
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("storage", onStorage);
    return () => {
      if (channel) channel.close();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId]);

  useEffect(() => {
    if (!isParent || effectiveLocked || sessionExpired) return;

    const scheduleTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        void lockParentNow("inactivity");
      }, inactivityTimeoutMs);
    };

    const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    for (const ev of events) {
      window.addEventListener(ev, scheduleTimer, { passive: true });
    }
    scheduleTimer();

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      for (const ev of events) {
        window.removeEventListener(ev, scheduleTimer);
      }
    };
  }, [isParent, effectiveLocked, sessionExpired, inactivityTimeoutMs]);
}
