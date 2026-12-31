import { useEffect, useRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { useAuthStore } from "../../store/authStore";
import { PortalRoleGate } from "../shared/PortalRoleGate";
import {
  PARENT_INACTIVITY_TIMEOUT_MS,
  PARENT_LOCK_CHANNEL_NAME,
  PARENT_LOCK_STORAGE_KEY,
  applyParentLockBroadcastMessage,
  clearParentSensitiveDomAndCaches,
  flushPendingParentLock,
  lockParentNow,
  parseParentLockBroadcast,
  readPendingParentLock,
  useParentLockStore,
} from "./parentLock";
import { ParentConsentScreen } from "./ParentConsentScreen";
import { ParentLockScreen } from "./ParentLockScreen";

export function ParentLockGate({
  locale,
  inactivityTimeoutMs = PARENT_INACTIVITY_TIMEOUT_MS,
  trackInactivity = true,
  requireConsent = true,
  children,
}: {
  locale: Locale;
  inactivityTimeoutMs?: number;
  trackInactivity?: boolean;
  /** False where a parent must get in without agreeing to the privacy notice, such as to ask us about it. */
  requireConsent?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation("common");
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const hydrate = useAuthStore((s) => s.hydrate);
  const locked = useParentLockStore((s) => s.locked);
  const lockReason = useParentLockStore((s) => s.lockReason);
  const lockVersion = useParentLockStore((s) => s.lockVersion);
  const restoreState = useParentLockStore((s) => s.restoreState);
  const restoreUserId = useParentLockStore((s) => s.restoreUserId);
  const timerRef = useRef<number | null>(null);

  const isParent = user?.role === "PARENT";
  const serverLocked = Boolean(user?.sessionLocked);
  const pendingLock = isParent && user?.id ? readPendingParentLock(user.id) : null;
  const pendingLockReason = pendingLock?.reason ?? null;
  const effectiveLocked = isParent && !sessionExpired && (locked || serverLocked || pendingLockReason !== null);

  useEffect(() => {
    if (!isParent) {
      useParentLockStore.getState().reset();
      return;
    }
    if (restoreUserId && user?.id && restoreUserId !== user.id) {
      useParentLockStore.getState().setRestoreState("idle", null);
    }
    if (pendingLockReason !== null) {
      clearParentSensitiveDomAndCaches();
      if (!locked) {
        useParentLockStore.getState().lock(pendingLockReason, user?.id ?? null);
      }
      if (user?.id) {
        void flushPendingParentLock(user.id);
      }
      return;
    }
    if (serverLocked && !locked) {
      clearParentSensitiveDomAndCaches();
      useParentLockStore.getState().lock("server", user?.id ?? null);
    }
  }, [isParent, serverLocked, locked, pendingLockReason, restoreUserId, user?.id]);

  // Retry pending offline lock when connectivity returns (standalone gate routes).
  useEffect(() => {
    if (!trackInactivity || !isParent || !user?.id) return;
    const uid = user.id;
    const onOnline = () => {
      if (readPendingParentLock(uid)) {
        void flushPendingParentLock(uid);
      }
    };
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
    };
  }, [trackInactivity, isParent, user?.id]);

  // Cross-tab lock/unlock sync for standalone gate routes (when trackInactivity=false,
  // ParentShell's useParentSessionGuard owns cross-tab sync for the whole shell).
  useEffect(() => {
    if (!trackInactivity || !isParent) return;

    const applyMessage = (msg: ReturnType<typeof parseParentLockBroadcast>) => {
      applyParentLockBroadcastMessage(msg, user?.id ?? null, hydrate);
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
  }, [trackInactivity, isParent, user?.id, hydrate]);

  // Inactivity timer locks the session both locally and server-side after 15 minutes.
  useEffect(() => {
    if (!trackInactivity || !isParent || effectiveLocked || sessionExpired) return;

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
  }, [trackInactivity, isParent, effectiveLocked, sessionExpired, inactivityTimeoutMs]);

  const revalidateAfterRestore = () => {
    clearParentSensitiveDomAndCaches();
    const restoreUid = useAuthStore.getState().user?.id ?? null;
    flushSync(() => {
      useParentLockStore.getState().setRestoreState("checking", restoreUid);
    });
    const token = useParentLockStore.getState().nextRestoreToken();
    void Promise.resolve(hydrate())
      .then(() => {
        if (useParentLockStore.getState().restoreToken !== token) return;
        const st = useAuthStore.getState();
        if (!st.hydrateVerified || st.hydrationError || !st.hydrated) {
          useParentLockStore.getState().setRestoreState("failed", restoreUid);
        } else {
          useParentLockStore.getState().setRestoreState("idle", null);
        }
      })
      .catch(() => {
        if (useParentLockStore.getState().restoreToken !== token) return;
        useParentLockStore.getState().setRestoreState("failed", restoreUid);
      });
  };

  // Clear private views/DOM on bfcache hide/restore and keep children unmounted until re-verified.
  useEffect(() => {
    const onPageHide = () => {
      clearParentSensitiveDomAndCaches();
      flushSync(() => {
        useParentLockStore
          .getState()
          .setRestoreState("checking", useAuthStore.getState().user?.id ?? null);
      });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted || useParentLockStore.getState().restoreState !== "idle") {
        revalidateAfterRestore();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrate]);

  return (
    <PortalRoleGate
      locale={locale}
      portal="parent"
      allowedRoles={["PARENT"]}
      hideOnExpiry={true}
    >
      {restoreState === "checking" ? null : restoreState === "failed" ? (
        <GalaxyCard className="mx-auto max-w-xl space-y-4">
          <p role="alert">{t("sessionError")}</p>
          <GalaxyButton onClick={revalidateAfterRestore}>{t("sessionRetry")}</GalaxyButton>
        </GalaxyCard>
      ) : effectiveLocked ? (
        <ParentLockScreen
          key={`${user?.id ?? "guest"}-${lockVersion}`}
          locale={locale}
          reason={
            pendingLockReason !== null
              ? pendingLockReason
              : serverLocked
                ? lockReason ?? "server"
                : lockReason
          }
        />
      ) : requireConsent && user?.privacyConsentRequired ? (
        <ParentConsentScreen key={user.id} locale={locale} parentId={user.id} />
      ) : (
        children
      )}
    </PortalRoleGate>
  );
}
