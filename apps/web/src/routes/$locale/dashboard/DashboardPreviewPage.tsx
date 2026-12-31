import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarDays, Flame } from "lucide-react";
import { formatNumber, type Locale } from "@planetlogi/i18n";
import {
  CurrencyPill,
  GalaxyButton,
  GalaxyCard,
  galaxyButtonClass,
  getPlanetForGrade,
} from "@planetlogi/ui";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";
import {
  OnboardingTourModal,
  isOnboardingDismissed,
  markOnboardingDismissed,
} from "./OnboardingTourModal";
import {
  QuickProfileCheckModal,
  isQuickCheckDismissed,
  QUICK_CHECK_LATER_MS,
  markQuickCheckDismissed,
} from "./QuickProfileCheckModal";
import type { Principal, ProfileCheckResponse } from "@planetlogi/api-client";
import { WeeklyGoalCard } from "./WeeklyGoalCard";
import { ACADEMY_ALL_CURRICULA } from "../academy/curriculumPreference";
import { AcademyProgressPanel } from "../academy/AcademyProgressPanel";

const PILLARS = ["challenges", "training", "academy", "fun"] as const;
type PillarKey = (typeof PILLARS)[number];

// Fallback when localStorage throws (e.g., restricted/private mode) so returning to the dashboard does not re-open the tour in the same session.
const sessionDismissedAccounts = new Set<string>();
// Until when each account said "later" (ms), for the same reason.
const sessionQuickCheckLater = new Map<string, number>();

/** True until the date stored with the account or in this session has passed. */
function saidLater(account: string, storedUntil: string | null | undefined): boolean {
  const now = Date.now();
  return (sessionQuickCheckLater.get(account) ?? 0) > now || Date.parse(storedUntil ?? "") > now;
}

/**
 * Changes a few fields of the signed-in student. `setUser` is for signing in: a late answer that calls it
 * during a logout would cancel that logout.
 */
function patchStudent(studentId: string | undefined, patch: Partial<Principal>) {
  useAuthStore.setState((s) => (s.user && s.user.id === studentId ? { user: { ...s.user, ...patch } } : {}));
}

