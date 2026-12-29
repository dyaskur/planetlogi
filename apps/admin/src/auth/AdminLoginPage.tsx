import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Globe, ShieldCheck } from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { ApiError } from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import { ADMIN_APP_NAMESPACE } from "../i18n/adminAppI18n";
import { setAppLocale } from "../i18n/init";
import { apiClient, useAuthStore } from "./authStore";

export function AdminLoginPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation([ADMIN_APP_NAMESPACE, "auth", "common"]);
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrationError = useAuthStore((s) => s.hydrationError);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const hydrate = useAuthStore((s) => s.hydrate);
  const setUser = useAuthStore((s) => s.setUser);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorKey, setErrorKey] = useState<
    "auth:errorInvalidCredentials" | "auth:errorGeneric" | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  if (hydrated && user && !sessionExpired && !submitting) {
    return <Navigate to="/$locale" params={{ locale }} replace />;
  }

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale/login", params: { locale: nextLocale } });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorKey(null);
    setSubmitting(true);
    try {
      const res = await apiClient.login(identifier.trim(), password);
      setPassword("");
      setShowPassword(false);
      setUser(res.user);
      void navigate({ to: "/$locale", params: { locale }, replace: true });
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

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
            <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {t("admin-app:appTitle")}
            </p>
            <p className="truncate text-xs text-slate-300">{t("admin-app:appSubtitle")}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleLocaleToggle()}
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-indigo-400/30 bg-[#131B3A] px-3.5 text-sm font-semibold text-cyan-200 hover:bg-[#1E2A55] cursor-pointer"
        >
          <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{locale === "en" ? t("common:language.id") : t("common:language.en")}</span>
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-6 sm:px-6">
        {!hydrated && hydrationError ? (
          <GalaxyCard className="w-full max-w-md space-y-4 p-6">
            <p role="alert" className="text-sm font-semibold text-rose-200">
              {t("admin-app:hydrationError")}
            </p>
            <GalaxyButton type="button" onClick={() => void hydrate()} className="min-h-11">
              {t("admin-app:retryHydration")}
            </GalaxyButton>
          </GalaxyCard>
        ) : !hydrated ? (
          <p role="status" className="text-sm font-semibold text-slate-200">
            {t("admin-app:loadingSession")}
          </p>
        ) : (
        <GalaxyCard className="w-full max-w-md space-y-5 p-6 sm:p-8">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold text-white">{t("admin-app:loginTitle")}</h1>
            <p className="text-sm text-slate-300">{t("admin-app:loginSubtitle")}</p>
          </div>

          {sessionExpired ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2.5 text-sm font-semibold text-amber-200"
            >
              {t("admin-app:sessionExpiredNotice")}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="admin-identifier" className="block text-sm font-semibold text-slate-200">
                {t("admin-app:identifierLabel")}
              </label>
              <input
                id="admin-identifier"
                type="text"
                autoComplete="username"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={t("admin-app:identifierPlaceholder")}
                className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-sm font-semibold text-slate-200">
                {t("admin-app:passwordLabel")}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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

            <GalaxyButton type="submit" disabled={submitting} className="w-full min-h-12">
              {submitting ? t("admin-app:signingIn") : t("admin-app:submitLogin")}
            </GalaxyButton>
          </form>

          <p className="rounded-xl border border-indigo-400/20 bg-[#131B3A]/70 px-3.5 py-2.5 text-xs text-slate-300">
            {t("admin-app:staffAccessNotice")}
          </p>
        </GalaxyCard>
        )}
      </main>
    </div>
  );
}
