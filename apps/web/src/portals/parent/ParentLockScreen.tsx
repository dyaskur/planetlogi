import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Lock, LogOut } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { buildCurrentStudentUrl } from "../../config/portalUrls";
import { useAuthStore } from "../../store/authStore";
import {
  broadcastParentSignedOut,
  clearParentSensitiveDomAndCaches,
  unlockParentWithPassword,
  type ParentLockReason,
} from "./parentLock";

function getReasonKey(reason: ParentLockReason | null): string {
  switch (reason) {
    case "inactivity":
      return "portals:parentLock.inactivityNotice";
    case "reauth":
    case "server":
      return "portals:parentLock.reauthNotice";
    case "manual":
    default:
      return "portals:parentLock.manualNotice";
  }
}

export function ParentLockScreen({
  locale,
  reason,
}: {
  locale: Locale;
  reason: ParentLockReason | null;
}) {
  const { t } = useTranslation(["portals", "auth", "common"]);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const hydrate = useAuthStore((s) => s.hydrate);
  const studentLoginUrl = buildCurrentStudentUrl(locale, "login");

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const clearPasswordField = useCallback((sync = false) => {
    if (passwordInputRef.current) {
      passwordInputRef.current.value = "";
      passwordInputRef.current.type = "password";
    }
    if (sync) {
      flushSync(() => {
        setPassword("");
        setShowPassword(false);
      });
    } else {
      setPassword("");
      setShowPassword(false);
    }
  }, []);

  useEffect(() => {
    const input = passwordInputRef.current;
    const onPageHide = () => clearPasswordField();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) clearPasswordField();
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

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await unlockParentWithPassword(password);
      clearPasswordField(true);
      if (result.applied) {
        void hydrate();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.sessionExpired) {
          clearPasswordField(true);
          return;
        }
        if (err.status === 429) {
          setErrorMsg(t("portals:parentLock.errorRateLimited"));
        } else if (err.status === 401) {
          setErrorMsg(t("portals:parentLock.errorInvalidPassword"));
        } else {
          setErrorMsg(t("portals:parentLock.errorGeneric"));
        }
      } else {
        setErrorMsg(t("portals:parentLock.errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    const previousUserId = useAuthStore.getState().user?.id ?? null;
    setLoggingOut(true);
    setLogoutFailed(false);
    clearPasswordField(true);
    clearParentSensitiveDomAndCaches();
    try {
      const ok = await logout();
      if (ok) {
        broadcastParentSignedOut(previousUserId);
        void navigate({ to: "/$locale/login", params: { locale } });
      } else {
        setLogoutFailed(true);
      }
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg py-8">
      <GalaxyCard className="space-y-5 border-amber-400/35 p-6 sm:p-8">
        <div className="space-y-2 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-extrabold text-white">{t("portals:parentLock.title")}</h1>
          <p className="text-sm text-slate-300">{t("portals:parentLock.subtitle")}</p>
          <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100">
            {t(getReasonKey(reason))}
          </p>
          {user?.displayName ? (
            <p className="text-xs font-semibold text-cyan-200">
              {t("auth:login.parent.sessionExpiredCurrentAccount", { name: user.displayName })}
            </p>
          ) : null}
        </div>

        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4">
          <div>
            <label
              htmlFor="parent-lock-password"
              className="block text-sm font-semibold text-slate-200"
            >
              {t("portals:parentLock.passwordLabel")}
            </label>
            <div className="relative mt-1.5">
              <input
                ref={passwordInputRef}
                id="parent-lock-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("portals:parentLock.passwordPlaceholder")}
                className="min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] pl-4 pr-24 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-cyan-300 hover:bg-white/10 cursor-pointer"
              >
                {showPassword ? (
                  <>
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                    <span>{t("auth:hidePassword")}</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>{t("auth:showPassword")}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <p
              role="alert"
              className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200"
            >
              {errorMsg}
            </p>
          ) : null}

          <GalaxyButton type="submit" size="lg" disabled={submitting} className="w-full min-h-12">
            {submitting
              ? t("portals:parentLock.unlocking")
              : t("portals:parentLock.unlockSubmit")}
          </GalaxyButton>
        </form>

        {logoutFailed ? (
          <p role="alert" className="text-xs font-semibold text-rose-300 text-center">
            {t("auth:errorLogoutFailed")}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-400/20 pt-4 text-xs">
          <Link
            to="/$locale/forgot-password"
            params={{ locale }}
            className="inline-flex min-h-11 items-center font-semibold text-cyan-300 hover:underline"
          >
            {t("portals:parentLock.forgotPasswordLink")}
          </Link>
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleSignOut()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{loggingOut ? t("auth:loggingOut") : t("portals:parentLock.signOutInstead")}</span>
          </button>
        </div>

        <div className="space-y-2 rounded-xl border border-indigo-400/20 bg-[#0B1026]/60 p-3 text-xs text-slate-300">
          <p>{t("portals:parentLock.policyNote")}</p>
          <p>{t("portals:parentLock.studentSeparateSignIn")}</p>
          {studentLoginUrl ? (
            <a
              href={studentLoginUrl}
              className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline"
            >
              {t("portals:parentLock.openStudentLogin")} →
            </a>
          ) : null}
        </div>
      </GalaxyCard>
    </div>
  );
}
