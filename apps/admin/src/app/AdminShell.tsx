import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Globe, LogOut, ShieldCheck } from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { useAuthStore } from "../auth/authStore";
import { ADMIN_APP_NAMESPACE } from "../i18n/adminAppI18n";
import { setAppLocale } from "../i18n/init";

export function AdminShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const { t } = useTranslation([ADMIN_APP_NAMESPACE, "auth", "common"]);
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const logoutError = useAuthStore((s) => s.logoutError);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale", params: { locale: nextLocale } });
  }

  async function handleSignOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const ok = await logout();
      if (ok) {
        void navigate({ to: "/$locale/login", params: { locale }, replace: true });
      }
    } finally {
      setLoggingOut(false);
    }
  }

  const roleLabel = user ? t(`admin-app:roleLabels.${user.role}`) : "";

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      <header className="border-b border-indigo-400/20 bg-[#0B1026]/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 max-w-full items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
              <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-extrabold tracking-tight text-white sm:text-lg">
                {t("admin-app:appTitle")}
              </p>
              {user ? (
                <p className="truncate text-xs text-slate-300">
                  {t("admin-app:signedInAs", { name: user.displayName })} •{" "}
                  <span className="font-semibold text-cyan-200">{roleLabel}</span>
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleLocaleToggle()}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-400/30 bg-[#131B3A] px-3.5 text-sm font-semibold text-cyan-200 hover:bg-[#1E2A55] cursor-pointer"
            >
              <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locale === "en" ? t("common:language.id") : t("common:language.en")}</span>
            </button>

            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleSignOut()}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 text-sm font-semibold text-rose-100 hover:bg-rose-500/25 disabled:opacity-60 cursor-pointer"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loggingOut ? t("admin-app:signingOut") : t("admin-app:signOut")}</span>
            </button>
          </div>
        </div>

        {logoutError ? (
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 pb-3 sm:px-6">
            <p
              role="alert"
              className="flex-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-sm font-semibold text-rose-200"
            >
              {t("auth:errorLogoutFailed")}
            </p>
            <GalaxyButton
              type="button"
              variant="secondary"
              disabled={loggingOut}
              onClick={() => void handleSignOut()}
              className="min-h-11"
            >
              {t("auth:retryLogout")}
            </GalaxyButton>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
