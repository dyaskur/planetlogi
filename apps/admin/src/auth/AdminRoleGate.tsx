import { useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Globe, Lock, ShieldAlert } from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { ApiError } from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import { AdminShell } from "../app/AdminShell";
import { ADMIN_APP_NAMESPACE } from "../i18n/adminAppI18n";
import { setAppLocale } from "../i18n/init";
import { accountScope, apiClient, canAccessAdminCms, useAuthStore } from "./authStore";

function AuthLocaleToggle({ locale }: { locale: Locale }) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale", params: { locale: nextLocale } });
  }

  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => void handleLocaleToggle()}
        className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-400/30 bg-[#131B3A] px-3.5 text-sm font-semibold text-cyan-200 hover:bg-[#1E2A55] cursor-pointer"
      >
        <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{locale === "en" ? t("language.id") : t("language.en")}</span>
      </button>
    </div>
  );
}

export function AdminRoleGate({ locale, children }: { locale: Locale; children: ReactNode }) {
  const { t } = useTranslation([ADMIN_APP_NAMESPACE, "auth", "common"]);
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrationError = useAuthStore((s) => s.hydrationError);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const logoutError = useAuthStore((s) => s.logoutError);
  const hydrate = useAuthStore((s) => s.hydrate);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorKey, setErrorKey] = useState<
    "auth:errorInvalidCredentials" | "auth:errorGeneric" | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleSwitchAccount() {
    if (submitting || loggingOut) return;
    setErrorKey(null);
    setPassword("");
    setShowPassword(false);
    setLoggingOut(true);
    try {
      const ok = await logout();
      if (ok) {
        setIdentifier("");
        void navigate({ to: "/$locale/login", params: { locale }, replace: true });
      }
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleRelogin(e: FormEvent) {
    e.preventDefault();
    setErrorKey(null);
    setSubmitting(true);
    try {
      const res = await apiClient.login(identifier.trim(), password);
      setIdentifier("");
      setPassword("");
      setShowPassword(false);
      setUser(res.user);
    } catch (err) {
      setPassword("");
      if (err instanceof ApiError && err.status === 401) {
        setErrorKey("auth:errorInvalidCredentials");
      } else {
        setErrorKey("auth:errorGeneric");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!hydrated && hydrationError) {
    return (
      <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-xl space-y-4">
          <AuthLocaleToggle locale={locale} />
          <GalaxyCard className="space-y-4 p-6">
            <p role="alert" className="text-sm font-semibold text-rose-200">
              {t("admin-app:hydrationError")}
            </p>
            <GalaxyButton type="button" onClick={() => void hydrate()} className="min-h-11">
              {t("admin-app:retryHydration")}
            </GalaxyButton>
          </GalaxyCard>
        </div>
      </div>
    );
  }

  if (!hydrated) {
    return (
      <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex items-center justify-center px-4 py-6">
        <p role="status" className="text-sm font-semibold text-slate-200">
          {t("admin-app:loadingSession")}
        </p>
      </div>
    );
  }

  if (sessionExpired) {
    // Unmount all protected content immediately so stale tickets or temp passwords never linger in DOM.
    return (
      <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-md space-y-4">
          <AuthLocaleToggle locale={locale} />
          <GalaxyCard className="space-y-4 p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="text-xl font-extrabold text-white">
                  {t("admin-app:sessionExpiredTitle")}
                </h1>
                <p className="mt-1 text-sm text-slate-300">{t("admin-app:sessionExpiredBody")}</p>
              </div>
            </div>

            <form onSubmit={(e) => void handleRelogin(e)} className="space-y-3.5">
              <div>
                <label
                  htmlFor="admin-relogin-identifier"
                  className="block text-sm font-semibold text-slate-200"
                >
                  {t("admin-app:identifierLabel")}
                </label>
                <input
                  id="admin-relogin-identifier"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (errorKey) setErrorKey(null);
                  }}
                  placeholder={t("admin-app:identifierPlaceholder")}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-relogin-password"
                  className="block text-sm font-semibold text-slate-200"
                >
                  {t("admin-app:passwordLabel")}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="admin-relogin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorKey) setErrorKey(null);
                    }}
                    placeholder={t("admin-app:passwordPlaceholder")}
                    className="min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 pr-14 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? t("auth:hidePassword") : t("auth:showPassword")}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {errorKey ? (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm font-semibold text-rose-200"
                >
                  {t(errorKey)}
                </p>
              ) : null}

              {logoutError ? (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm font-semibold text-rose-200"
                >
                  {t("auth:errorLogoutFailed")}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <GalaxyButton
                  type="button"
                  variant="secondary"
                  disabled={submitting || loggingOut}
                  onClick={() => void handleSwitchAccount()}
                  className="min-h-11"
                >
                  {loggingOut
                    ? t("admin-app:signingOut")
                    : logoutError
                      ? t("auth:retryLogout")
                      : t("admin-app:switchAccountBtn")}
                </GalaxyButton>
                <GalaxyButton
                  type="submit"
                  disabled={submitting || loggingOut}
                  className="min-h-11"
                >
                  {submitting ? t("admin-app:signingIn") : t("admin-app:reloginSubmit")}
                </GalaxyButton>
              </div>
            </form>
          </GalaxyCard>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/$locale/login" params={{ locale }} replace />;
  }

  if (!canAccessAdminCms(user)) {
    const roleLabel = t(`admin-app:roleLabels.${user.role}`);
    const requiredRoles = `${t("admin-app:roleLabels.ADMIN")} / ${t("admin-app:roleLabels.CONTENT_EDITOR")}`;
    return (
      <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-lg space-y-4">
          <AuthLocaleToggle locale={locale} />
          <GalaxyCard className="min-w-0 space-y-4 p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h1 className="text-xl font-extrabold text-white">
                  {t("admin-app:accessDeniedTitle")}
                </h1>
                <p className="text-sm text-slate-300">{t("admin-app:accessDeniedBody")}</p>
              </div>
            </div>

            <div className="min-w-0 space-y-1 rounded-xl border border-indigo-400/20 bg-[#131B3A]/70 px-3.5 py-3 text-sm">
              <p className="min-w-0 font-semibold text-white [overflow-wrap:anywhere]">
                {t("admin-app:accessDeniedSignedInAs", { name: user.displayName, role: roleLabel })}
              </p>
              <p className="min-w-0 text-xs text-slate-300 [overflow-wrap:anywhere]">
                {t("admin-app:accessDeniedRequiredRoles", { roles: requiredRoles })}
              </p>
            </div>

            {logoutError ? (
              <p
                role="alert"
                className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm font-semibold text-rose-200"
              >
                {t("auth:errorLogoutFailed")}
              </p>
            ) : null}

            <GalaxyButton
              type="button"
              disabled={loggingOut}
              onClick={() => void handleSwitchAccount()}
              className="min-h-11"
            >
              {loggingOut
                ? t("admin-app:signingOut")
                : logoutError
                  ? t("auth:retryLogout")
                  : t("admin-app:signOutSwitchBtn")}
            </GalaxyButton>
          </GalaxyCard>
        </div>
      </div>
    );
  }

  return (
    <AdminShell locale={locale}>
      <div key={accountScope(user)}>{children}</div>
    </AdminShell>
  );
}
