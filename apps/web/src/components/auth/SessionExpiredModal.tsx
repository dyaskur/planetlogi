import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Lock } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { navigateToAdminPortal } from "../../config/adminUrl";
import { setAppLocale } from "../../i18n/init";
import { apiClient, useAuthStore } from "../../store/authStore";
import { recordSignOut, startVisit } from "../../store/signOutMarker";
import { loginTextKeys } from "./loginText";

interface SessionExpiredModalProps {
  locale: Locale;
  portalMode?: "all" | "student" | "parent" | "teacher";
  resetKey?: string | number;
  onSignedOut?: (previousUserId: string | null) => void;
}

export function SessionExpiredModal({
  locale,
  portalMode = "all",
  resetKey,
  onSignedOut,
}: SessionExpiredModalProps) {
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const user = useAuthStore((s) => s.user);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const identifierInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const lastOutsideFocusRef = useRef<HTMLElement | null>(null);
  const lastAnswerFieldRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);
  const wasOpenRef = useRef(false);

  // Continuously track page focus BEFORE the modal ever mounts so auto-focusing
  // the dialog input or submit-button disabling can never erase the real field.
  useEffect(() => {
    if (sessionExpired) return;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target === document.body || target === document.documentElement) return;
      if (dialogRef.current?.contains(target)) return;
      lastOutsideFocusRef.current = target;
      if (target.matches('main input[id^="ans-"], main textarea')) {
        lastAnswerFieldRef.current = target;
      }
    };
    document.addEventListener("focusin", handleFocusIn, true);
    return () => document.removeEventListener("focusin", handleFocusIn, true);
  }, [sessionExpired]);

  useLayoutEffect(() => {
    if (sessionExpired && !wasOpenRef.current) {
      wasOpenRef.current = true;
      shouldRestoreFocusRef.current = false;
      const active = document.activeElement;
      const isOutsideActive =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !dialogRef.current?.contains(active);
      if (isOutsideActive) {
        previousFocusRef.current = active;
      } else if (lastAnswerFieldRef.current?.isConnected) {
        previousFocusRef.current = lastAnswerFieldRef.current;
      } else if (lastOutsideFocusRef.current?.isConnected) {
        previousFocusRef.current = lastOutsideFocusRef.current;
      } else {
        previousFocusRef.current = null;
      }
      identifierInputRef.current?.focus();
    } else if (!sessionExpired && wasOpenRef.current) {
      wasOpenRef.current = false;
      if (shouldRestoreFocusRef.current) {
        shouldRestoreFocusRef.current = false;
        const target = previousFocusRef.current;
        const answerBackup = lastAnswerFieldRef.current;
        previousFocusRef.current = null;
        requestAnimationFrame(() => {
          const canFocus = (el: HTMLElement | null): el is HTMLElement =>
            el !== null &&
            el.isConnected &&
            !(el as HTMLButtonElement | HTMLInputElement).disabled;
          if (canFocus(target)) {
            target.focus();
            return;
          }
          if (canFocus(answerBackup)) {
            answerBackup.focus();
            return;
          }
          const fallback = document.querySelector<HTMLElement>(
            'main input[id^="ans-"]:not(:disabled), main button[type="submit"]:not(:disabled)'
          );
          fallback?.focus();
        });
      } else {
        previousFocusRef.current = null;
      }
    }
  }, [sessionExpired]);

  if (!sessionExpired) {
    return null;
  }

  return (
    <SessionExpiredModalDialog
      key={`${user?.id ?? "guest"}-${resetKey ?? 0}`}
      locale={locale}
      portalMode={portalMode}
      onSignedOut={onSignedOut}
      dialogRef={dialogRef}
      identifierInputRef={identifierInputRef}
      shouldRestoreFocusRef={shouldRestoreFocusRef}
    />
  );
}

