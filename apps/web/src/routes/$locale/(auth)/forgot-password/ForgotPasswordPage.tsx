import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Eye, EyeOff, Globe, KeyRound, Rocket } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { ApiError } from "@planetlogi/api-client";
import { buildPortalUrl } from "../../../../config/portalUrls";
import { setAppLocale } from "../../../../i18n/init";
import { apiClient } from "../../../../store/authStore";

export function ForgotPasswordPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: "all" | "student" | "parent" | "teacher";
}) {
  const { t } = useTranslation(["auth", "common"]);
  const navigate = useNavigate();
  const publicHomeUrl =
    portalMode === "all" ? null : buildPortalUrl("public", locale, "home");

  // Parents and teachers reset their own password. A child reads this page with a parent.
  const own = portalMode === "parent" || portalMode === "teacher" ? "Account" : "";

  const [step, setStep] = useState<"request" | "confirm" | "done">("request");
  const [email, setEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLocaleToggle() {
    const nextLocale: Locale = locale === "en" ? "id" : "en";
    await setAppLocale(nextLocale);
    void navigate({ to: "/$locale/forgot-password", params: { locale: nextLocale } });
  }

  async function handleRequest(e: FormEvent) {
    e.preventDefault();
    const targetEmail = email.trim();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiClient.requestPasswordReset(targetEmail);
      setSubmittedEmail(targetEmail);
      setDevCode(res.devCode ?? null);
      setStep("confirm");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setErrorMsg(t("auth:resetPassword.errorRateLimited"));
        } else if (err.status === 503) {
          setErrorMsg(t("auth:resetPassword.errorUnavailable"));
        } else {
          setErrorMsg(t("auth:resetPassword.errorGeneric"));
        }
      } else {
        setErrorMsg(t("auth:resetPassword.errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirm(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const pwBytes = new TextEncoder().encode(newPassword).length;
    if (newPassword.length < 8 || pwBytes > 72) {
      setErrorMsg(t("auth:resetPassword.errorPasswordLength"));
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.confirmPasswordReset({
        email: submittedEmail || email.trim(),
        code: code.trim(),
        newPassword,
      });
      setStep("done");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setErrorMsg(t("auth:resetPassword.errorRateLimited"));
        } else if (err.status === 400) {
          if (err.message.toLowerCase().includes("password")) {
            setErrorMsg(t("auth:resetPassword.errorPasswordLength"));
          } else {
            setErrorMsg(t("auth:resetPassword.errorInvalidCode"));
          }
        } else {
          setErrorMsg(t("auth:resetPassword.errorGeneric"));
        }
      } else {
        setErrorMsg(t("auth:resetPassword.errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleBackToEmailStep() {
    setCode("");
    setDevCode(null);
    setErrorMsg(null);
    setStep("request");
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

      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-6 sm:px-6">
        <GalaxyCard className="w-full space-y-5 p-6 sm:p-8">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-cyan-300">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
              <h1 className="text-2xl font-extrabold text-white">
                {t("auth:resetPassword.title")}
              </h1>
            </div>
            <p className="text-sm text-slate-300">{t(`auth:resetPassword.subtitle${own}`)}</p>
          </div>

          {step === "request" ? (
            <form onSubmit={handleRequest} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-sm font-semibold text-slate-200">
                  {t(`auth:resetPassword.emailLabel${own}`)}
                </label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={submitting}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t(`auth:resetPassword.emailPlaceholder${own}`)}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none disabled:opacity-60"
                />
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
                {submitting ? t("auth:resetPassword.sendingCode") : t("auth:resetPassword.sendCode")}
              </GalaxyButton>
            </form>
          ) : step === "confirm" ? (
            <form onSubmit={handleConfirm} className="space-y-4">
              <p className="rounded-xl border border-cyan-400/30 bg-cyan-500/15 px-3.5 py-2.5 text-xs font-semibold text-cyan-100">
                {t("auth:resetPassword.codeSent")}
              </p>
              {devCode ? (
                <p className="rounded-xl bg-[#1E2A55] px-3.5 py-2 font-mono text-xs text-amber-200">
                  {t("auth:resetPassword.devCodeHint", { code: devCode })}
                </p>
              ) : null}

              <div>
                <label htmlFor="reset-code" className="block text-sm font-semibold text-slate-200">
                  {t("auth:resetPassword.codeLabel")}
                </label>
                <input
                  id="reset-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder={t("auth:resetPassword.codePlaceholder")}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-4 text-base tracking-widest text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-sm font-semibold text-slate-200"
                >
                  {t("auth:resetPassword.newPasswordLabel")}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="reset-new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t("auth:resetPassword.newPasswordPlaceholder")}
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
                disabled={submitting || code.length !== 6}
                className="w-full"
              >
                {submitting
                  ? t("auth:resetPassword.confirming")
                  : t("auth:resetPassword.confirmSubmit")}
              </GalaxyButton>

              <button
                type="button"
                disabled={submitting}
                onClick={handleBackToEmailStep}
                className="w-full min-h-11 rounded-xl text-xs font-semibold text-cyan-300 hover:bg-white/5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t("auth:resetPassword.requestNewCode")}
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-300" aria-hidden="true" />
              <h2 className="text-lg font-extrabold text-white">
                {t("auth:resetPassword.successTitle")}
              </h2>
              <p className="text-sm text-slate-300">{t("auth:resetPassword.successBody")}</p>
              <Link
                to="/$locale/login"
                params={{ locale }}
                className={galaxyButtonClass("primary", "lg", "w-full")}
              >
                {t("auth:resetPassword.backToLogin")}
              </Link>
            </div>
          )}

          <div className="space-y-2 border-t border-indigo-400/20 pt-4 text-center text-xs text-slate-300">
            {own ? null : <p>{t("auth:resetPassword.studentHint")}</p>}
            <Link
              to="/$locale/login"
              params={{ locale }}
              className="inline-block font-bold text-cyan-300 hover:underline"
            >
              {t("auth:resetPassword.backToLogin")}
            </Link>
          </div>
        </GalaxyCard>
      </main>
    </div>
  );
}
