import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Globe, Rocket, ShieldCheck, UserPlus } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { ApiError } from "@planetlogi/api-client";
import { buildCurrentStudentUrl, buildPortalUrl } from "../../../../config/portalUrls";
import { setAppLocale } from "../../../../i18n/init";
import { apiClient, useAuthStore } from "../../../../store/authStore";
import { startVisit } from "../../../../store/signOutMarker";

export function RegisterPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: "all" | "parent";
}) {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const publicHomeUrl =
    portalMode === "all" ? null : buildPortalUrl("public", locale, "home");
  const studentLoginUrl = buildCurrentStudentUrl(locale, "login");
  const parentPwRef = useRef<HTMLInputElement | null>(null);
  const childPwRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [includeChild, setIncludeChild] = useState(true);
  const [childFirstName, setChildFirstName] = useState("");
  const [childLoginId, setChildLoginId] = useState("");
  const [childPassword, setChildPassword] = useState("");
  const [showChildPassword, setShowChildPassword] = useState(false);
  const [childGrade, setChildGrade] = useState(1);

  const [parentalConsentAccepted, setParentalConsentAccepted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdNeedsLogin, setCreatedNeedsLogin] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const clearPasswordFields = useCallback((sync = false) => {
    for (const ref of [parentPwRef, childPwRef]) {
      if (ref.current) {
        ref.current.value = "";
        ref.current.type = "password";
      }
    }
    if (sync) {
      flushSync(() => {
        setPassword("");
        setChildPassword("");
        setShowPassword(false);
        setShowChildPassword(false);
      });
    } else {
      setPassword("");
      setChildPassword("");
      setShowPassword(false);
      setShowChildPassword(false);
    }
  }, []);

  useEffect(() => {
    const onPageHide = () => clearPasswordFields();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) clearPasswordFields();
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [clearPasswordFields]);

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale/register", params: { locale: nextLocale } });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setCreatedNeedsLogin(false);

    if (!parentalConsentAccepted) {
      setErrorMsg(t("auth:register.errorConsentRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const detectedTz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta"
          : "Asia/Jakarta";

      const res = await apiClient.registerParent({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
        locale,
        timezone: detectedTz,
        parentalConsentAccepted,
        ...(includeChild
          ? {
              firstChild: {
                firstName: childFirstName.trim(),
                loginId: childLoginId.trim(),
                password: childPassword,
                grade: childGrade,
              },
            }
          : {}),
      });

      if (res.sessionIssued === false) {
        clearPasswordFields(true);
        setCreatedNeedsLogin(true);
        return;
      }

      clearPasswordFields(true);
      startVisit();
      setUser(res.user);
      const targetLocale = res.user.preferredLocale ?? locale;
      await setAppLocale(targetLocale);
      void navigate({
        to: res.child ? "/$locale/parent" : "/$locale/profile-settings",
        params: { locale: targetLocale },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setErrorMsg(t("auth:register.errorConflict"));
        } else if (err.status === 429) {
          setErrorMsg(t("auth:register.errorRateLimited"));
        } else if (err.status === 400) {
          setErrorMsg(t("auth:register.errorValidation"));
        } else {
          setErrorMsg(t("auth:register.errorGeneric"));
        }
      } else {
        setErrorMsg(t("auth:register.errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100 flex flex-col">
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
        {portalMode === "all" ? (
          <Link to="/$locale/landing" params={{ locale }} className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
              <Rocket className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xl font-extrabold tracking-tight text-white">{t("common:brand")}</p>
              <p className="text-xs text-slate-300">{t("common:tagline")}</p>
            </div>
          </Link>
        ) : publicHomeUrl ? (
          <a href={publicHomeUrl} className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
              <Rocket className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xl font-extrabold tracking-tight text-white">{t("common:brand")}</p>
              <p className="text-xs text-slate-300">{t("common:tagline")}</p>
            </div>
          </a>
        ) : (
          <Link to="/$locale/login" params={{ locale }} className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1] shadow">
              <Rocket className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xl font-extrabold tracking-tight text-white">{t("common:brand")}</p>
              <p className="text-xs text-slate-300">{t("common:tagline")}</p>
            </div>
          </Link>
        )}

        <button
          type="button"
          onClick={handleLocaleToggle}
          className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-400/30 bg-[#131B3A] px-3.5 text-sm font-semibold text-cyan-200 hover:bg-[#1E2A55] cursor-pointer"
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span>{locale === "en" ? t("common:language.id") : t("common:language.en")}</span>
        </button>
      </div>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:px-6">
        <GalaxyCard className="space-y-6 p-6 sm:p-8">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-cyan-300">
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-bold uppercase tracking-wider">
                {t("auth:register.parentSection")}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold text-white">{t("auth:register.title")}</h1>
            <p className="text-sm text-slate-300">{t("auth:register.subtitle")}</p>
          </div>

          {createdNeedsLogin ? (
            <div
              role="status"
              className="space-y-4 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-5 text-sm text-emerald-100"
            >
              <p>{t("auth:register.createdSignInRequired")}</p>
              <Link
                to="/$locale/login"
                params={{ locale }}
                className="inline-flex min-h-11 items-center rounded-xl bg-cyan-400 px-4 font-bold text-slate-950 hover:bg-cyan-300"
              >
                {t("auth:register.signInLink")} →
              </Link>
              {studentLoginUrl ? (
                <div className="space-y-1 border-t border-emerald-400/25 pt-3 text-xs text-emerald-100/90">
                  <p>{t("auth:register.studentSignInNote")}</p>
                  <a
                    href={studentLoginUrl}
                    className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline"
                  >
                    {t("auth:register.openStudentPortal")} →
                  </a>
                </div>
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <div>
                <label htmlFor="reg-display-name" className="block text-sm font-semibold text-slate-200">
                  {t("auth:register.displayNameLabel")}
                </label>
                <input
                  id="reg-display-name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t("auth:register.displayNamePlaceholder")}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-sm font-semibold text-slate-200">
                  {t("auth:register.emailLabel")}
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("auth:register.emailPlaceholder")}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-sm font-semibold text-slate-200">
                  {t("auth:register.passwordLabel")}
                </label>
                <div className="relative mt-1.5">
                  <input
                    ref={parentPwRef}
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t("auth:register.passwordPlaceholder")}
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
            </div>

            <div className="space-y-4 rounded-2xl border border-indigo-400/25 bg-[#1E2A55]/45 p-4">
              <label className="flex min-h-11 items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeChild}
                  onChange={(e) => setIncludeChild(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#22D3EE]"
                />
                <span className="text-sm font-bold text-white">
                  {t("auth:register.addChildToggle")}
                </span>
              </label>

              {includeChild ? (
                <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="reg-child-name"
                      className="block text-xs font-bold text-slate-200"
                    >
                      {t("auth:register.childNameLabel")}
                    </label>
                    <input
                      id="reg-child-name"
                      type="text"
                      required={includeChild}
                      maxLength={60}
                      value={childFirstName}
                      onChange={(e) => setChildFirstName(e.target.value)}
                      placeholder={t("auth:register.childNamePlaceholder")}
                      className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reg-child-grade"
                      className="block text-xs font-bold text-slate-200"
                    >
                      {t("auth:register.childGradeLabel")}
                    </label>
                    <select
                      id="reg-child-grade"
                      value={childGrade}
                      onChange={(e) => setChildGrade(Number(e.target.value))}
                      className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white focus:border-[#22D3EE] focus:outline-none"
                    >
                      {[1, 2, 3, 4, 5, 6].map((g) => (
                        <option key={g} value={g}>
                          {t("common:common.grade", { grade: g })}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="reg-child-login"
                      className="block text-xs font-bold text-slate-200"
                    >
                      {t("auth:register.childLoginIdLabel")}
                    </label>
                    <input
                      id="reg-child-login"
                      type="text"
                      required={includeChild}
                      minLength={3}
                      maxLength={32}
                      value={childLoginId}
                      onChange={(e) => setChildLoginId(e.target.value)}
                      placeholder={t("auth:register.childLoginIdPlaceholder")}
                      className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reg-child-password"
                      className="block text-xs font-bold text-slate-200"
                    >
                      {t("auth:register.childPasswordLabel")}
                    </label>
                    <div className="relative mt-1">
                      <input
                        ref={childPwRef}
                        id="reg-child-password"
                        type={showChildPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required={includeChild}
                        minLength={6}
                        maxLength={72}
                        value={childPassword}
                        onChange={(e) => setChildPassword(e.target.value)}
                        placeholder={t("auth:register.childPasswordPlaceholder")}
                        className="min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] pl-3 pr-20 text-sm text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowChildPassword((prev) => !prev)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-cyan-300 hover:bg-white/10 cursor-pointer"
                      >
                        {showChildPassword ? t("auth:hidePassword") : t("auth:showPassword")}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  id="reg-consent"
                  type="checkbox"
                  checked={parentalConsentAccepted}
                  onChange={(e) => setParentalConsentAccepted(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 rounded accent-emerald-400"
                />
                <span className="text-xs leading-relaxed text-slate-100">
                  {t("auth:register.consentLabel")}
                </span>
              </label>
              <p className="flex items-start gap-2 pl-7 text-xs text-emerald-200/90">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("auth:register.privacyNotice")}</span>
              </p>
            </div>

            {errorMsg ? (
              <div
                role="alert"
                className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200"
              >
                {errorMsg}
              </div>
            ) : null}

            <GalaxyButton type="submit" size="lg" disabled={submitting} className="w-full">
              {submitting ? t("auth:register.submitting") : t("auth:register.submit")}
            </GalaxyButton>
            </form>
          )}

          <div className="space-y-2 border-t border-indigo-400/20 pt-4 text-center text-sm text-slate-300">
            <p>
              {t("auth:register.haveAccountPrompt")}{" "}
              <Link
                to="/$locale/login"
                params={{ locale }}
                className="font-bold text-cyan-300 hover:underline"
              >
                {t("auth:register.signInLink")}
              </Link>
            </p>
            {studentLoginUrl ? (
              <p className="text-xs text-slate-300">
                {t("auth:register.studentSignInNote")}{" "}
                <a href={studentLoginUrl} className="font-bold text-cyan-300 hover:underline">
                  {t("auth:register.openStudentPortal")} →
                </a>
              </p>
            ) : null}
          </div>
        </GalaxyCard>
      </main>
    </div>
  );
}