function SessionExpiredModalDialog({
  locale,
  portalMode,
  onSignedOut,
  dialogRef,
  identifierInputRef,
  shouldRestoreFocusRef,
}: {
  locale: Locale;
  portalMode: "all" | "student" | "parent" | "teacher";
  onSignedOut?: (previousUserId: string | null) => void;
  dialogRef: RefObject<HTMLDivElement | null>;
  identifierInputRef: RefObject<HTMLInputElement | null>;
  shouldRestoreFocusRef: RefObject<boolean>;
}) {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const clearPasswordField = useCallback((sync = false, clearId = false) => {
    if (passwordInputRef.current) {
      passwordInputRef.current.value = "";
      passwordInputRef.current.type = "password";
    }
    if (sync) {
      flushSync(() => {
        if (clearId) setIdentifier("");
        setPassword("");
        setShowPassword(false);
      });
    } else {
      if (clearId) setIdentifier("");
      setPassword("");
      setShowPassword(false);
    }
  }, []);

  useEffect(() => {
    const input = passwordInputRef.current;
    const onPageHide = () => {
      clearPasswordField();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearPasswordField();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      if (input) {
        input.value = "";
        input.type = "password";
      }
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [clearPasswordField]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'input:not(:disabled), button:not(:disabled), a[href], select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute("aria-hidden") && el.offsetParent !== null);
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [dialogRef]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const previousUserId = user?.id ?? null;
      const res = await apiClient.login(identifier.trim(), password);
      if (
        !mountedRef.current ||
        (useAuthStore.getState().user?.id ?? null) !== previousUserId
      ) {
        // The delayed login response already set fresh HttpOnly cookies in the browser;
        // immediately revoke them so a reload cannot restore the discarded account.
        void apiClient.logout().catch(() => {});
        return;
      }
      const isDifferentAccount = previousUserId !== null && res.user.id !== previousUserId;
      shouldRestoreFocusRef.current = !isDifferentAccount;
      clearPasswordField(true, true);
      // The other tabs may still show pages of the person whose session ended.
      if (isDifferentAccount) recordSignOut();
      startVisit();
      setUser(res.user);

      if (isDifferentAccount) {
        onSignedOut?.(previousUserId);
        // Different account signed in on a shared device: switch to the new user's home portal
        // when running combined web, or stay on this isolated portal's home so PortalRoleGate
        // handles mismatched roles cleanly without 404ing or leaving the teacher host.
        const targetLocale = res.user.preferredLocale ?? locale;
        await setAppLocale(targetLocale);
        if (portalMode === "student") {
          void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale } });
        } else if (portalMode === "parent") {
          void navigate({ to: "/$locale/parent", params: { locale: targetLocale } });
        } else if (portalMode === "teacher") {
          void navigate({ to: "/$locale/teacher", params: { locale: targetLocale } });
        } else if (res.user.role === "PARENT") {
          void navigate({ to: "/$locale/parent", params: { locale: targetLocale } });
        } else if (res.user.role === "TEACHER" || res.user.role === "SCHOOL_ADMIN") {
          void navigate({ to: "/$locale/teacher", params: { locale: targetLocale } });
        } else if (res.user.role === "ADMIN" || res.user.role === "CONTENT_EDITOR") {
          if (!navigateToAdminPortal(targetLocale, { replace: true })) {
            void navigate({ to: "/$locale/admin", params: { locale: targetLocale } });
          }
        } else {
          void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale } });
        }
      } else {
        // Same account (or fresh sign-in from an error state): keep current page & unsaved
        // drafts intact, and only retry queries that failed while unauthenticated.
        void queryClient.refetchQueries({
          predicate: (query) => query.state.status === "error",
        });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setErrorMsg(t(loginTextKeys(portalMode, "errorInvalidCredentials")));
      } else {
        setErrorMsg(t(loginTextKeys(portalMode, "errorGeneric")));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoToLogin() {
    if (submitting || loggingOut) return;
    setErrorMsg(null);
    clearPasswordField(true);
    setLoggingOut(true);
    shouldRestoreFocusRef.current = false;
    const previousUserId = useAuthStore.getState().user?.id ?? null;
    try {
      const ok = await logout();
      if (ok) {
        onSignedOut?.(previousUserId);
        void navigate({ to: "/$locale/login", params: { locale } });
      } else {
        setErrorMsg(t("auth:errorLogoutFailed"));
      }
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <GalaxyCard className="w-full max-w-md space-y-4 p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="session-expired-title" className="text-xl font-extrabold text-white">
              {t("auth:sessionExpiredTitle")}
            </h2>
            <p className="mt-1 text-sm text-slate-300">{t(loginTextKeys(portalMode, "sessionExpiredBody"))}</p>
            {user?.displayName ? (
              <p className="mt-1 text-xs font-semibold text-cyan-200">
                {t(loginTextKeys(portalMode, "sessionExpiredCurrentAccount"), { name: user.displayName })}
              </p>
            ) : null}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="relogin-identifier"
              className="block text-sm font-semibold text-slate-200"
            >
              {t(loginTextKeys(portalMode, "loginIdLabel"))}
            </label>
            <input
              ref={identifierInputRef}
              id="relogin-identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={t(loginTextKeys(portalMode, "loginIdPlaceholder"))}
              className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="relogin-password"
              className="block text-sm font-semibold text-slate-200"
            >
              {t("auth:passwordLabel")}
            </label>
            <div className="relative mt-1.5">
              <input
                ref={passwordInputRef}
                id="relogin-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={t("auth:passwordPlaceholder")}
                className="min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 pr-14 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? t("auth:hidePassword") : t("auth:showPassword")}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1.5 top-1/2 flex min-h-10 min-w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <p
              role="alert"
              className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm font-semibold text-rose-200"
            >
              {errorMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <GalaxyButton
              type="button"
              variant="secondary"
              disabled={submitting || loggingOut}
              onClick={handleGoToLogin}
            >
              {loggingOut ? t("auth:loggingOut") : t("auth:sessionExpiredGoToLogin")}
            </GalaxyButton>
            <GalaxyButton type="submit" disabled={submitting || loggingOut}>
              {submitting ? t(loginTextKeys(portalMode, "signingIn")) : t("auth:sessionExpiredSubmit")}
            </GalaxyButton>
          </div>
        </form>
      </GalaxyCard>
    </div>
  );
}
