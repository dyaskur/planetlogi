import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Globe, Rocket, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, CurrencyPill, galaxyButtonClass } from "@planetlogi/ui";
import { ApiError, type LiveFeedItem } from "@planetlogi/api-client";
import { navigateToAdminPortal } from "../../../../config/adminUrl";
import { MOVED_PORTALS, movedLoginUrl } from "../../../../config/portalMove";
import { buildPortalUrl } from "../../../../config/portalUrls";
import {
  PARENT_ALLOWED_RETURN_PREFIXES,
  rewriteReturnPathLocale,
  sanitizeReturnPath,
} from "../../../../config/returnPath";
import { setAppLocale } from "../../../../i18n/init";
import { apiClient, useAuthStore } from "../../../../store/authStore";

export type LoginPortalMode = "all" | "student" | "parent" | "teacher";

const FALLBACK_FEED: LiveFeedItem[] = [
  { id: "f1", maskedName: "Raka S.", grade: 1, avatarId: "astro_fox", points: 3, sourceLabel: "Daily Orbit", submittedAt: "" },
  { id: "f2", maskedName: "Maya K.", grade: 3, avatarId: "cosmic_dino", points: 2, sourceLabel: "Daily Orbit", submittedAt: "" },
  { id: "f3", maskedName: "Ethan L.", grade: 5, avatarId: "mini_bot", points: 3, sourceLabel: "Star Duels", submittedAt: "" },
  { id: "f4", maskedName: "Siti R.", grade: 2, avatarId: "star_owl", points: 2, sourceLabel: "Daily Orbit", submittedAt: "" },
  { id: "f5", maskedName: "Lucas W.", grade: 6, avatarId: "mecha_pilot", points: 3, sourceLabel: "Daily Orbit", submittedAt: "" },
];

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
  nextPath,
}: {
  locale: Locale;
  portalMode?: LoginPortalMode;
  nextPath?: string;
}) {
  const { t } = useTranslation(["auth", "common", "portals"]);
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const parentRegisterUrl =
    portalMode === "student" || portalMode === "all"
      ? buildPortalUrl("parent", locale, "register", {
          allowDevDefault: portalMode !== "all",
        })
      : null;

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
    refetchInterval: 15_000,
    retry: false,
  });

  const feedItems = feedQuery.data ?? FALLBACK_FEED;

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale/login", params: { locale: nextLocale } });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiClient.login(identifier.trim(), password);
      clearPasswordField(true);
      setUser(res.user);
      const targetLocale = res.user.preferredLocale ?? locale;
      await setAppLocale(targetLocale);
      if (portalMode === "student") {
        void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale } });
      } else if (portalMode === "parent") {
        const validated =
          sanitizeReturnPath(nextPath, {
            locale,
            allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
          }) ??
          sanitizeReturnPath(nextPath, {
            locale: targetLocale,
            allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
          });
        const safeNext = validated ? rewriteReturnPathLocale(validated, targetLocale) : null;
        if (safeNext) {
          void navigate({ href: safeNext });
        } else {
          void navigate({ to: "/$locale/parent", params: { locale: targetLocale } });
        }
      } else if (portalMode === "teacher") {
        void navigate({ to: "/$locale/teacher", params: { locale: targetLocale } });
      } else if (res.user.role === "PARENT") {
        const validated =
          sanitizeReturnPath(nextPath, {
            locale,
            allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
          }) ??
          sanitizeReturnPath(nextPath, {
            locale: targetLocale,
            allowedPrefixes: PARENT_ALLOWED_RETURN_PREFIXES,
          });
        const safeNext = validated ? rewriteReturnPathLocale(validated, targetLocale) : null;
        if (safeNext) {
          void navigate({ href: safeNext });
        } else {
          void navigate({ to: "/$locale/parent", params: { locale: targetLocale } });
        }
      } else if (res.user.role === "TEACHER" || res.user.role === "SCHOOL_ADMIN") {
        void navigate({ to: "/$locale/teacher", params: { locale: targetLocale } });
      } else if (res.user.role === "ADMIN" || res.user.role === "CONTENT_EDITOR") {
        if (!navigateToAdminPortal(targetLocale, { replace: true })) {
          void navigate({ to: "/$locale/admin", params: { locale: targetLocale } });
        }
      } else {
        void navigate({ to: "/$locale/dashboard", params: { locale: targetLocale } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setErrorMsg(t("auth:errorInvalidCredentials"));
      } else {
        setErrorMsg(t("auth:errorGeneric"));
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
        {/* Left Panel: Live Anonymized Star Points Feed */}
        <section aria-label={t("auth:liveFeedTitle")} className="order-2 lg:order-1 lg:col-span-6">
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
                          source: item.sourceLabel,
                        })}
                      </p>
                    </div>
                  </div>
                  <CurrencyPill kind="SP" value={`+${item.points}`} label={t("common:currencies.sp")} />
                </li>
              ))}
            </ul>
          </GalaxyCard>
        </section>

        {/* Right Panel: Sign-In Form */}
        <section className="order-1 lg:order-2 lg:col-span-6">
          <GalaxyCard className="mx-auto max-w-md space-y-5 p-6 sm:p-8">
            <div>
              {portalMode !== "all" ? (
                <p className="mb-2 inline-flex rounded-full border border-cyan-400/35 bg-cyan-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-cyan-200">
                  {t(`portals:portalShell.${portalMode}Badge`)}
                </p>
              ) : null}
              <h1 className="text-2xl font-extrabold text-white">{t("auth:title")}</h1>
              <p className="mt-1 text-sm text-slate-300">{t("auth:subtitle")}</p>
            </div>

            {portalMode === "all" ? <MovedLoginLinks locale={locale} /> : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="loginId" className="block text-sm font-semibold text-slate-200">
                  {t("auth:loginIdLabel")}
                </label>
                <input
                  id="loginId"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t("auth:loginIdPlaceholder")}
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
                {submitting ? t("auth:signingIn") : t("auth:submit")}
              </GalaxyButton>
            </form>

            <div className="space-y-2.5 border-t border-indigo-400/20 pt-4 text-center text-xs text-slate-300">
              {portalMode === "parent" || (portalMode === "all" && !parentRegisterUrl) ? (
                <p>
                  {t("auth:noAccountPrompt")}{" "}
                  <Link
                    to="/$locale/register"
                    params={{ locale }}
                    className="font-bold text-cyan-300 hover:underline"
                  >
                    {t("auth:createParentAccountLink")}
                  </Link>
                </p>
              ) : portalMode === "all" && parentRegisterUrl ? (
                <p>
                  {t("auth:noAccountPrompt")}{" "}
                  <a
                    href={parentRegisterUrl}
                    className="font-bold text-cyan-300 hover:underline"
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
                      className="font-bold text-cyan-300 hover:underline"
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
                <span>{t("auth:forgotPassword")}</span>
                <Link
                  to="/$locale/forgot-password"
                  params={{ locale }}
                  className="font-semibold text-cyan-300 hover:underline"
                >
                  {t("auth:resetParentPasswordLink")}
                </Link>
              </p>
              <p className="rounded-lg bg-[#1E2A55]/70 px-3 py-1.5 font-mono text-cyan-200">
                {t("auth:demoHint")}
              </p>
            </div>
          </GalaxyCard>
        </section>
      </main>
    </div>
  );
}
