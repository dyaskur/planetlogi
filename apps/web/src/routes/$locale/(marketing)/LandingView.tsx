import type { FormEvent, ReactNode } from "react";
import { CheckCircle2, Globe, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import { resources, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";

const ACCEPTED_DEMO_ANSWERS = new Set(["1", "1.0", "1.00", "4/4", "2/2"]);

export function checkLandingDemoAnswer(answer: string): boolean {
  const clean = answer
    .trim()
    .toLowerCase()
    .replace(/\s*kg$/, "")
    .replaceAll(",", ".");
  return ACCEPTED_DEMO_ANSWERS.has(clean);
}

function buildLandingCopy(locale: Locale) {
  const { marketing: { landing }, common } = resources[locale];
  const nextLocale: Locale = locale === "en" ? "id" : "en";
  const nextLocaleCode = nextLocale.toUpperCase();
  const nextLocaleLang = nextLocale === "id" ? common.language.id : common.language.en;
  const switchLocaleAriaLabel = common.language.switchTo
    .replaceAll("{{code}}", nextLocaleCode)
    .replaceAll("{{lang}}", nextLocaleLang);

  const grades = [1, 2, 3, 4, 5, 6].map((grade) =>
    common.common.grade.replaceAll("{{grade}}", String(grade))
  );

  return {
    brand: common.brand,
    primaryNavLabel: common.nav.primaryNav,
    nextLocale,
    nextLocaleCode,
    switchLocaleAriaLabel,
    ...landing,
    grades,
  };
}

export type LandingDemoState = "idle" | "empty" | "correct" | "wrong";

export interface LandingViewProps {
  locale: Locale;
  registerHref?: string;
  headerAccessory?: ReactNode;
  demoAnswer: string;
  demoState: LandingDemoState;
  demoAttempt: number;
  onDemoAnswerChange?: (value: string) => void;
  onDemoSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}

export function LandingView({
  locale,
  registerHref,
  headerAccessory,
  demoAnswer,
  demoState,
  demoAttempt,
  onDemoAnswerChange,
  onDemoSubmit,
}: LandingViewProps) {
  const copy = buildLandingCopy(locale);
  const resolvedRegisterHref = registerHref || `/${locale}/register`;
  const focusRing =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]";

  return (
    <div className="min-h-screen planetlogi-galaxy-bg text-slate-100">
      <header className="border-b border-indigo-400/20 bg-[#131B3A]/90 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <a
            href={`/${locale}/landing`}
            className={`flex min-h-11 shrink-0 items-center gap-1.5 sm:gap-2 rounded-xl px-1 sm:px-2 text-base sm:text-lg font-extrabold tracking-tight text-white hover:bg-white/5 ${focusRing}`}
          >
            <span
              className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl planetlogi-keep-white text-white"
              style={{
                background: "linear-gradient(135deg, var(--pl-logo-from, #22D3EE), var(--pl-logo-to, #6366F1))",
              }}
            >
              <Rocket className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </span>
            <span>{copy.brand}</span>
          </a>

          <nav
            aria-label={copy.primaryNavLabel}
            className="flex shrink-0 items-center gap-1.5 sm:gap-2"
          >
            {headerAccessory}
            <a
              href={`/${copy.nextLocale}/landing`}
              aria-label={copy.switchLocaleAriaLabel}
              className={`flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-400/30 px-2.5 sm:px-3 text-xs font-bold uppercase text-cyan-200 hover:bg-white/10 ${focusRing}`}
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              <span>{copy.nextLocaleCode}</span>
            </a>
            <a
              href={`/${locale}/login`}
              className={`flex min-h-11 items-center rounded-xl border border-indigo-400/30 px-2.5 sm:px-3.5 text-xs sm:text-sm font-bold text-slate-100 hover:bg-white/10 whitespace-nowrap ${focusRing}`}
            >{copy.ctaSignIn}</a>
            <a
              href={resolvedRegisterHref}
              className={galaxyButtonClass("primary", "md", "px-3 sm:px-4 text-xs sm:text-sm whitespace-nowrap")}
            >{copy.ctaStart}</a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-12 px-4 py-12">
        {/* Hero */}
        <section className="mx-auto max-w-3xl space-y-5 text-center">
          <p className="inline-block rounded-full border border-cyan-400/40 bg-cyan-500/15 px-4 py-1.5 text-xs font-bold text-cyan-200">
            <span aria-hidden="true">✨</span> {copy.badge}
          </p>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
            {copy.heroTitle}
          </h1>
          <p className="text-base sm:text-lg leading-relaxed text-slate-300">
            {copy.heroSubtitle}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <a
              href={resolvedRegisterHref}
              className={galaxyButtonClass("primary")}
            >{copy.ctaStart}</a>
            <a
              href={`/${locale}/pricing`}
              className={galaxyButtonClass("secondary")}
            >{copy.ctaPricing}</a>
          </div>
        </section>

        {/* Interactive Sample Question Demo (No Login Required!) */}
        <section aria-labelledby="landing-demo-heading">
          <GalaxyCard className="mx-auto max-w-2xl space-y-4 border-cyan-400/35">
            <h2
              id="landing-demo-heading"
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.demoTitle}</span>
            </h2>
            <p id="landing-demo-stem" className="text-lg font-bold text-white">
              {copy.demoStem}
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onDemoSubmit?.(event);
              }}
              className="space-y-2"
            >
              <label
                htmlFor="landing-demo-answer"
                className="block text-sm font-semibold text-cyan-100"
              >
                {copy.demoInputLabel}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="landing-demo-answer"
                  name="demoAnswer"
                  disabled={!onDemoAnswerChange}
                  type="text"
                  autoComplete="off"
                  value={demoAnswer}
                  onChange={(event) => onDemoAnswerChange?.(event.target.value)}
                  aria-describedby="landing-demo-stem"
                  aria-invalid={demoState === "wrong" ? true : undefined}
                  placeholder={copy.demoPlaceholder}
                  className={`min-h-12 min-w-0 flex-1 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-4 text-base font-bold text-white placeholder:text-slate-400 ${focusRing}`}
                />
                <GalaxyButton disabled={!onDemoSubmit} type="submit" className="w-full shrink-0 sm:w-auto">
                  {copy.demoCheck}
                </GalaxyButton>
              </div>
            </form>
            <div role="status" aria-live="polite" aria-atomic="true">
              {demoState === "correct" ? (
                <p
                  key={`correct-${demoAttempt}`}
                  className="flex items-center gap-2 rounded-xl bg-emerald-500/20 px-4 py-2.5 text-sm font-bold text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{copy.demoCorrect}</span>
                </p>
              ) : null}
              {demoState === "empty" ? (
                <p
                  key={`empty-${demoAttempt}`}
                  className="rounded-xl bg-cyan-500/20 px-4 py-2.5 text-sm font-semibold text-cyan-100"
                >
                  {copy.demoEmpty}
                </p>
              ) : null}
              {demoState === "wrong" ? (
                <p
                  key={`wrong-${demoAttempt}`}
                  className="rounded-xl bg-amber-500/20 px-4 py-2.5 text-sm font-semibold text-amber-200"
                >
                  {copy.demoWrong}
                </p>
              ) : null}
            </div>
          </GalaxyCard>
        </section>

        {/* Curriculum & FAQ */}
        <div className="grid gap-6 md:grid-cols-2">
          <section aria-labelledby="landing-curriculum-heading">
            <GalaxyCard className="h-full space-y-3">
              <h2 id="landing-curriculum-heading" className="text-xl font-extrabold text-white">
                {copy.curriculumTitle}
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">{copy.curriculumBody}</p>
              <ul
                aria-label={copy.gradesListLabel}
                className="list-inside list-disc columns-2 pt-1 text-sm font-semibold text-slate-200 sm:columns-3"
              >
                {copy.grades.map((gradeLabel) => (
                  <li key={gradeLabel}>{gradeLabel}</li>
                ))}
              </ul>
            </GalaxyCard>
          </section>

          <section aria-labelledby="landing-faq-heading">
            <GalaxyCard className="h-full space-y-3">
              <h2 id="landing-faq-heading" className="text-xl font-extrabold text-white">
                {copy.faqTitle}
              </h2>
              <div className="space-y-2 text-sm">
                <h3 className="font-bold text-cyan-200">{copy.faq1Q}</h3>
                <p className="text-slate-300">{copy.faq1A}</p>
                <h3 className="pt-2 font-bold text-cyan-200">{copy.faq2Q}</h3>
                <p className="text-slate-300">{copy.faq2A}</p>
              </div>
            </GalaxyCard>
          </section>
        </div>

        {/* Privacy Policy & Terms */}
        <section aria-labelledby="landing-legal-heading">
          <GalaxyCard className="space-y-2 border-emerald-400/25">
            <h2
              id="landing-legal-heading"
              className="flex items-center gap-2 text-base font-extrabold text-white"
            >
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden="true" />
              <span>{copy.legalTitle}</span>
            </h2>
            <p className="text-xs text-slate-300">{copy.privacyBody}</p>
            <p className="text-xs text-slate-400">{copy.termsBody}</p>
            <a
              href={`/${locale}/privacy`}
              className={`inline-flex min-h-11 items-center text-sm font-bold text-cyan-300 hover:underline ${focusRing}`}
            >{copy.privacyLink}</a>
          </GalaxyCard>
        </section>
        <a className={`mx-auto flex min-h-11 w-fit items-center font-bold text-cyan-300 hover:underline ${focusRing}`} href={`/${locale}/whats-new`}>{resources[locale].common.nav.whatsNew}</a>
      </main>
    </div>
  );
}
