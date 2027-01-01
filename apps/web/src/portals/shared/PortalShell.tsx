import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Globe, Menu, Rocket, WifiOff, X } from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton, galaxyButtonClass } from "@planetlogi/ui";
import { setAppLocale } from "../../i18n/init";
import { useAuthStore } from "../../store/authStore";
import { ThemeSwitcher } from "../../components/theme/ThemeSwitcher";

/** The most menu links that fit in one row with the portal name and the buttons. */
const MAX_INLINE_LINKS = 5;

export interface PortalNavItem {
  key: string;
  label: string;
  to:
    | "/$locale/landing"
    | "/$locale/pricing"
    | "/$locale/help"
    | "/$locale/help/tickets"
    | "/$locale/whats-new"
    | "/$locale/leaderboard"
    | "/$locale/portals"
    | "/$locale/parent"
    | "/$locale/assignments"
    | "/$locale/profile-settings"
    | "/$locale/profile-settings/subscription"
    | "/$locale/teacher";
}

export interface PortalExternalLink {
  key: string;
  label: string;
  href: string;
}

export function PortalShell({
  locale,
  badgeLabel,
  brandTitle,
  homeTo,
  navItems,
  externalLinks = [],
  headerActions = null,
  mobileMenuActions = null,
  showAuthControls = true,
  sessionExpiredModal = null,
  onSignedOut,
  children,
}: {
  locale: Locale;
  badgeLabel: string;
  brandTitle: string;
  homeTo: "/$locale/landing" | "/$locale/parent" | "/$locale/teacher";
  navItems: readonly PortalNavItem[];
  externalLinks?: readonly PortalExternalLink[];
  headerActions?: ReactNode;
  mobileMenuActions?: ReactNode;
  showAuthControls?: boolean;
  sessionExpiredModal?: ReactNode;
  onSignedOut?: (previousUserId: string | null) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation(["portals", "common", "auth"]);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, hydrated, hydrationError, sessionExpired, logoutError, logout, clearLogoutError } = useAuthStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const nextLocale: Locale = locale === "en" ? "id" : "en";
  const nextLocaleName = locale === "en" ? t("common:language.id") : t("common:language.en");
  const focusRing =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]";

  async function handleLocaleSwitch() {
    await setAppLocale(nextLocale);
    const splat = pathname.replace(/^\/(?:en|id)(?:\/|$)/, "");
    if (splat) {
      void navigate({ to: "/$locale/$", params: { locale: nextLocale, _splat: splat } });
    } else {
      void navigate({ to: homeTo, params: { locale: nextLocale } });
    }
    setMenuOpen(false);
  }

  async function handleLogout() {
    const previousUserId = user?.id ?? null;
    setLoggingOut(true);
    clearLogoutError();
    try {
      const ok = await logout();
      if (ok) {
        onSignedOut?.(previousUserId);
        setMenuOpen(false);
        void navigate({ to: "/$locale/login", params: { locale } });
      }
    } finally {
      setLoggingOut(false);
    }
  }

  // A long menu gets its own row on wide screens. Next to it, the portal name and the buttons would not fit.
  const navBelow = navItems.length + externalLinks.length > MAX_INLINE_LINKS;
  const desktopNav = (
    <nav
      aria-label={t("common:nav.primaryNav")}
      className={`hidden items-center gap-1 lg:flex ${navBelow ? "mx-auto max-w-6xl flex-wrap px-4 pb-2" : ""}`}
    >
      {navItems.map((item) => {
        const resolved = item.to.replace("$locale", locale);
        const active = pathname === resolved;
        return (
          <Link
            key={item.key}
            to={item.to as "/$locale/landing"}
            params={{ locale }}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition ${focusRing} ${
              active
                ? "bg-[#6366F1]/40 text-white"
                : "text-slate-200 hover:bg-white/10"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
      {externalLinks.map((ext) => (
        <a
          key={ext.key}
          href={ext.href}
          className={`flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm font-semibold text-emerald-200 hover:bg-white/10 ${focusRing}`}
        >
          {ext.label}
        </a>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      <header className="sticky top-0 z-40 border-b border-indigo-400/20 bg-[#131B3A]/95 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to={homeTo}
              params={{ locale }}
              className={`flex min-h-11 min-w-0 shrink items-center gap-1.5 rounded-xl px-1 text-sm font-extrabold sm:gap-2 sm:px-1.5 sm:text-base tracking-tight text-white hover:bg-white/5 ${focusRing}`}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl planetlogi-keep-white"
                style={{
                  background: "linear-gradient(135deg, var(--pl-logo-from, #22D3EE), var(--pl-logo-to, #6366F1))",
                }}
              >
                <Rocket className="h-4 w-4 text-white" aria-hidden="true" />
              </span>
              <span className="truncate">{brandTitle}</span>
            </Link>
            <span className="hidden rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-cyan-200 lg:inline-block">
              {badgeLabel}
            </span>
          </div>

          {navBelow ? null : desktopNav}

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeSwitcher variant="popover" />
            <button
              type="button"
              onClick={() => void handleLocaleSwitch()}
              aria-label={t("common:language.switchTo", {
                code: locale.toUpperCase(),
                lang: nextLocaleName,
              })}
              className={`flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-indigo-400/25 px-2.5 text-xs font-bold uppercase text-cyan-200 hover:bg-white/10 cursor-pointer ${focusRing}`}
            >
              <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locale.toUpperCase()}</span>
            </button>

            {headerActions}

            {showAuthControls ? (
              user ? (
                // The button's own display style beats "hidden", so the wrapper hides it. Phones have it in the menu.
                <span className="hidden sm:inline-flex">
                  <GalaxyButton
                    type="button"
                    variant="secondary"
                    size="md"
                    disabled={loggingOut}
                    onClick={() => void handleLogout()}
                    className="min-h-11"
                  >
                    {loggingOut ? t("auth:loggingOut") : t("portals:portalShell.signOut")}
                  </GalaxyButton>
                </span>
              ) : hydrated || hydrationError ? (
                <Link
                  to="/$locale/login"
                  params={{ locale }}
                  className={galaxyButtonClass("primary", "md", "hidden sm:inline-flex min-h-11")}
                >
                  {t("portals:portalShell.signIn")}
                </Link>
              ) : null
            ) : null}

            <button
              type="button"
              aria-expanded={menuOpen}
              aria-label={
                menuOpen
                  ? t("portals:portalShell.closeMenu")
                  : t("portals:portalShell.openMenu")
              }
              onClick={() => setMenuOpen((prev) => !prev)}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-indigo-400/25 text-slate-200 hover:bg-white/10 lg:hidden cursor-pointer ${focusRing}`}
            >
              {menuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {navBelow ? desktopNav : null}

        {menuOpen ? (
          <div className="border-t border-indigo-400/20 bg-[#131B3A] px-3 py-3 lg:hidden">
            <div className="mx-auto flex max-w-6xl flex-col gap-1">
              {navItems.map((item) => {
                const resolved = item.to.replace("$locale", locale);
                const active = pathname === resolved;
                return (
                  <Link
                    key={item.key}
                    to={item.to as "/$locale/landing"}
                    params={{ locale }}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                    className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ${focusRing} ${
                      active
                        ? "bg-[#6366F1]/40 text-white"
                        : "text-slate-100 hover:bg-white/10"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              {externalLinks.map((ext) => (
                <a
                  key={ext.key}
                  href={ext.href}
                  onClick={() => setMenuOpen(false)}
                  className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-emerald-200 hover:bg-white/10 ${focusRing}`}
                >
                  {ext.label}
                </a>
              ))}
              {mobileMenuActions ? (
                <div onClick={() => setMenuOpen(false)}>{mobileMenuActions}</div>
              ) : null}
              {showAuthControls ? (
                user ? (
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={() => void handleLogout()}
                    className={`flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer ${focusRing}`}
                  >
                    {loggingOut ? t("auth:loggingOut") : t("portals:portalShell.signOut")}
                  </button>
                ) : (
                  <Link
                    to="/$locale/login"
                    params={{ locale }}
                    onClick={() => setMenuOpen(false)}
                    className={`flex min-h-11 items-center rounded-xl bg-[#6366F1] px-3 text-sm font-bold text-white hover:bg-[#4F46E5] ${focusRing}`}
                  >
                    {t("portals:portalShell.signIn")}
                  </Link>
                )
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      {logoutError && !sessionExpired ? (
        <div
          role="alert"
          className="border-b border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-sm text-rose-100"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-3">
            <span className="font-semibold">{t("auth:errorLogoutFailed")}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                className="min-h-11 rounded-xl border border-rose-300/40 bg-rose-500/30 px-3.5 text-xs font-bold text-white hover:bg-rose-500/45 disabled:opacity-60 cursor-pointer"
              >
                {loggingOut ? t("auth:loggingOut") : t("auth:retryLogout")}
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={clearLogoutError}
                className="min-h-11 rounded-xl px-3 text-xs font-semibold text-rose-200 hover:bg-white/10 disabled:opacity-60 cursor-pointer"
              >
                {t("common:common.close")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isOffline ? (
        <div
          role="status"
          className="border-b border-amber-400/35 bg-amber-500/15 px-4 py-2 text-center text-xs font-semibold text-amber-100"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("portals:portalShell.offlineNotice")}</span>
          </span>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-4">{children}</main>
      {sessionExpiredModal}
    </div>
  );
}
