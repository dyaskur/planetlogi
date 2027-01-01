import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Bell,
  ChevronDown,
  Flame,
  Gift,
  Globe,
  Grid3x3,
  MoreVertical,
  Rocket,
  WifiOff,
} from "lucide-react";
import type { NotificationItem } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { buildAdminPortalUrl } from "../../config/adminUrl";
import { buildPortalUrl } from "../../config/portalUrls";
import { setAppLocale } from "../../i18n/init";
import { apiClient, useAuthStore } from "../../store/authStore";
import { confirmLocaleSwitch } from "../../store/navigationGuard";
import { SessionExpiredModal } from "../auth/SessionExpiredModal";
import { ThemeSwitcher } from "../theme/ThemeSwitcher";
import { NotificationList, knownNotifications } from "./NotificationList";

interface TopNavShellProps {
  locale: Locale;
  portalMode?: "all" | "student";
  children: ReactNode;
}

const LAUNCHER_APPS = [
  { key: "spaceAcademy", path: "academy", icon: "🚀" },
  { key: "starDuels", path: "star-duels", icon: "⚔️" },
  { key: "dailyOrbit", path: "daily-orbit", icon: "🪐" },
  { key: "sundayMeteor", path: "events", icon: "☄️" },
  { key: "astroQuiz", path: "astro-quiz", icon: "📝" },
  { key: "assignments", path: "assignments", icon: "📋" },
  { key: "brainGalaxy", path: "brain-galaxy", icon: "🧠" },
  { key: "planetStories", path: "stories", icon: "📖" },
  { key: "galaxyTraining", path: "training", icon: "🌌" },
  { key: "superNova", path: "super-nova", icon: "🌟" },
  { key: "starCrew", path: "star-crew", icon: "👥" },
  { key: "showcase", path: "showcase", icon: "🏆" },
] as const;

