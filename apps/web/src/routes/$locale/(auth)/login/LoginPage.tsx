import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Globe, Rocket, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, CurrencyPill, galaxyButtonClass } from "@planetlogi/ui";
import { ApiError } from "@planetlogi/api-client";
import { loginTextKeys, type LoginPortalMode } from "../../../../components/auth/loginText";
import { DEMO_LOGIN } from "../../../../config/demoLogin";
import { navigateToAdminPortal } from "../../../../config/adminUrl";
import { MOVED_PORTALS, movedLoginUrl } from "../../../../config/portalMove";
import { buildPortalUrl } from "../../../../config/portalUrls";
import {
  PARENT_RETURN_ROUTES,
  STUDENT_RETURN_ROUTES,
  TEACHER_RETURN_ROUTES,
  resolveReturnPath,
} from "../../../../config/returnPath";
import { setAppLocale } from "../../../../i18n/init";
import { apiClient, useAuthStore } from "../../../../store/authStore";
import { openedBeforeSignOut, startVisit } from "../../../../store/signOutMarker";

const RETURN_ROUTES = {
  student: STUDENT_RETURN_ROUTES,
  parent: PARENT_RETURN_ROUTES,
  teacher: TEACHER_RETURN_ROUTES,
} as const;

/** Below this the list would say more about single children than about the galaxy. */
const MIN_FEED_PILOTS = 3;

const FEED_SOURCES = new Set(["DAILY_ORBIT", "STAR_DUELS", "SUNDAY_METEOR", "SUPER_NOVA", "PRACTICE"]);

function MovedLoginLinks({ locale }: { locale: Locale }) {
  const { t } = useTranslation("portals");
  const links = MOVED_PORTALS.map((portal) => ({ portal, href: movedLoginUrl(portal, locale) })).filter(
    (link) => link.href !== null
  );
  if (links.length === 0) return null;
  return (
    <nav
      aria-label={t("portalMove.loginTitle")}
      className="space-y-3 rounded-xl border border-cyan-400/35 bg-cyan-500/10 p-4"
    >
      <p className="text-sm font-bold text-white">{t("portalMove.loginTitle")}</p>
      <div className="flex flex-col gap-2">
        {links.map(({ portal, href }) => (
          <a key={portal} href={href ?? undefined} className={galaxyButtonClass("secondary", "md", "min-h-12 w-full")}>
            {t(`portalMove.${portal}Login`)}
          </a>
        ))}
      </div>
      <p className="text-xs text-slate-300">{t("portalMove.loginBody")}</p>
    </nav>
  );
}

