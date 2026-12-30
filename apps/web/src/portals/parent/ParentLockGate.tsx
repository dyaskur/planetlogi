import { useEffect, useRef, type ReactNode } from "react";
import type { Locale } from "@planetlogi/i18n/config";
import { useAuthStore } from "../../store/authStore";
import { PortalRoleGate } from "../shared/PortalRoleGate";
import {
  PARENT_INACTIVITY_TIMEOUT_MS,
  PARENT_LOCK_CHANNEL_NAME,
  PARENT_LOCK_STORAGE_KEY,
  clearParentSensitiveDomAndCaches,
  lockParentNow,
  parseParentLockBroadcast,
  useParentLockStore,
} from "./parentLock";
import { ParentLockScreen } from "./ParentLockScreen";

export function ParentLockGate({
  locale,
  inactivityTimeoutMs = PARENT_INACTIVITY_TIMEOUT_MS,
  children,
}: {
  locale: Locale;
  inactivityTimeoutMs?: number;
  children: ReactNode;
}) {
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const hydrate = useAuthStore((s) => s.hydrate);
  const locked = useParentLockStore((s) => s.locked);
  const lockReason = useParentLockStore((s) => s.lockReason);
  const timerRef = useRef<number | null>(null);

  const isParent = user?.role === "PARENT";
  const serverLocked = Boolean(user?.sessionLocked);
  const effectiveLocked = isParent && !sessionExpired && (locked || serverLocked);

  useEffect(() => {
    if (!isParent) {
      useParentLockStore.getState().reset();
      return;
    }
    if (serverLocked && !locked) {
      clearParentSensitiveDomAndCaches();
      useParentLockStore.getState().lock("server", user?.id ?? null);
    }
  }, [isParent, serverLocked, locked, user?.id]);

  // Cross-tab lock/unlock sync so stale tabs on shared devices lock immediately.
  useEffect(() => {
    if (!isParent) return;

    const applyMessage = (msg: ReturnType<typeof parseParentLockBroadcast>) => {
      if (!msg) return;
      if (msg.userId && user?.id && msg.userId !== user.id) return;
      if (msg.type === "locked") {
        clearParentSensitiveDomAndCaches();
        useParentLockStore.getState().lock(msg.reason ?? "manual", msg.userId ?? user?.id ?? null);
      } else if (msg.type === "unlocked") {
        useParentLockStore.getState().unlock();
        void hydrate();
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(PARENT_LOCK_CHANNEL_NAME);
        channel.onmessage = (event) => {
          applyMessage(parseParentLockBroadcast(JSON.stringify(event.data)));
        };
      }
    } catch {
      channel = null;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== PARENT_LOCK_STORAGE_KEY) return;
      applyMessage(parseParentLockBroadcast(event.newValue));
    };
    window.addEventListener("storage", onStorage);

    return () => {
      if (channel) channel.close();
      window.removeEventListener("storage", onStorage);
    };
  }, [isParent, user?.id, hydrate]);

  // Inactivity timer locks the session both locally and server-side after 15 minutes.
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

  // Clear private views/DOM on bfcache restore and re-verify session state server-side.
  useEffect(() => {
    const onPageHide = () => {
      clearParentSensitiveDomAndCaches();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearParentSensitiveDomAndCaches();
        void hydrate();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [hydrate]);

  return (
    <PortalRoleGate
      locale={locale}
      portal="parent"
      allowedRoles={["PARENT"]}
      hideOnExpiry={true}
    >
      {effectiveLocked ? (
        <ParentLockScreen locale={locale} reason={serverLocked ? lockReason ?? "server" : lockReason} />
      ) : (
        children
      )}
    </PortalRoleGate>
  );
}