export function TopNavShell({ locale, portalMode = "all", children }: TopNavShellProps) {
  const { t } = useTranslation(["common", "social", "auth"]);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, hydrated, hydrationError, sessionExpired, logoutError, clearLogoutError, logout } = useAuthStore();
  const isStudent = user?.role === "STUDENT";
  const adminPortalUrl = buildAdminPortalUrl(locale);
  const parentPortalUrl = portalMode === "student" ? buildPortalUrl("parent", locale, "home") : null;
  const teacherPortalUrl = portalMode === "student" ? buildPortalUrl("teacher", locale, "home") : null;

  const [openMenu, setOpenMenu] = useState<
    "subject" | "notif" | "launcher" | "account" | "overflow" | null
  >(null);
  const menuTriggerRef = useRef<HTMLElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const bellButtonRef = useRef<HTMLButtonElement>(null);
  const mobileNotifRef = useRef<HTMLDivElement>(null);
  const notifOriginRef = useRef<"mobile" | "desktop" | null>(null);
  const [showBonusModal, setShowBonusModal] = useState(false);
  const [bonusToast, setBonusToast] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  const accountKey = user?.id ?? "guest";
  const notifQuery = useQuery({
    queryKey: ["shell-notifications", accountKey],
    queryFn: () => apiClient.getNotifications(),
    enabled: isStudent && !sessionExpired,
  });
  const markReadMut = useMutation({
    mutationFn: (vars: { ids: string[]; accountKey: string }) =>
      apiClient.markNotificationsRead(vars.ids),
    onMutate: async ({ ids, accountKey }) => {
      const queryKey = ["shell-notifications", accountKey];
      await qc.cancelQueries({ queryKey });
      const previous = qc.getQueryData<{ items: NotificationItem[] }>(queryKey);
      if (previous) {
        qc.setQueryData(queryKey, {
          items: previous.items.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)),
        });
      }
      return { queryKey, previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) qc.setQueryData(context.queryKey, context.previous);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["shell-notifications"] }),
  });
  // What a message was about can be over by the time the panel opens.
  const notifPanelOpen = openMenu === "notif";
  useEffect(() => {
    if (notifPanelOpen) void qc.invalidateQueries({ queryKey: ["shell-notifications"] });
  }, [notifPanelOpen, qc]);

  const bonusQuery = useQuery({
    queryKey: ["shell-bonus-gift", user?.id ?? "guest"],
    queryFn: () => apiClient.getBonusGift(),
    enabled: isStudent && !sessionExpired,
  });
  const claimBonusMut = useMutation({
    mutationFn: () => apiClient.claimBonusGift(),
    onSuccess: (status) => {
      qc.setQueryData(["shell-bonus-gift", user?.id ?? "guest"], status);
      setBonusToast(t("social:shell.bonusGiftSuccess", { ac: status.rewardAc }));
      void qc.invalidateQueries({ queryKey: ["shell-notifications"] });
    },
  });

  const notifications = knownNotifications(notifQuery.data?.items);
  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
  const unreadCount = unreadIds.length;
  const streakCount = user ? (user.currentStreak ?? 0) : 0;
  const nextLocale: Locale = locale === "en" ? "id" : "en";
  const nextLocaleName = locale === "en" ? t("language.id") : t("language.en");
  const focusRing =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]";

  const closeNotif = useCallback((restoreFocus: boolean) => {
    const origin = notifOriginRef.current;
    notifOriginRef.current = null;
    setOpenMenu(null);
    if (!restoreFocus) return;
    const preferred = origin === "mobile" ? moreButtonRef.current : bellButtonRef.current;
    const fallback = origin === "mobile" ? bellButtonRef.current : moreButtonRef.current;
    if (preferred && preferred.offsetParent !== null) {
      preferred.focus();
    } else if (fallback && fallback.offsetParent !== null) {
      fallback.focus();
    }
  }, []);

  const notifPanelContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">{t("nav.notifications")}</p>
        <div className="flex items-center gap-1">
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => markReadMut.mutate({ ids: unreadIds, accountKey })}
              className={`min-h-11 min-w-11 text-xs font-semibold text-cyan-300 hover:underline cursor-pointer ${focusRing}`}
            >
              {t("social:shell.markAllRead")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => closeNotif(true)}
            className={`min-h-11 min-w-11 rounded-xl px-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 cursor-pointer ${focusRing}`}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
      {notifications.length > 0 ? (
        <NotificationList
          items={notifications}
          locale={locale}
          onOpen={(n) => {
            if (!n.read) markReadMut.mutate({ ids: [n.id], accountKey });
            if (n.type === "BONUS_GIFT") {
              const target = notifOriginRef.current === "mobile" ? moreButtonRef.current : bellButtonRef.current;
              if (target) menuTriggerRef.current = target;
            }
            closeNotif(false);
          }}
          onOpenGift={() => {
            setBonusToast(null);
            setShowBonusModal(true);
          }}
        />
      ) : notifQuery.isLoading ? (
        <p role="status" className="text-sm text-slate-400">
          {t("common.loading")}
        </p>
      ) : notifQuery.isError ? (
        <div role="alert" className="text-sm text-slate-300">
          <p>{t("social:shell.notificationsError")}</p>
          <button
            type="button"
            onClick={() => void notifQuery.refetch()}
            className={`min-h-11 min-w-11 font-semibold text-cyan-300 hover:underline cursor-pointer ${focusRing}`}
          >
            {t("social:shell.notificationsRetry")}
          </button>
        </div>
      ) : (
        <p className="text-sm text-slate-400">{t("nav.noNotifications")}</p>
      )}
    </>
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showBonusModal) { setShowBonusModal(false); menuTriggerRef.current?.focus(); return; }
      if (openMenu === null) return;
      if (openMenu === "notif") {
        closeNotif(true);
        return;
      }
      setOpenMenu(null);
      menuTriggerRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openMenu, closeNotif, showBonusModal]);

  useEffect(() => {
    if (openMenu === "notif" && notifOriginRef.current === "mobile") {
      mobileNotifRef.current?.focus();
    }
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element) || target.closest("[data-menu-backdrop]")) return;
      if (target.closest(`[data-menu="${openMenu}"]`)) return;
      if (openMenu === "notif" && notifOriginRef.current === "mobile" && moreButtonRef.current?.contains(target)) return;
      setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [openMenu]);

  useEffect(() => {
    // Navigation must dismiss transient overlays, including browser history changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenMenu(null);
    setShowBonusModal(false);
  }, [pathname]);

  const primaryLinks = [
    { label: t("nav.home"), slug: "dashboard" },
    { label: t("nav.report"), slug: "report" },
    { label: t("nav.leaderboard"), slug: "leaderboard" },
    { label: t("nav.achievement"), slug: "achievement" },
    { label: t("nav.events"), slug: "events" },
  ] as const;

  async function handleLocaleSwitch(nextLocale: Locale) {
    if (!confirmLocaleSwitch()) return;
    await setAppLocale(nextLocale);
    setOpenMenu(null);
    const segments = pathname.split("/").filter(Boolean);
    const rest = segments.slice(1).join("/");
    if (!rest || rest === "dashboard") {
      void navigate({ to: "/$locale/dashboard", params: { locale: nextLocale } });
    } else if (rest === "login") {
      void navigate({ to: "/$locale/login", params: { locale: nextLocale } });
    } else if (rest === "academy") {
      void navigate({ to: "/$locale/academy", params: { locale: nextLocale }, search: true });
    } else if (rest === "whats-new") {
      void navigate({ to: "/$locale/whats-new", params: { locale: nextLocale }, hash: true });
    } else if (rest === "training") {
      void navigate({ to: "/$locale/training", params: { locale: nextLocale }, search: true });
    } else {
      void navigate({
        to: "/$locale/$",
        params: { locale: nextLocale, _splat: rest },
        search: true,
      });
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setOpenMenu(null);
    setLoggingOut(true);
    try {
      const ok = await logout();
      if (ok) {
        void navigate({ to: "/$locale/login", params: { locale } });
      }
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      {/* Persistent Responsive Top Navigation Bar (docs/02 §2.1) */}
      {openMenu ? <div data-menu-backdrop aria-hidden="true" className="fixed inset-0 z-40 sm:hidden" onClick={() => setOpenMenu(null)} /> : null}
      <header onClickCapture={(e) => {
        const button = (e.target as Element).closest<HTMLButtonElement>("button");
        if (!button) return;
        if (button !== bellButtonRef.current && button.closest('[data-menu="notif"]')) return;
        menuTriggerRef.current = button;
      }} className="sticky top-0 z-50 border-b border-indigo-400/20 bg-[#131B3A]/95 backdrop-blur">
        <div className="relative z-50 mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-1 sm:gap-2 px-2 sm:px-4 xl:px-5">
          {/* Left Cluster: Logo + Subject Switcher */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <Link
              to="/$locale/dashboard"
              params={{ locale }}
              className={`flex min-h-11 min-w-0 shrink items-center gap-1.5 sm:gap-2 rounded-xl px-1 sm:px-2 font-extrabold tracking-tight text-white hover:bg-white/5 ${focusRing}`}
            >
              <span
                className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl planetlogi-keep-white text-white shadow"
                style={{
                  background: "linear-gradient(135deg, var(--pl-logo-from, #22D3EE), var(--pl-logo-to, #6366F1))",
                }}
              >
                <Rocket className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
              </span>
              <span className="truncate text-sm sm:text-lg">{t("brand")}</span>
            </Link>

            <div data-menu="subject" className="relative hidden md:block">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === "subject"}
                onClick={() => setOpenMenu(openMenu === "subject" ? null : "subject")}
                className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-400/25 bg-[#1E2A55] px-3 py-1.5 text-sm font-semibold text-indigo-100 hover:bg-[#2A3A73] cursor-pointer ${focusRing}`}
              >
                <span>{t("nav.subjectMath")}</span>
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
              {openMenu === "subject" ? (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-56 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-2 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className={`flex w-full min-h-11 items-center justify-between rounded-xl bg-[#6366F1]/25 px-3 text-sm font-semibold text-white cursor-pointer ${focusRing}`}
                  >
                    <span>
                      <span aria-hidden="true">🪐</span> {t("nav.subjectMath")}
                    </span>
                    <span className="text-xs text-[#22D3EE]">{t("nav.subjectActive")}</span>
                  </button>
                  <div className="mt-1 flex min-h-11 items-center justify-between rounded-xl px-3 text-sm text-slate-400">
                    <span>
                      <span aria-hidden="true">🔬</span> {t("nav.subjectScience")}
                    </span>
                    <span className="text-xs">{t("nav.subjectComingSoon")}</span>
                  </div>
                  <div className="flex min-h-11 items-center justify-between rounded-xl px-3 text-sm text-slate-400">
                    <span>
                      <span aria-hidden="true">📚</span> {t("nav.subjectEnglish")}
                    </span>
                    <span className="text-xs">{t("nav.subjectComingSoon")}</span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Primary Navigation Links (visible on desktop >=1280px) */}
          <nav aria-label={t("nav.primaryNav")} className="hidden xl:flex items-center gap-1">
            {primaryLinks.map((item) => {
              const targetPath = `/${locale}/${item.slug}`;
              const active = pathname === targetPath;
              const cls = `flex min-h-11 items-center whitespace-nowrap rounded-xl px-2.5 xl:px-3 text-sm font-semibold transition-colors ${focusRing} ${
                active
                  ? "bg-[#6366F1] text-white shadow shadow-indigo-500/30"
                  : "text-slate-200 hover:bg-white/10"
              }`;
              return item.slug === "dashboard" ? (
                <Link
                  key={item.slug}
                  to="/$locale/dashboard"
                  params={{ locale }}
                  aria-current={active ? "page" : undefined}
                  className={cls}
                >
                  {item.label}
                </Link>
              ) : (
                <Link
                  key={item.slug}
                  to="/$locale/$"
                  params={{ locale, _splat: item.slug }}
                  aria-current={active ? "page" : undefined}
                  className={cls}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Utility Cluster */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* Streak Counter */}
            <Link
              to="/$locale/$"
              params={{ locale, _splat: "streak" }}
              title={t("nav.streak")}
              aria-label={`${t("nav.streak")}: ${streakCount}`}
              className={`flex min-h-11 items-center gap-1 whitespace-nowrap rounded-xl border border-orange-400/30 bg-orange-500/15 px-2 sm:px-2.5 text-xs sm:text-sm font-bold text-orange-300 hover:bg-orange-500/25 planetlogi-tabular ${focusRing}`}
            >
              <Flame className="h-4 w-4 shrink-0 text-[#F97316]" aria-hidden="true" />
              <span>{streakCount}</span>
            </Link>

            {/* Bonus Gift Button (student-only) */}
            {isStudent ? (
              <button
                type="button"
                title={t("nav.bonusGift")}
                aria-label={t("nav.bonusGift")}
                onClick={() => {
                  setOpenMenu(null);
                  setBonusToast(null);
                  setShowBonusModal(true);
                }}
                className={`relative hidden sm:flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 cursor-pointer ${focusRing}`}
              >
                <Gift className="h-5 w-5" aria-hidden="true" />
                {bonusQuery.data && !bonusQuery.data.claimed ? (
                  <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-amber-400" />
                ) : null}
              </button>
            ) : null}

            {/* Notifications */}
            <div data-menu="notif" className="relative hidden sm:block">
              <button
                ref={bellButtonRef}
                type="button"
                aria-label={t("nav.notifications")}
                aria-expanded={openMenu === "notif"}
                onClick={() => {
                  if (openMenu === "notif") {
                    closeNotif(false);
                    bellButtonRef.current?.focus();
                  } else {
                    notifOriginRef.current = "desktop";
                    setOpenMenu("notif");
                  }
                }}
                className={`relative flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-white/10 text-slate-200 cursor-pointer ${focusRing}`}
              >
                <Bell className="h-5 w-5" aria-hidden="true" />
                {unreadCount > 0 ? (
                  <span className="absolute right-2 top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white">
                    {unreadCount}
                  </span>
                ) : null}
              </button>
              {openMenu === "notif" ? (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-4 shadow-2xl space-y-3">
                  {notifPanelContent}
                </div>
              ) : null}
            </div>

            {/* 9-Dot App Launcher */}
            <div data-menu="launcher" className="relative">
              <button
                type="button"
                aria-label={t("nav.appLauncher")}
                aria-expanded={openMenu === "launcher"}
                onClick={() => setOpenMenu(openMenu === "launcher" ? null : "launcher")}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-white/10 text-slate-200 cursor-pointer ${focusRing}`}
              >
                <Grid3x3 className="h-5 w-5" aria-hidden="true" />
              </button>
              {openMenu === "launcher" ? (
                <div className="fixed inset-x-2 top-[4.25rem] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-80 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-3 shadow-2xl">
                  <p className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                    {t("nav.appLauncher")}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {LAUNCHER_APPS.map((app) => (
                      <Link
                        key={app.key}
                        to="/$locale/$"
                        params={{ locale, _splat: app.path }}
                        onClick={() => setOpenMenu(null)}
                        className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-[#1E2A55]/80 p-2 text-center text-xs font-semibold text-slate-100 hover:bg-[#6366F1]/40 ${focusRing}`}
                      >
                        <span className="text-xl" aria-hidden="true">
                          {app.icon}
                        </span>
                        <span className="leading-tight">{t(`apps.${app.key}`)}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Theme Switcher */}
            <ThemeSwitcher variant="popover" />

            {/* Language Quick Switcher (EN / ID) */}
            <button
              type="button"
              onClick={() => handleLocaleSwitch(nextLocale)}
              aria-label={t("language.switchTo", {
                code: locale.toUpperCase(),
                lang: nextLocaleName,
              })}
              className={`hidden lg:flex min-h-11 items-center gap-1 whitespace-nowrap rounded-xl border border-indigo-400/25 px-2.5 text-xs font-bold uppercase text-cyan-200 hover:bg-white/10 cursor-pointer ${focusRing}`}
            >
              <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locale.toUpperCase()}</span>
            </button>

            {/* Account Dropdown (authenticated) / Sign In Link (guest) */}
            {user ? (
              <div data-menu="account" className="relative">
                <button
                  type="button"
                  aria-label={t("nav.accountMenu")}
                  aria-expanded={openMenu === "account"}
                  onClick={() => setOpenMenu(openMenu === "account" ? null : "account")}
                  className={`flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-indigo-400/25 bg-[#1E2A55] px-1.5 sm:px-2.5 text-sm font-semibold text-white hover:bg-[#2A3A73] cursor-pointer ${focusRing}`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#6366F1] text-xs font-bold">
                    {(user.displayName || "P").slice(0, 1).toUpperCase()}
                  </span>
                  <ChevronDown className="hidden h-4 w-4 sm:block" aria-hidden="true" />
                </button>
                {openMenu === "account" ? (
                  <div className="fixed inset-x-2 top-[4.25rem] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-56 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-2 shadow-2xl">
                    {user.role === "PARENT" ? (
                      portalMode === "student" ? (
                        parentPortalUrl ? (
                          <a
                            href={parentPortalUrl}
                            onClick={() => setOpenMenu(null)}
                            className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-amber-200 hover:bg-white/10 ${focusRing}`}
                          >
                            {t("nav.parentPortal")}
                          </a>
                        ) : null
                      ) : (
                        <Link
                          to="/$locale/parent"
                          params={{ locale }}
                          onClick={() => setOpenMenu(null)}
                          className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-amber-200 hover:bg-white/10 ${focusRing}`}
                        >
                          {t("nav.parentPortal")}
                        </Link>
                      )
                    ) : null}
                    {user.role === "TEACHER" || user.role === "SCHOOL_ADMIN" || user.role === "ADMIN" ? (
                      portalMode === "student" ? (
                        teacherPortalUrl ? (
                          <a
                            href={teacherPortalUrl}
                            onClick={() => setOpenMenu(null)}
                            className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-cyan-200 hover:bg-white/10 ${focusRing}`}
                          >
                            {t("nav.teacherPortal")}
                          </a>
                        ) : null
                      ) : (
                        <Link
                          to="/$locale/teacher"
                          params={{ locale }}
                          onClick={() => setOpenMenu(null)}
                          className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-cyan-200 hover:bg-white/10 ${focusRing}`}
                        >
                          {t("nav.teacherPortal")}
                        </Link>
                      )
                    ) : null}
                    {user.role === "ADMIN" || user.role === "CONTENT_EDITOR" ? (
                      adminPortalUrl ? (
                        <a
                          href={adminPortalUrl}
                          onClick={() => setOpenMenu(null)}
                          className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-emerald-200 hover:bg-white/10 ${focusRing}`}
                        >
                          {t("nav.adminCms")}
                        </a>
                      ) : (
                        <Link
                          to="/$locale/admin"
                          params={{ locale }}
                          onClick={() => setOpenMenu(null)}
                          className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-emerald-200 hover:bg-white/10 ${focusRing}`}
                        >
                          {t("nav.adminCms")}
                        </Link>
                      )
                    ) : null}
                    {[
                      { label: t("nav.editAvatar"), slug: "astro-buddy" },
                      { label: t("nav.profileSettings"), slug: "profile-settings" },
                      ...(isStudent
                        ? [{ label: t("apps.showcase"), slug: "showcase" }]
                        : user.role === "PARENT" && portalMode !== "student"
                          ? [{ label: t("nav.mySubscription"), slug: "profile-settings/subscription" }]
                          : []),
                      { label: t("nav.help"), slug: "help" },
                      { label: t("nav.whatsNew"), slug: "whats-new" },
                    ].map((item) => (
                      <Link
                        key={item.label}
                        to="/$locale/$"
                        params={{ locale, _splat: item.slug }}
                        onClick={() => setOpenMenu(null)}
                        className={`flex min-h-11 items-center rounded-xl px-3 text-sm text-slate-200 hover:bg-white/10 ${focusRing}`}
                      >
                        {item.label}
                      </Link>
                    ))}
                    <hr className="my-1 border-indigo-400/20" />
                    <button
                      type="button"
                      disabled={loggingOut}
                      onClick={handleLogout}
                      className={`flex w-full min-h-11 items-center rounded-xl px-3 text-left text-sm font-semibold text-red-300 hover:bg-red-500/15 disabled:opacity-60 cursor-pointer ${focusRing}`}
                    >
                      {loggingOut ? t("auth:loggingOut") : t("nav.logout")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : hydrated || hydrationError ? (
              <Link
                to="/$locale/login"
                params={{ locale }}
                className={`flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-xl bg-[#6366F1] px-3 sm:px-3.5 text-xs sm:text-sm font-bold text-white hover:bg-[#4F46E5] ${focusRing}`}
              >
                {t("nav.signIn")}
              </Link>
            ) : null}

            {/* 3-Dot Overflow Menu on <1280px viewports */}
            <div data-menu="overflow" className="relative xl:hidden">
              <button
                ref={moreButtonRef}
                type="button"
                aria-label={t("nav.moreMenu")}
                aria-expanded={openMenu === "overflow"}
                onClick={() => setOpenMenu(openMenu === "overflow" ? null : "overflow")}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded-xl hover:bg-white/10 text-slate-200 cursor-pointer ${focusRing}`}
              >
                <MoreVertical className="h-5 w-5" aria-hidden="true" />
              </button>
              {openMenu === "overflow" ? (
                <div className="fixed inset-x-2 top-[4.25rem] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-60 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-2 shadow-2xl">
                  <div className="xl:hidden">
                    {primaryLinks.map((item) => {
                      const targetPath = `/${locale}/${item.slug}`;
                      const active = pathname === targetPath;
                      const linkClass = `flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ${focusRing} ${
                        active
                          ? "bg-[#6366F1]/40 text-white"
                          : "text-slate-100 hover:bg-white/10"
                      }`;
                      return item.slug === "dashboard" ? (
                        <Link
                          key={item.slug}
                          to="/$locale/dashboard"
                          params={{ locale }}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setOpenMenu(null)}
                          className={linkClass}
                        >
                          {item.label}
                        </Link>
                      ) : (
                        <Link
                          key={item.slug}
                          to="/$locale/$"
                          params={{ locale, _splat: item.slug }}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setOpenMenu(null)}
                          className={linkClass}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                    <hr className="my-1 border-indigo-400/20" />
                  </div>
                  <div className="md:hidden">
                    <div className="flex min-h-11 items-center justify-between rounded-xl px-3 text-xs font-semibold text-indigo-200">
                      <span>
                        <span aria-hidden="true">🪐</span> {t("nav.subjectMath")}
                      </span>
                      <span className="text-[#22D3EE]">{t("nav.subjectActive")}</span>
                    </div>
                  </div>
                  <div className="sm:hidden">
                    {isStudent ? (
                      <button
                        type="button"
                        onClick={() => {
                          menuTriggerRef.current = moreButtonRef.current;
                          setOpenMenu(null);
                          setBonusToast(null);
                          setShowBonusModal(true);
                        }}
                        className={`flex w-full min-h-11 items-center justify-between rounded-xl px-3 text-sm text-purple-200 hover:bg-white/10 cursor-pointer ${focusRing}`}
                      >
                        <span>{t("nav.bonusGift")}</span>
                        <Gift className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        notifOriginRef.current = "mobile";
                        setOpenMenu("notif");
                      }}
                      className={`flex w-full min-h-11 items-center justify-between rounded-xl px-3 text-sm text-slate-200 hover:bg-white/10 cursor-pointer ${focusRing}`}
                    >
                      <span>{t("nav.notifications")}</span>
                      <span className="flex items-center gap-1.5">
                        {unreadCount > 0 ? (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white">
                            {unreadCount}
                          </span>
                        ) : null}
                        <Bell className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  </div>
                  <div className="lg:hidden">
                    <hr className="my-1 border-indigo-400/20" />
                    <button
                      type="button"
                      onClick={() => handleLocaleSwitch(nextLocale)}
                      className={`flex w-full min-h-11 items-center justify-between rounded-xl px-3 text-sm text-cyan-200 hover:bg-white/10 cursor-pointer ${focusRing}`}
                    >
                      <span>{t("language.label")}</span>
                      <span className="font-bold">{nextLocaleName}</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Mobile notifications popover (opened from Overflow menu) */}
        {openMenu === "notif" ? (
          <div
            data-menu="notif"
            ref={mobileNotifRef}
            role="region"
            aria-label={t("nav.notifications")}
            tabIndex={-1}
            className="fixed inset-x-2 top-[4.25rem] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-4 shadow-2xl space-y-3 sm:hidden focus:outline-none"
          >
            {notifPanelContent}
          </div>
        ) : null}
      </header>

      {/* Logout Revocation Failure Banner (fail-closed until retry succeeds) */}
      {logoutError && !sessionExpired ? (
        <div
          role="alert"
          className="border-b border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-sm text-rose-100"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-center gap-3">
            <span className="font-semibold">{t("auth:errorLogoutFailed")}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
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
                {t("common.close")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* PWA Offline Resilience Banner */}
      {isOffline ? (
        <div
          role="status"
          className="border-b border-amber-400/30 bg-amber-500/15 px-4 py-2.5 text-center text-sm text-amber-200"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <WifiOff className="h-4 w-4" aria-hidden="true" />
            {t("pwa.offlineTitle")} — {t("pwa.offlineBody")}
          </span>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">{children}</main>

      {/* Daily Bonus Gift Modal (student-only) */}
      {showBonusModal && isStudent ? (
        <div
          role="dialog"
          aria-modal="true"
          onPointerDown={(e) => { if (e.target === e.currentTarget) setShowBonusModal(false); }}
          aria-labelledby="bonus-gift-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <GalaxyCard className="max-w-md w-full space-y-4 text-center">
            <Gift className="mx-auto h-10 w-10 text-purple-300" aria-hidden="true" />
            <h2 id="bonus-gift-modal-title" className="text-xl font-extrabold text-white">
              {t("social:shell.bonusGiftTitle")}
            </h2>
            <p className="text-sm text-slate-300">{t("social:shell.bonusGiftBody")}</p>
            {bonusToast ? (
              <p
                role="status"
                aria-live="polite"
                className="rounded-xl bg-emerald-500/20 px-3 py-2 text-sm font-bold text-emerald-200"
              >
                {bonusToast}
              </p>
            ) : null}
            <div className="flex justify-center gap-2">
              {bonusQuery.data?.claimed ? (
                <p className="text-xs font-semibold text-amber-300">
                  {t("social:shell.bonusGiftClaimed")}
                </p>
              ) : (
                <GalaxyButton
                  onClick={() => {
                    if (!isStudent) return;
                    claimBonusMut.mutate();
                  }}
                  disabled={claimBonusMut.isPending || !isStudent}
                >
                  {t("social:shell.bonusGiftClaim", { ac: bonusQuery.data?.rewardAc ?? 2 })}
                </GalaxyButton>
              )}
              <GalaxyButton variant="secondary" onClick={() => setShowBonusModal(false)}>
                {t("social:shell.close")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        </div>
      ) : null}
      {/* Global Session Expired Re-Login Modal (preserves active page & unsaved drafts) */}
      <SessionExpiredModal locale={locale} portalMode={portalMode} />
    </div>
  );
}