export function LoginPage({
  locale,
  portalMode = "all",
  nextPath: requestedPath,
}: {
  locale: Locale;
  portalMode?: LoginPortalMode;
  nextPath?: string;
}) {
  const { t } = useTranslation(["auth", "common", "portals"]);
  const navigate = useNavigate();
  // Going back in history after a sign-out must not open the previous person's page.
  const nextPath = openedBeforeSignOut() ? undefined : requestedPath;
  const setUser = useAuthStore((s) => s.setUser);
  const parentRegisterUrl =
    portalMode === "student" || portalMode === "all"
      ? buildPortalUrl("parent", locale, "register", {
          allowDevDefault: portalMode !== "all",
        })
      : null;

  const text = (key: Parameters<typeof loginTextKeys>[1]) => t(loginTextKeys(portalMode, key));
  const forStudents = portalMode === "all" || portalMode === "student";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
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
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [clearPasswordField]);

  const feedQuery = useQuery({
    queryKey: ["auth-live-feed"],
    queryFn: () => apiClient.getLiveFeed().then((r) => r.items),
    refetchInterval: 60_000,
    retry: false,
    networkMode: "always", // without a connection it must fail, not wait with an old list
    enabled: forStudents,
  });

  // After a failed refresh the query still holds the old list, which may be over a day old.
  const feedItems = (feedQuery.isSuccess ? feedQuery.data : []).filter((item) => FEED_SOURCES.has(item.source));
  const showFeed = forStudents && feedItems.length >= MIN_FEED_PILOTS;

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({
      to: "/$locale/login",
      params: { locale: nextLocale },
      search: (nextPath ? { next: nextPath } : {}) as never,
      replace: true,
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiClient.login(identifier.trim(), password);
      clearPasswordField(true);
      // Someone may have signed out in another tab while this form was open.
      const returnPath = openedBeforeSignOut() ? undefined : nextPath;
      startVisit();
      setUser(res.user);
      const targetLocale = res.user.preferredLocale ?? locale;
      await setAppLocale(targetLocale);
      const destination =
        portalMode !== "all" ? portalMode : res.user.role === "PARENT" ? "parent" : null;
      const safeNext =
        destination && resolveReturnPath(returnPath, targetLocale, RETURN_ROUTES[destination]);
      if (safeNext) {
        void navigate({ href: safeNext, replace: true });
      } else if (destination === "student") {
        void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale }, replace: true });
      } else if (destination === "parent") {
        void navigate({ to: "/$locale/parent", params: { locale: targetLocale }, replace: true });
      } else if (destination === "teacher") {
        void navigate({ to: "/$locale/teacher", params: { locale: targetLocale }, replace: true });
      } else if (res.user.role === "TEACHER" || res.user.role === "SCHOOL_ADMIN") {
        void navigate({ to: "/$locale/teacher", params: { locale: targetLocale }, replace: true });
      } else if (res.user.role === "ADMIN" || res.user.role === "CONTENT_EDITOR") {
        if (!navigateToAdminPortal(targetLocale, { replace: true })) {
          void navigate({ to: "/$locale/admin", params: { locale: targetLocale }, replace: true });
        }
      } else {
        void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale }, replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setErrorMsg(text("errorInvalidCredentials"));
      } else {
        setErrorMsg(text("errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
            <Rocket className="h-5 w-5 text-white" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xl font-extrabold tracking-tight text-white">{t("common:brand")}</p>
            <p className="text-xs text-slate-300">{t("common:tagline")}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLocaleToggle}
          className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-400/30 bg-[#131B3A] px-3.5 text-sm font-semibold text-cyan-200 hover:bg-[#1E2A55] cursor-pointer"
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span>{locale === "en" ? t("common:language.id") : t("common:language.en")}</span>
        </button>
      </div>

      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-8 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Left Panel: Star Points of the last day, with masked names */}
        {showFeed ? <section aria-label={t("auth:liveFeedTitle")} className="order-2 lg:order-1 lg:col-span-6">
          <GalaxyCard className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-[#FBBF24]" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-white">{t("auth:liveFeedTitle")}</h2>
                <p className="text-xs text-slate-300">{t("auth:liveFeedSubtitle")}</p>
              </div>
            </div>
            <ul className="space-y-2.5">
              {feedItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-indigo-400/15 bg-[#1E2A55]/70 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#6366F1]/30 text-sm font-bold text-indigo-100">
                      {item.maskedName.slice(0, 1)}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-white">{item.maskedName}</p>
                      <p className="text-xs text-slate-300">
                        {t("common:common.grade", { grade: item.grade })} •{" "}
                        {t("auth:liveFeedEarned", {
                          points: item.points,
                          source: t(`auth:liveFeedSource.${item.source}`),
                        })}
                      </p>
                    </div>
                  </div>
                  <CurrencyPill kind="SP" value={`+${item.points}`} label={t("common:currencies.sp")} />
                </li>
              ))}
            </ul>
          </GalaxyCard>
        </section> : null}

        {/* Right Panel: Sign-In Form */}
        <section className={`order-1 lg:order-2 ${showFeed ? "lg:col-span-6" : "lg:col-span-12"}`}>
          <GalaxyCard className="mx-auto w-full max-w-md space-y-5 p-6 sm:p-8">
            <div>
              {portalMode !== "all" ? (
                <p className="mb-2 inline-flex rounded-full border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-cyan-200">
                  {t(`portals:portalShell.${portalMode}Badge`)}
                </p>
              ) : null}
              <h1 className="text-2xl font-extrabold text-white">{text("title")}</h1>
              <p className="mt-1 text-sm text-slate-300">{text("subtitle")}</p>
            </div>

            {portalMode === "all" ? <MovedLoginLinks locale={locale} /> : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="loginId" className="block text-sm font-semibold text-slate-200">
                  {text("loginIdLabel")}
                </label>
                <input
                  id="loginId"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={text("loginIdPlaceholder")}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-semibold text-slate-200">
                  {t("auth:passwordLabel")}
                </label>
                <div className="relative mt-1.5">
                  <input
                    ref={passwordInputRef}
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t("auth:passwordPlaceholder")}
                    className="min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] pl-4 pr-24 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-cyan-300 hover:bg-white/10 cursor-pointer"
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
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200"
                >
                  {errorMsg}
                </div>
              ) : null}

              <GalaxyButton
                type="submit"
                size="lg"
                disabled={submitting}
                className="w-full"
              >
                {submitting ? text("signingIn") : text("submit")}
              </GalaxyButton>
            </form>

            <div className="space-y-2.5 border-t border-indigo-400/20 pt-4 text-center text-xs text-slate-300">
              {portalMode === "parent" || (portalMode === "all" && !parentRegisterUrl) ? (
                <p>
                  {t("auth:noAccountPrompt")}{" "}
                  <Link
                    to="/$locale/register"
                    params={{ locale }}
                    className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline"
                  >
                    {t("auth:createParentAccountLink")}
                  </Link>
                </p>
              ) : portalMode === "all" && parentRegisterUrl ? (
                <p>
                  {t("auth:noAccountPrompt")}{" "}
                  <a
                    href={parentRegisterUrl}
                    className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline"
                  >
                    {t("auth:createParentAccountLink")}
                  </a>
                </p>
              ) : portalMode === "student" ? (
                <p>
                  {t("auth:noAccountPrompt")}{" "}
                  {parentRegisterUrl ? (
                    <a
                      href={parentRegisterUrl}
                      className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline"
                    >
                      {t("portals:portalShell.registerParent")}
                    </a>
                  ) : (
                    <span>{t("portals:portalShell.parentRegistrationNote")}</span>
                  )}
                </p>
              ) : (
                <p>{t("portals:portalShell.teacherOnboardingNote")}</p>
              )}
              <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                <span>{text("forgotPassword")}</span>
                <Link
                  to="/$locale/forgot-password"
                  params={{ locale }}
                  className="inline-flex min-h-11 items-center font-semibold text-cyan-300 hover:underline"
                >
                  {text("resetParentPasswordLink")}
                </Link>
              </p>
              {DEMO_LOGIN && forStudents ? (
                <p className="rounded-lg bg-[#1E2A55]/70 px-3 py-1.5 font-mono text-cyan-200">
                  {t("auth:demoHint", { login: DEMO_LOGIN })}
                </p>
              ) : null}
            </div>
          </GalaxyCard>
        </section>
      </main>
    </div>
  );
}