export function DashboardPreviewPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["dashboard", "common", "training"]);
  const user = useAuthStore((s) => s.user);
  const account = useAccountScope();
  const [pillar, setPillar] = useState<PillarKey>("challenges");
  const [manualTourOpen, setManualTourOpen] = useState(false);
  const [dismissedAccounts, setDismissedAccounts] = useState<Record<string, boolean>>({});
  // Which account pressed the card, so another account on this device doesn't get the window.
  const [quickCheckRequestedBy, setQuickCheckRequestedBy] = useState<string | null>(null);
  // The answer lives outside React; this renders the page again after one.
  const [, setQuickCheckAnswered] = useState(0);
  const quickCheckDismissed =
    saidLater(account, user?.profileCheckLaterUntil) || isQuickCheckDismissed(account);
  const needsQuickCheck =
    user?.role === "STUDENT" &&
    !user.profileCheckedAt &&
    !quickCheckDismissed;
  // Only a new student is welcomed with a window. The others get a card on this page.
  const isNewStudent =
    !user?.hasActivity && (user?.totalSp ?? 0) === 0 && (user?.currentStreak ?? 0) === 0;
  const quickCheckOpen = needsQuickCheck && (isNewStudent || quickCheckRequestedBy === account);
  const tourDismissed =
    sessionDismissedAccounts.has(account) ||
    Boolean(dismissedAccounts[account]) ||
    isOnboardingDismissed(account);
  const shouldAutoOpenTour =
    !quickCheckOpen &&
    user?.role === "STUDENT" &&
    isNewStudent &&
    !tourDismissed;
  const tourOpen = manualTourOpen || shouldAutoOpenTour;

  const handleCloseTour = useCallback(() => {
    sessionDismissedAccounts.add(account);
    setManualTourOpen(false);
    setDismissedAccounts((prev) => ({ ...prev, [account]: true }));
    markOnboardingDismissed(account);
  }, [account]);

  const handleDismissQuickCheck = useCallback(() => {
    sessionQuickCheckLater.set(account, Date.now() + QUICK_CHECK_LATER_MS);
    setQuickCheckAnswered((n) => n + 1);
    markQuickCheckDismissed(account);
    setQuickCheckRequestedBy(null);
    const studentId = user?.id;
    apiClient
      .postponeProfileCheck()
      .then(({ profileCheckLaterUntil }) => {
        // The account may already hold an earlier date, so this device follows the server.
        sessionQuickCheckLater.set(account, Date.parse(profileCheckLaterUntil));
        markQuickCheckDismissed(account, profileCheckLaterUntil);
        patchStudent(studentId, { profileCheckLaterUntil });
      })
      .catch(() => {
        // Offline: this device remembers it, other devices ask once more.
      });
  }, [account, user?.id]);

  const handleConfirmQuickCheck = useCallback(
    (res: ProfileCheckResponse, sawTour: boolean) => {
      // One tour is enough: don't open the longer one right after it.
      if (sawTour) handleCloseTour();
      sessionQuickCheckLater.set(account, Date.now() + QUICK_CHECK_LATER_MS);
      setQuickCheckAnswered((n) => n + 1);
      markQuickCheckDismissed(account);
      patchStudent(user?.id, {
        grade: res.grade,
        schoolName: res.schoolName,
        schoolManaged: res.schoolManaged,
        preferredLocale: res.preferredLocale,
        activeCurricula: res.activeCurricula,
        profileCheckedAt: res.profileCheckedAt ?? new Date().toISOString(),
        ...(res.onboardingCompletedAt ? { onboardingCompletedAt: res.onboardingCompletedAt } : {}),
      });
    },
    [account, handleCloseTour, user?.id]
  );
  const tabRefs = useRef<Record<PillarKey, HTMLButtonElement | null>>({
    challenges: null,
    training: null,
    academy: null,
    fun: null,
  });

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % PILLARS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + PILLARS.length) % PILLARS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = PILLARS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextKey = PILLARS[nextIdx]!;
      setPillar(nextKey);
      tabRefs.current[nextKey]?.focus();
    }
  }

  const grade = user?.grade ?? 1;
  const planet = getPlanetForGrade(grade);
  const name = user?.displayName ?? "";

  const orbitQuery = useQuery({
    queryKey: ["daily-orbit-today", account, locale, grade],
    queryFn: () => apiClient.getDailyOrbitToday(locale, grade),
    retry: false,
  });

  const streakQuery = useQuery({
    queryKey: ["streak-status", account],
    queryFn: () => apiClient.getStreakStatus(),
    retry: false,
  });

  const academyQuery = useQuery({
    queryKey: ["academy-topics", account, grade, ACADEMY_ALL_CURRICULA, locale],
    queryFn: () => apiClient.getAcademyTopics(grade, locale),
    enabled: pillar === "academy" && Boolean(user),
    retry: false,
  });

  const trainingSkillsQuery = useQuery({
    queryKey: ["training-skills", account, "ALL", 0, locale],
    queryFn: () => apiClient.getSkills("ALL", 0, locale),
    enabled: pillar === "academy" && Boolean(user),
    retry: false,
  });

  const todaySp = orbitQuery.data?.todaySpBreakdown.totalToday ?? 0;
  // user.totalSp comes from student_wallets.total_sp which already includes today's SP;
  // never add todaySp on top of it (use Math.max in case wallet hydration lags behind).
  const totalSp = Math.max(user?.totalSp ?? 0, todaySp);
  const astroCoins = user?.astroCoins ?? 0;
  // Show a dash until the streak request returns: zero must only mean a real zero balance.
  const cryoShields = streakQuery.data?.cryoShields;
  const streakCount = streakQuery.data?.currentStreak ?? (user?.currentStreak ?? 0);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Student Profile Card */}
      <aside className="lg:col-span-3 space-y-4">
        <GalaxyCard className="space-y-4">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-2xl font-extrabold text-white shadow-lg"
              style={{ backgroundColor: planet.accentHex }}
            >
              {(name.slice(0, 1) || "?").toUpperCase()}
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white">
                {t("dashboard:welcome", { name })}
              </h1>
              <div className="mt-0.5 flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <span>{t("common:common.grade", { grade })}</span>
                <span>•</span>
                <Link
                  to="/$locale/exp-level"
                  params={{ locale }}
                  className="inline-flex min-h-11 items-center rounded-full bg-indigo-500/30 px-3 text-indigo-100 hover:bg-indigo-500/50"
                >
                  ⚡ {t("common:common.level", { level: user?.pilotLevel ?? 2 })}
                </Link>
              </div>
            </div>
          </div>

          <p className="rounded-xl bg-[#1E2A55]/80 px-3 py-2 text-xs font-medium text-slate-200">
            🪐 {t("dashboard:planetLabel", { planet: planet.name[locale] })}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/$locale/streak"
              params={{ locale }}
              className={galaxyButtonClass("secondary", "md", "w-full text-xs")}
            >
              {streakCount > 0 ? (
                <Flame className="h-4 w-4 text-[#F97316]" aria-hidden="true" />
              ) : (
                <CalendarDays className="h-4 w-4 text-slate-300" aria-hidden="true" />
              )}
              <span>
                {t("dashboard:orbitStreak")}: {t("dashboard:streakDays", { count: streakCount })}
              </span>
            </Link>
            <Link
              to="/$locale/report"
              params={{ locale }}
              className={galaxyButtonClass("secondary", "md", "w-full text-xs")}
            >
              📊 {t("common:nav.report")}
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setManualTourOpen(true)}
            className={galaxyButtonClass("secondary", "md", "w-full text-xs")}
          >
            🚀 {t("dashboard:onboarding.openBtn")}
          </button>
        </GalaxyCard>
      </aside>

      {/* Center 4-Pillar Hub */}
      <section className="lg:col-span-6 space-y-4">
        {user && needsQuickCheck && !isNewStudent ? (
          <GalaxyCard data-testid="quick-check-card" className="space-y-3">
            <div>
              <h2 className="text-base font-bold text-white">
                {t("dashboard:quickCheck.returningTitle", { name })}
              </h2>
              <p className="text-sm text-slate-300">{t("dashboard:quickCheck.returningSubtitle")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <GalaxyButton className="min-h-12" onClick={() => setQuickCheckRequestedBy(account)}>
                {t("dashboard:quickCheck.cardAction")}
              </GalaxyButton>
              <GalaxyButton className="min-h-12" variant="secondary" onClick={() => { handleDismissQuickCheck(); tabRefs.current[pillar]?.focus(); }}>
                {t("dashboard:quickCheck.dismiss")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        ) : null}
        <div
          role="tablist"
          aria-label={t("dashboard:pillarsLabel")}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {PILLARS.map((key, idx) => (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[key] = el;
              }}
              id={`pillar-tab-${key}`}
              role="tab"
              type="button"
              tabIndex={pillar === key ? 0 : -1}
              aria-selected={pillar === key}
              aria-controls={`pillar-panel-${key}`}
              onClick={() => setPillar(key)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`min-h-12 rounded-2xl px-3 text-sm font-bold transition-colors cursor-pointer ${
                pillar === key
                  ? "bg-[#6366F1] text-white shadow-lg shadow-indigo-500/30"
                  : "border border-indigo-400/20 bg-[#131B3A] text-slate-200 hover:bg-[#1E2A55]"
              }`}
            >
              {t(`dashboard:pillars.${key}`)}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`pillar-panel-${pillar}`}
          aria-labelledby={`pillar-tab-${pillar}`}
        >
          {pillar === "challenges" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Link to="/$locale/daily-orbit" params={{ locale }} className="block">
                <GalaxyCard className="h-full hover:border-[#FBBF24]/60 transition-colors space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold text-[#FBBF24]">
                      🪐 {t("dashboard:cards.dailyOrbitTitle")}
                    </h2>
                    <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-200 planetlogi-tabular">
                      {orbitQuery.data?.completedCount ?? 0}/10
                    </span>
                  </div>
                  <p className="text-sm text-slate-300">{t("dashboard:cards.dailyOrbitDesc")}</p>
                </GalaxyCard>
              </Link>

              <Link to="/$locale/$" params={{ locale, _splat: "super-nova" }} className="block">
                <GalaxyCard className="h-full hover:border-[#22D3EE]/60 transition-colors space-y-2">
                  <h2 className="text-lg font-bold text-[#22D3EE]">
                    ⚡ {t("dashboard:cards.superNovaTitle")}
                  </h2>
                  <p className="text-sm text-slate-300">{t("dashboard:cards.superNovaDesc")}</p>
                </GalaxyCard>
              </Link>

              <Link
                to="/$locale/$"
                params={{ locale, _splat: "star-duels" }}
                className="block sm:col-span-2"
              >
                <GalaxyCard className="hover:border-indigo-400/60 transition-colors space-y-2">
                  <h2 className="text-lg font-bold text-indigo-300">
                    ⚔️ {t("dashboard:cards.starDuelsTitle")}
                  </h2>
                  <p className="text-sm text-slate-300">{t("dashboard:cards.starDuelsDesc")}</p>
                </GalaxyCard>
              </Link>
            </div>
          ) : null}

          {pillar === "training" ? (
            <Link to="/$locale/training" params={{ locale }} className="block">
              <GalaxyCard className="hover:border-emerald-400/60 transition-colors space-y-2">
                <h2 className="text-lg font-bold text-emerald-300">
                  🌌 {t("dashboard:cards.galaxyTrainingTitle")}
                </h2>
                <p className="text-sm text-slate-300">{t("dashboard:cards.galaxyTrainingDesc")}</p>
                <div className="pt-2">
                  <span className={galaxyButtonClass("primary")}>
                    {t("training:practiceBtn")} →
                  </span>
                </div>
              </GalaxyCard>
            </Link>
          ) : null}

          {pillar === "academy" ? (
            <GalaxyCard className="space-y-3">
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-cyan-300">
                  🚀 {t("dashboard:cards.spaceAcademyTitle")}
                </h2>
                <p className="text-sm text-slate-300">{t("dashboard:cards.spaceAcademyDesc")}</p>
              </div>
              <AcademyProgressPanel
                locale={locale}
                grade={grade}
                data={academyQuery.data}
                isLoading={academyQuery.isPending}
                isError={academyQuery.isError}
                variant="dashboard"
                skillLimit={3}
                trainingSkills={trainingSkillsQuery.data?.skills}
                trainingSkillsLoading={trainingSkillsQuery.isPending}
                trainingSkillsError={trainingSkillsQuery.isError}
              />
            </GalaxyCard>
          ) : null}

          {pillar === "fun" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Link to="/$locale/$" params={{ locale, _splat: "stories" }} className="block">
                <GalaxyCard className="h-full hover:border-amber-400/60 transition-colors space-y-2">
                  <h2 className="text-lg font-bold text-amber-300">
                    📖 {t("dashboard:cards.planetStoriesTitle")}
                  </h2>
                  <p className="text-sm text-slate-300">{t("dashboard:cards.planetStoriesDesc")}</p>
                </GalaxyCard>
              </Link>
              <Link to="/$locale/$" params={{ locale, _splat: "brain-galaxy" }} className="block">
                <GalaxyCard className="h-full hover:border-pink-400/60 transition-colors space-y-2">
                  <h2 className="text-lg font-bold text-pink-300">
                    🧠 {t("dashboard:cards.brainGalaxyTitle")}
                  </h2>
                  <p className="text-sm text-slate-300">{t("dashboard:cards.brainGalaxyDesc")}</p>
                </GalaxyCard>
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      {/* Right Currency Summary Panel */}
      <aside className="lg:col-span-3 space-y-4">
        <GalaxyCard className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
            {t("dashboard:wallet.todaySp")} & {t("dashboard:wallet.astroCoins")}
          </h2>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>{t("dashboard:wallet.todaySp")}</span>
              <CurrencyPill
                kind="SP"
                value={`+${formatNumber(todaySp, locale)}`}
                label={t("common:currencies.sp")}
              />
            </div>
            <p className="text-[11px] text-slate-400">{t("dashboard:wallet.todaySpHint")}</p>
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>{t("dashboard:wallet.totalSp")}</span>
              <CurrencyPill
                kind="SP"
                value={formatNumber(totalSp, locale)}
                label={t("common:currencies.sp")}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>{t("dashboard:wallet.astroCoins")}</span>
              <CurrencyPill
                kind="AC"
                value={formatNumber(astroCoins, locale)}
                label={t("common:currencies.ac")}
              />
            </div>
          </div>
          <Link
            to="/$locale/streak"
            params={{ locale }}
            className="block rounded-xl bg-[#1E2A55]/70 p-3 text-xs text-slate-300 hover:bg-[#2A3A73]"
          >
            ❄️ {t("dashboard:wallet.cryoShields")}:{" "}
            <strong className="text-cyan-200">{cryoShields ?? "–"} / 3</strong>
          </Link>
        </GalaxyCard>

        <WeeklyGoalCard locale={locale} />
      </aside>
      {user && quickCheckOpen ? (
        <QuickProfileCheckModal
          key={user.id}
          open={quickCheckOpen}
          locale={locale}
          user={user}
          returning={!isNewStudent}
          onDismiss={handleDismissQuickCheck}
          onConfirmed={handleConfirmQuickCheck}
          focusAfterClose={() => tabRefs.current[pillar]}
        />
      ) : null}
      <OnboardingTourModal open={tourOpen} onClose={handleCloseTour} />
    </div>
  );
}
