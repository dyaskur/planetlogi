import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, ShieldAlert, WifiOff } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { buildAdminPortalUrl, navigateToAdminPortal } from "../../../config/adminUrl";

export interface AdminPortalRedirectPageProps {
  locale: Locale;
  redirectTo?: (url: string) => void;
  adminUrlOverride?: string | null;
  isOfflineOverride?: boolean;
}

export function AdminPortalRedirectPage({
  locale,
  redirectTo,
  adminUrlOverride,
  isOfflineOverride,
}: AdminPortalRedirectPageProps) {
  const { t } = useTranslation("common");
  const adminUrl =
    adminUrlOverride !== undefined ? adminUrlOverride : buildAdminPortalUrl(locale);
  const [browserOffline, setBrowserOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false
  );

  useEffect(() => {
    if (isOfflineOverride !== undefined || typeof window === "undefined") return;
    const handleOffline = () => setBrowserOffline(true);
    const handleOnline = () => setBrowserOffline(false);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [isOfflineOverride]);

  const isOffline = isOfflineOverride ?? browserOffline;

  useEffect(() => {
    if (!adminUrl || isOffline) return;
    if (redirectTo) {
      redirectTo(adminUrl);
      return;
    }
    if (adminUrlOverride !== undefined) {
      if (typeof window !== "undefined") {
        window.location.replace(adminUrl);
      }
      return;
    }
    navigateToAdminPortal(locale, { replace: true });
  }, [adminUrl, adminUrlOverride, isOffline, locale, redirectTo]);

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex items-center justify-center px-4 py-8">
      <GalaxyCard
        data-testid="admin-portal-redirect"
        className="w-full max-w-lg min-w-0 space-y-5 p-6 sm:p-8 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
          {isOffline ? (
            <WifiOff className="h-6 w-6" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-cyan-300">
            {t("adminRedirect.badge")}
          </p>
          <h1 className="text-2xl font-extrabold text-white break-words">
            {t("adminRedirect.title")}
          </h1>
          <p className="text-sm text-slate-300 break-words">{t("adminRedirect.body")}</p>
        </div>

        {!adminUrl ? (
          <p
            role="alert"
            className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 break-words"
          >
            {t("adminRedirect.unavailable")}
          </p>
        ) : isOffline ? (
          <p
            role="status"
            className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100 break-words"
          >
            {t("adminRedirect.offlineNotice")}
          </p>
        ) : (
          <p role="status" className="text-sm text-cyan-200">
            {t("adminRedirect.redirecting")}
          </p>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
          {adminUrl ? (
            <a
              href={adminUrl}
              className={galaxyButtonClass("primary", "md", "min-h-11 gap-2 justify-center")}
            >
              <span>{t("adminRedirect.openButton")}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          ) : null}
          <Link
            to="/$locale"
            params={{ locale }}
            className={galaxyButtonClass("secondary", "md", "min-h-11 justify-center")}
          >
            {t("adminRedirect.backHome")}
          </Link>
        </div>
      </GalaxyCard>
    </div>
  );
}
