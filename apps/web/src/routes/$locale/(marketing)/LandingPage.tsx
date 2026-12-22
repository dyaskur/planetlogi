import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Globe, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";

export function LandingPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["marketing", "common"]);
  const [demoAnswer, setDemoAnswer] = useState("");
  const [demoState, setDemoState] = useState<"idle" | "correct" | "wrong">("idle");

  function checkDemo() {
    const clean = demoAnswer.trim().replace(",", ".");
    if (clean === "1" || clean === "1.0" || clean === "1.00" || clean === "4/4" || clean === "2/2") {
      setDemoState("correct");
    } else {
      setDemoState("wrong");
    }
  }

  const nextLocale: Locale = locale === "en" ? "id" : "en";
  const nextLocaleLabel =
    nextLocale === "id" ? t("common:language.id") : t("common:language.en");

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100">
      <header className="border-b border-indigo-400/20 bg-[#131B3A]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4">
          <span className="flex items-center gap-2 text-lg font-extrabold text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#22D3EE] to-[#6366F1]">
              <Rocket className="h-5 w-5" aria-hidden="true" />
            </span>
            PlanetLogi
          </span>
          <div className="flex items-center gap-2">
            <Link
              to="/$locale/landing"
              params={{ locale: nextLocale }}
              aria-label={t("common:language.switchTo", {
                code: nextLocale.toUpperCase(),
                lang: nextLocaleLabel,
              })}
              className="flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-400/30 px-3 text-xs font-bold uppercase text-cyan-200 hover:bg-white/10"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              {nextLocale.toUpperCase()}
            </Link>
            <Link
              to="/$locale/login"
              params={{ locale }}
              className={galaxyButtonClass("primary")}
            >
              {t("marketing:landing.ctaStart")}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-12 px-4 py-12">
        {/* Hero */}
        <section className="text-center space-y-5 max-w-3xl mx-auto">
          <span className="inline-block rounded-full border border-cyan-400/40 bg-cyan-500/15 px-4 py-1.5 text-xs font-bold text-cyan-200">
            ✨ {t("marketing:landing.badge")}
          </span>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
            {t("marketing:landing.heroTitle")}
          </h1>
          <p className="text-base sm:text-lg text-slate-300 leading-relaxed">
            {t("marketing:landing.heroSubtitle")}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to="/$locale/login"
              params={{ locale }}
              className={galaxyButtonClass("primary")}
            >
              {t("marketing:landing.ctaStart")}
            </Link>
            <Link
              to="/$locale/pricing"
              params={{ locale }}
              className={galaxyButtonClass("secondary")}
            >
              {t("marketing:landing.ctaPricing")}
            </Link>
          </div>
        </section>

        {/* Interactive Sample Question Demo (No Login Required!) */}
        <GalaxyCard className="mx-auto max-w-2xl space-y-4 border-cyan-400/35">
          <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold uppercase tracking-wider">
            <Sparkles className="h-4 w-4" aria-hidden="true" /> {t("marketing:landing.demoTitle")}
          </div>
          <p className="text-lg font-bold text-white">{t("marketing:landing.demoStem")}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              checkDemo();
            }}
            className="flex flex-wrap gap-2"
          >
            <label htmlFor="landing-demo-answer" className="sr-only">
              {t("marketing:landing.demoInputLabel")}
            </label>
            <input
              id="landing-demo-answer"
              type="text"
              value={demoAnswer}
              onChange={(e) => setDemoAnswer(e.target.value)}
              placeholder={t("marketing:landing.demoPlaceholder")}
              className="min-h-12 flex-1 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-4 text-base font-bold text-white"
            />
            <GalaxyButton type="submit">{t("marketing:landing.demoCheck")}</GalaxyButton>
          </form>
          <div role="status" aria-live="polite">
            {demoState === "correct" ? (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-500/20 px-4 py-2.5 text-sm font-bold text-emerald-200">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />{" "}
                {t("marketing:landing.demoCorrect")}
              </p>
            ) : null}
            {demoState === "wrong" ? (
              <p className="rounded-xl bg-amber-500/20 px-4 py-2.5 text-sm font-semibold text-amber-200">
                {t("marketing:landing.demoWrong")}
              </p>
            ) : null}
          </div>
        </GalaxyCard>

        {/* Curriculum & FAQ */}
        <div className="grid gap-6 md:grid-cols-2">
          <GalaxyCard className="space-y-3">
            <h2 className="text-xl font-extrabold text-white">
              {t("marketing:landing.curriculumTitle")}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              {t("marketing:landing.curriculumBody")}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {["G1", "G2", "G3", "G4", "G5", "G6"].map((g) => (
                <span key={g} className="rounded-lg bg-indigo-500/25 px-3 py-1 text-xs font-bold text-cyan-200">
                  🪐 {g}
                </span>
              ))}
            </div>
          </GalaxyCard>

          <GalaxyCard className="space-y-3">
            <h2 className="text-xl font-extrabold text-white">{t("marketing:landing.faqTitle")}</h2>
            <div className="space-y-2 text-sm">
              <p className="font-bold text-cyan-200">{t("marketing:landing.faq1Q")}</p>
              <p className="text-slate-300">{t("marketing:landing.faq1A")}</p>
              <p className="pt-2 font-bold text-cyan-200">{t("marketing:landing.faq2Q")}</p>
              <p className="text-slate-300">{t("marketing:landing.faq2A")}</p>
            </div>
          </GalaxyCard>
        </div>

        {/* Privacy Policy & Terms */}
        <GalaxyCard className="space-y-2 border-emerald-400/25">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
            <ShieldCheck className="h-5 w-5 text-emerald-300" aria-hidden="true" />{" "}
            {t("marketing:landing.legalTitle")}
          </h2>
          <p className="text-xs text-slate-300">{t("marketing:landing.privacyBody")}</p>
          <p className="text-xs text-slate-400">{t("marketing:landing.termsBody")}</p>
        </GalaxyCard>
      </main>
    </div>
  );
}
