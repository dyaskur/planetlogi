import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Check,
  Filter,
  Minus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { formatClockTime, type Locale } from "@planetlogi/i18n";
import {
  ApiError,
  type DailyOrbitPlacementAnswer,
  type DailyOrbitSession,
  type DailyOrbitSlot,
  type DailyOrbitTier,
} from "@planetlogi/api-client";
import { CurrencyPill, GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAuthStore } from "../../../store/authStore";

export function findFirstPendingSlot(slots: DailyOrbitSlot[]): number | null {
  const found = slots.find((slot) => slot.status === "PENDING");
  return found ? found.index : null;
}

export function findNextPendingSlot(
  slots: DailyOrbitSlot[],
  currentIndex: number
): number | null {
  const after = slots.find((slot) => slot.index > currentIndex && slot.status === "PENDING");
  if (after) return after.index;
  const before = slots.find((slot) => slot.index < currentIndex && slot.status === "PENDING");
  if (before) return before.index;
  return null;
}

export function DailyOrbitPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["daily-orbit", "common"]);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);
  const grade = user?.grade ?? 1;
  const sessionCacheKey = ["daily-orbit-today", user?.id ?? "guest", locale, grade] as const;

  const [placing, setPlacing] = useState(false);
  const [placementScore, setPlacementScore] = useState<number | null>(null);
  const [activeSlotIdx, setActiveSlotIdx] = useState(1);
  const [showSummary, setShowSummary] = useState(false);
  const [showTierModal, setShowTierModal] = useState(false);
  const [showCurriculaMenu, setShowCurriculaMenu] = useState(false);
  const [showChangeMenu, setShowChangeMenu] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [actionError, setActionError] = useState<"session" | "submit" | "generic" | "noReplacement" | null>(null);

  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const breakdownMenuRef = useRef<HTMLDivElement | null>(null);
  const curriculaMenuRef = useRef<HTMLDivElement | null>(null);
  const changeMenuRef = useRef<HTMLDivElement | null>(null);

  const closeAllMenus = () => {
    setShowBreakdown(false);
    setShowCurriculaMenu(false);
    setShowChangeMenu(false);
  };

  useEffect(() => {
    if (!showBreakdown && !showCurriculaMenu && !showChangeMenu) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (breakdownMenuRef.current?.contains(target)) return;
      if (curriculaMenuRef.current?.contains(target)) return;
      if (changeMenuRef.current?.contains(target)) return;
      setShowBreakdown(false);
      setShowCurriculaMenu(false);
      setShowChangeMenu(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setShowBreakdown(false);
      setShowCurriculaMenu(false);
      setShowChangeMenu(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showBreakdown, showCurriculaMenu, showChangeMenu]);

  const sessionQuery = useQuery({
    queryKey: sessionCacheKey,
    queryFn: () => apiClient.getDailyOrbitToday(locale, grade),
    retry: (failureCount, err) =>
      !(err instanceof ApiError && err.sessionExpired) && failureCount < 1,
  });

  const curriculaQuery = useQuery({
    queryKey: ["curricula", locale],
    queryFn: () => apiClient.getCurricula(locale),
    staleTime: 5 * 60 * 1000,
  });

  const streakQuery = useQuery({
    queryKey: ["streak-status", user?.id ?? "guest"],
    queryFn: () => apiClient.getStreakStatus(),
    enabled: showSummary,
  });

  const session = sessionQuery.data;

  // Start at the first PENDING slot once when data arrives; if all 10 are done, show summary.
  const initKey = session ? `${user?.id ?? "guest"}:${session.localDate}` : null;
  if (session && initKey !== null && initializedFor !== initKey) {
    setInitializedFor(initKey);
    setPlacementScore(null);
    setPlacing(false);
    const firstPending = findFirstPendingSlot(session.slots);
    if (firstPending !== null) {
      setActiveSlotIdx(firstPending);
      setShowSummary(false);
    } else {
      setShowSummary(true);
    }
  }

  const stageBreakdown = useMemo(() => {
    if (!session) return [];
    const groups = new Map<string, { stageName: string; earnedSp: number; maxSp: number }>();
    for (const slot of session.slots) {
      const existing = groups.get(slot.stageName);
      if (existing) {
        existing.earnedSp += slot.earnedSp;
        existing.maxSp += slot.rewardSp;
      } else {
        groups.set(slot.stageName, {
          stageName: slot.stageName,
          earnedSp: slot.earnedSp,
          maxSp: slot.rewardSp,
        });
      }
    }
    return Array.from(groups.values());
  }, [session]);

  const isConfirmedSessionExpired = (err: unknown) =>
    err instanceof ApiError && err.sessionExpired === true;

  // Automatic modal opening is handled exclusively by apiClient's epoch-scoped
  // onSessionExpired callback so stale 401s after re-login cannot reopen the modal.
  const handleMutationError = (err: unknown, kind: "submit" | "generic") => {
    if (isConfirmedSessionExpired(err)) {
      if (useAuthStore.getState().sessionExpired) {
        setActionError("session");
      }
    } else {
      setActionError(kind);
    }
  };

  const renderActionErrorMessage = () =>
    actionError === "session"
      ? t("daily-orbit:errorSessionExpired")
      : actionError === "noReplacement"
        ? t("daily-orbit:changeUnavailable")
      : actionError === "submit"
        ? t("daily-orbit:errorActionFailed")
        : t("daily-orbit:errorGenericAction");

  const hasVisibleActionError =
    actionError === "noReplacement" ||
    actionError === "submit" ||
    actionError === "generic" ||
    (actionError === "session" && sessionExpired);

  const submitMutation = useMutation({
    onMutate: () => setActionError(null),
    mutationFn: (vars: {
      slotIndex: number;
      answers: Record<string, string>;
      templateCode?: string;
      seed?: number;
    }) =>
      apiClient.submitDailyOrbit(vars.slotIndex, vars.answers, locale, grade, {
        templateCode: vars.templateCode,
        seed: vars.seed,
      }),
    onSuccess: (data) => {
      setActionError(null);
      queryClient.setQueryData(sessionCacheKey, data.session);
      void queryClient.invalidateQueries({ queryKey: ["streak-status"] });
      void useAuthStore.getState().hydrate();
    },
    onError: (err) => handleMutationError(err, "submit"),
  });

  const skipMutation = useMutation({
    onMutate: () => setActionError(null),
    mutationFn: (slotIndex: number) => apiClient.skipDailyOrbit(slotIndex, locale, grade),
    onSuccess: (data) => {
      setActionError(null);
      queryClient.setQueryData(sessionCacheKey, data.session);
      void useAuthStore.getState().hydrate();
    },
    onError: (err) => handleMutationError(err, "generic"),
  });

  const changeMutation = useMutation({
    onMutate: () => setActionError(null),
    mutationFn: (vars: { slotIndex: number; mode: "easier" | "harder" | "topic"; previewToken: string }) =>
      apiClient.changeDailyOrbitQuestion(vars.slotIndex, vars.mode, vars.previewToken, locale, grade),
    onSuccess: (data) => {
      setActionError(null);
      queryClient.setQueryData(sessionCacheKey, data.session);
      setShowChangeMenu(false);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 400 && (err.message.includes("no replacement question") || err.detail?.includes("no replacement question"))) {
        setActionError("noReplacement");
        void queryClient.invalidateQueries({ queryKey: sessionCacheKey });
      } else {
        handleMutationError(err, "generic");
        void queryClient.invalidateQueries({ queryKey: sessionCacheKey });
      }
    },
  });

  const reconcileSessionUpdate = (prev: DailyOrbitSession | undefined, incoming: DailyOrbitSession): DailyOrbitSession => {
    if (!prev || prev.localDate !== incoming.localDate) {
      return incoming;
    }
    const mergedSlots = incoming.slots.map((slot, idx) => {
      const prevSlot = prev.slots[idx];
      if (prevSlot && prevSlot.status !== "PENDING" && slot.status === "PENDING") {
        return prevSlot;
      }
      return slot;
    });
    return {
      ...incoming,
      slots: mergedSlots,
      completedCount: Math.max(prev.completedCount, incoming.completedCount),
      correctCount: Math.max(prev.correctCount, incoming.correctCount),
      totalSpEarned: Math.max(prev.totalSpEarned, incoming.totalSpEarned),
      completionBonusAwarded: prev.completionBonusAwarded || incoming.completionBonusAwarded,
      changeQuestionUsed: Math.max(prev.changeQuestionUsed, incoming.changeQuestionUsed),
    };
  };

  const tierMutation = useMutation({
    onMutate: () => setActionError(null),
    mutationFn: (tier: DailyOrbitTier) => apiClient.setDailyOrbitTier(tier, locale, grade),
    onSuccess: (updatedSession) => {
      setActionError(null);
      queryClient.setQueryData<DailyOrbitSession>(sessionCacheKey, (prev) => reconcileSessionUpdate(prev, updatedSession));
      setShowTierModal(false);
    },
    onError: (err) => handleMutationError(err, "generic"),
  });

  const curriculaMutation = useMutation({
    onMutate: () => setActionError(null),
    mutationFn: (curricula: string[]) => apiClient.setDailyOrbitCurricula(curricula, locale, grade),
    onSuccess: (updatedSession) => {
      setActionError(null);
      queryClient.setQueryData<DailyOrbitSession>(sessionCacheKey, (prev) => reconcileSessionUpdate(prev, updatedSession));
    },
    onError: (err) => handleMutationError(err, "generic"),
  });

  if (sessionQuery.isError && !session) {
    const authErr = isConfirmedSessionExpired(sessionQuery.error);
    return (
      <GalaxyCard className="mx-auto max-w-2xl text-center py-12 space-y-4">
        <p role="alert" className="text-sm font-semibold text-rose-200">
          {authErr ? t("daily-orbit:errorSessionExpired") : t("daily-orbit:errorLoadFailed")}
        </p>
        <div className="flex justify-center">
          {authErr ? (
            <GalaxyButton onClick={() => openLoginModal()}>
              {t("daily-orbit:signInAction")}
            </GalaxyButton>
          ) : (
            <GalaxyButton variant="secondary" onClick={() => void sessionQuery.refetch()}>
              {t("common:common.retry")}
            </GalaxyButton>
          )}
        </div>
      </GalaxyCard>
    );
  }

  if (sessionQuery.isLoading || !session) {
    return (
      <GalaxyCard className="mx-auto max-w-3xl text-center py-12">
        <p className="text-slate-300">{t("common:common.loading")}</p>
      </GalaxyCard>
    );
  }

  if (!session.isOpen) {
    return (
      <GalaxyCard className="mx-auto max-w-2xl text-center py-12 space-y-3">
        <p className="text-4xl">🌙</p>
        <h1 className="text-2xl font-extrabold text-white">{t("daily-orbit:closedTitle")}</h1>
        <p className="text-sm text-slate-300">{t("daily-orbit:closedBody")}</p>
        {session.nextOpenDate && session.nextOpenTime ? (
          <p className="text-base font-bold text-amber-200">
            {t(session.nextOpenDate === session.localDate ? "daily-orbit:opensToday" : "daily-orbit:opensTomorrow", {
              time: formatClockTime(session.nextOpenTime, locale),
            })}
          </p>
        ) : null}
      </GalaxyCard>
    );
  }

  if (placing && session.placementAvailable) {
    return (
      <Placement
        key={sessionCacheKey.join("-")}
        locale={locale}
        grade={grade}
        onExit={() => setPlacing(false)}
        onComplete={(updated, correct) => {
          queryClient.setQueryData(sessionCacheKey, updated);
          setPlacementScore(correct);
          setPlacing(false);
          setActiveSlotIdx(1);
        }}
      />
    );
  }

  const activeSlot = session.slots[activeSlotIdx - 1] ?? session.slots[0]!;
  const nextPendingIdx = findNextPendingSlot(session.slots, activeSlot.index);
  const allAnswered = session.slots.every((s) => s.status !== "PENDING");
  const wrongSlots = session.slots.filter((s) => s.status === "WRONG");
  const suggestedWrongSlot = wrongSlots[0] ?? null;
  const changeRemaining = Math.max(0, session.changeQuestionLimit - session.changeQuestionUsed);
  const curriculaOptions = curriculaQuery.data?.curricula ?? [];
  const onlyOneCurriculumSelected = session.activeCurricula.length <= 1;

  function openSlot(index: number) {
    closeAllMenus();
    setShowSummary(false);
    setActiveSlotIdx(index);
  }

  function toggleCurriculum(code: string) {
    if (!session) return;
    const exists = session.activeCurricula.includes(code);
    if (exists && session.activeCurricula.length <= 1) return;
    const next = exists
      ? session.activeCurricula.filter((c) => c !== code)
      : [...session.activeCurricula, code];
    if (next.length > 0) {
      curriculaMutation.mutate(next);
    }
  }

  return (
    <div className="space-y-5">
      {session.placementAvailable ? (
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-200">{t("daily-orbit:placementIntro")}</p>
          <GalaxyButton className="min-h-12" onClick={() => setPlacing(true)}>
            {t("daily-orbit:placementStart")}
          </GalaxyButton>
        </GalaxyCard>
      ) : placementScore !== null && session.completedCount === 0 ? (
        <p role="status" className="font-bold text-cyan-200">
          {t("daily-orbit:placementResult", { correct: placementScore })}
        </p>
      ) : null}
      {/* Header & Controls Bar */}
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">🪐 {t("daily-orbit:title")}</h1>
            <p className="text-sm text-slate-300">{t("daily-orbit:subtitle")}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Today's SP Breakdown Dropdown */}
            <div className="relative" ref={breakdownMenuRef}>
              <button
                type="button"
                aria-expanded={showBreakdown}
                onClick={() => {
                  setShowCurriculaMenu(false);
                  setShowChangeMenu(false);
                  setShowBreakdown((b) => !b);
                }}
                className="min-h-11 rounded-xl border border-amber-400/35 bg-amber-400/15 px-3 text-sm font-bold text-amber-200 cursor-pointer"
              >
                ★ {session.todaySpBreakdown.totalToday} SP ▾
              </button>
              {showBreakdown ? (
                <div className="absolute right-0 z-30 mt-2 w-60 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-3 text-xs space-y-2 shadow-2xl">
                  <p className="font-bold text-white">{t("daily-orbit:todayBreakdown")}</p>
                  <div className="flex justify-between text-slate-300">
                    <span>{t("daily-orbit:breakdownDaily")}</span>
                    <strong>{session.todaySpBreakdown.dailyOrbit} SP</strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>{t("daily-orbit:breakdownDuels")}</span>
                    <strong>{session.todaySpBreakdown.starDuels} SP</strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>{t("daily-orbit:breakdownSunday")}</span>
                    <strong>{session.todaySpBreakdown.sundayMeteor} SP</strong>
                  </div>
                  <hr className="border-indigo-400/20" />
                  <div className="flex justify-between text-amber-300 font-bold">
                    <span>{t("daily-orbit:breakdownTotal")}</span>
                    <span>{session.todaySpBreakdown.totalToday} SP</span>
                  </div>
                </div>
              ) : null}
            </div>

            <GalaxyButton
              variant="secondary"
              onClick={() => {
                closeAllMenus();
                setActionError(null);
                setShowTierModal(true);
              }}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>{t(`daily-orbit:tiers.${session.tier}`)}</span>
            </GalaxyButton>

            <div className="relative" ref={curriculaMenuRef}>
              <GalaxyButton
                variant="secondary"
                aria-expanded={showCurriculaMenu}
                onClick={() => {
                  setShowBreakdown(false);
                  setShowChangeMenu(false);
                  setShowCurriculaMenu((v) => !v);
                }}
              >
                <Filter className="h-4 w-4" aria-hidden="true" />
                <span>{t("daily-orbit:curriculaButton")}</span>
              </GalaxyButton>
              {showCurriculaMenu ? (
                <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-3 shadow-2xl space-y-2">
                  {curriculaQuery.isLoading ? (
                    <p className="px-2 py-1 text-xs text-slate-300">{t("common:common.loading")}</p>
                  ) : curriculaOptions.length > 0 ? (
                    <>
                      {curriculaOptions.map((opt) => {
                        const checked = session.activeCurricula.includes(opt.code);
                        const disabled = checked && onlyOneCurriculumSelected;
                        return (
                          <label
                            key={opt.code}
                            className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-sm text-slate-200 ${
                              disabled ? "opacity-75 cursor-not-allowed" : "hover:bg-white/5 cursor-pointer"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleCurriculum(opt.code)}
                            />
                            <span>{opt.name}</span>
                          </label>
                        );
                      })}
                      {onlyOneCurriculumSelected ? (
                        <p className="px-2 pt-1 text-xs font-medium text-amber-200">
                          {t("daily-orbit:selectAtLeastOne")}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="px-2 py-1 text-xs text-rose-200">{t("daily-orbit:errorGenericAction")}</p>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {session.curriculaFilled ? (
          <p className="text-sm text-slate-300">{t("daily-orbit:curriculaFilled")}</p>
        ) : null}

        {/* 10-Question Cosmic Progression Path (Circles -> Hexagons -> Stars) */}
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {session.slots.map((slot) => {
            const isCurrent = !showSummary && slot.index === activeSlot.index;
            const statusTone =
              slot.status === "CORRECT"
                ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
                : slot.status === "WRONG"
                  ? "bg-red-500/25 border-red-400 text-red-200"
                  : slot.status === "SKIPPED"
                    ? "bg-slate-600/30 border-slate-400 text-slate-300"
                    : "bg-[#1E2A55] border-indigo-400/30 text-slate-200";
            const shapeIcon =
              slot.nodeShape === "star" ? "★" : slot.nodeShape === "hexagon" ? "⬡" : "●";
            const spValue = slot.status === "CORRECT" ? slot.earnedSp : slot.rewardSp;
            const ariaLabel = t("daily-orbit:slotAriaLabel", {
              index: slot.index,
              status: t(`daily-orbit:slotStatus.${slot.status}`),
              sp: spValue,
            });

            return (
              <button
                key={slot.index}
                type="button"
                aria-label={ariaLabel}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => openSlot(slot.index)}
                className={`relative flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 px-1 text-xs font-bold transition-all cursor-pointer ${statusTone} ${
                  isCurrent ? "ring-2 ring-[#22D3EE] scale-105" : ""
                }`}
              >
                {slot.status === "CORRECT" ? (
                  <Check
                    className="absolute right-1 top-1 h-3.5 w-3.5 text-emerald-300"
                    aria-hidden="true"
                  />
                ) : slot.status === "WRONG" ? (
                  <X
                    className="absolute right-1 top-1 h-3.5 w-3.5 text-rose-300"
                    aria-hidden="true"
                  />
                ) : slot.status === "SKIPPED" ? (
                  <Minus
                    className="absolute right-1 top-1 h-3.5 w-3.5 text-slate-200"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="text-[11px] opacity-80">
                  {shapeIcon} {t("questionShort", { index: slot.index })}
                </span>
                <span className="text-[10px] text-amber-300">{slot.rewardSp} SP</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {session.completionBonusAwarded ? (
            <div className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-4 py-2 text-sm font-bold text-emerald-200">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{t("daily-orbit:completionBonus")}</span>
            </div>
          ) : null}
          {allAnswered && !showSummary ? (
            <GalaxyButton
              variant="gold"
              onClick={() => {
                closeAllMenus();
                setShowSummary(true);
              }}
            >
              {t("daily-orbit:viewResults")}
            </GalaxyButton>
          ) : null}
        </div>
      </GalaxyCard>

      {/* Action Error Banner (rendered inside open tier dialog when modal is visible) */}
      {hasVisibleActionError && !showTierModal ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200"
        >
          {renderActionErrorMessage()}
        </div>
      ) : null}

      {showSummary ? (
        <GalaxyCard className="space-y-6" data-testid="daily-orbit-summary">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-extrabold text-white">
                {t("daily-orbit:summary.title")}
              </h2>
              <p className="text-lg font-bold text-emerald-300">
                {t("daily-orbit:summary.score", {
                  correct: session.correctCount,
                  total: session.slots.length,
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CurrencyPill kind="SP" value={`+${session.totalSpEarned}`} label="SP" />
              {session.completionBonusAwarded ? (
                <CurrencyPill
                  kind="AC"
                  value={t("daily-orbit:summary.bonusCoinsValue", { coins: 5 })}
                />
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {/* SP by Stage */}
            <div className="rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-4 space-y-2">
              <h3 className="text-sm font-bold text-white">
                {t("daily-orbit:summary.spByStage")}
              </h3>
              <ul className="space-y-1.5 text-sm">
                {stageBreakdown.map((stage) => (
                  <li key={stage.stageName} className="flex items-center justify-between text-slate-200">
                    <span>{stage.stageName}</span>
                    <strong className="text-amber-300 planetlogi-tabular">
                      {stage.earnedSp}/{stage.maxSp} SP
                    </strong>
                  </li>
                ))}
              </ul>
            </div>

            {/* Bonus Coins & Streak */}
            <div className="rounded-2xl border border-indigo-400/25 bg-[#131B3A] p-4 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">{t("daily-orbit:summary.bonusCoins")}</span>
                <strong className="text-cyan-300">
                  {session.completionBonusAwarded
                    ? t("daily-orbit:summary.bonusCoinsValue", { coins: 5 })
                    : t("daily-orbit:summary.bonusCoinsNone")}
                </strong>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">{t("daily-orbit:summary.streakLabel")}</span>
                <strong className="text-amber-300">
                  {streakQuery.data
                    ? t("daily-orbit:summary.streakDays", { count: streakQuery.data.currentStreak })
                    : "—"}
                </strong>
              </div>
              <div className="border-t border-indigo-400/20 pt-2 text-xs text-slate-300">
                <p className="font-semibold text-white">
                  {t("daily-orbit:summary.nextOrbitLabel")}
                </p>
                <p>{t("daily-orbit:summary.nextOrbitTime")}</p>
              </div>
            </div>

            {/* Recommended Next Step */}
            <div className="rounded-2xl border border-cyan-400/30 bg-cyan-500/10 p-4 space-y-3">
              <h3 className="text-sm font-bold text-white">
                {t("daily-orbit:summary.suggestionTitle")}
              </h3>
              {suggestedWrongSlot ? (
                <>
                  <p className="text-sm text-slate-200">
                    {t("daily-orbit:summary.suggestionPractice", {
                      skill:
                        suggestedWrongSlot.question.skillName ||
                        suggestedWrongSlot.question.skillCode,
                    })}
                  </p>
                  <a
                    href={`/${locale}/training?grade=${grade}&skill=${encodeURIComponent(
                      suggestedWrongSlot.question.skillCode
                    )}`}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-amber-400 px-4 text-sm font-extrabold text-slate-950 hover:bg-amber-300"
                  >
                    {t("daily-orbit:summary.practiceAction")} →
                  </a>
                </>
              ) : session.correctCount === session.slots.length ? (
                <p className="text-sm text-emerald-200">{t("daily-orbit:summary.allCorrect")}</p>
              ) : (
                <p className="text-sm text-slate-300">{t("daily-orbit:summary.score", { correct: session.correctCount, total: session.slots.length })}</p>
              )}
            </div>
          </div>

          {/* Wrong Questions Review List */}
          {wrongSlots.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-base font-bold text-white">
                {t("daily-orbit:summary.wrongTitle")}
              </h3>
              <ul className="divide-y divide-indigo-400/20 rounded-2xl border border-indigo-400/25 bg-[#131B3A]">
                {wrongSlots.map((slot) => (
                  <li
                    key={slot.index}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">
                        Q{slot.index} · {slot.stageName}
                      </p>
                      <p className="text-xs text-slate-300 truncate">{slot.question.stem}</p>
                    </div>
                    <GalaxyButton
                      variant="secondary"
                      onClick={() => openSlot(slot.index)}
                    >
                      {t("daily-orbit:summary.viewSolution")}
                    </GalaxyButton>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </GalaxyCard>
      ) : (
        /* Active Slot Question Player */
        <QuestionPlayer
          mode="DAILY_ORBIT"
          locale={locale}
          question={activeSlot.question}
          locked={activeSlot.status !== "PENDING"}
          isCorrect={
            activeSlot.status === "PENDING" ? null : activeSlot.status === "CORRECT"
          }
          submittedAnswer={activeSlot.submittedAnswer}
          workedSolution={activeSlot.workedSolution ?? null}
          submitting={submitMutation.isPending}
          onSubmit={async (answers) => {
            await submitMutation.mutateAsync({
              slotIndex: activeSlot.index,
              answers,
              templateCode: activeSlot.question.templateCode,
              seed: activeSlot.question.seed,
            });
          }}
          onSkip={async () => {
            await skipMutation.mutateAsync(activeSlot.index);
          }}
          onNext={() => {
            closeAllMenus();
            if (nextPendingIdx !== null) {
              setActiveSlotIdx(nextPendingIdx);
            } else {
              setShowSummary(true);
            }
          }}
          nextLabel={nextPendingIdx === null ? t("daily-orbit:viewResults") : undefined}
          extraHeaderActions={
            activeSlot.status === "PENDING" ? (
              <div className="relative" ref={changeMenuRef}>
                <button
                  type="button"
                  aria-expanded={showChangeMenu}
                  disabled={changeRemaining === 0 || changeMutation.isPending}
                  onClick={() => {
                    setShowBreakdown(false);
                    setShowCurriculaMenu(false);
                    setShowChangeMenu((v) => !v);
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {t("daily-orbit:changeQuestion")} ({changeRemaining}/{session.changeQuestionLimit})
                  </span>
                </button>
                {showChangeMenu ? (
                  <div className="absolute right-0 z-30 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    {(
                      [
                        ["easier", t("daily-orbit:changeEasier")],
                        ["harder", t("daily-orbit:changeHarder")],
                        ["topic", t("daily-orbit:changeTopic")],
                      ] as const
                    ).filter(([mode]) => activeSlot.replacementOptions?.[mode] != null && activeSlot.replacementTokens?.[mode]).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        disabled={changeMutation.isPending}
                        onClick={() =>
                          changeMutation.mutate({ slotIndex: activeSlot.index, mode, previewToken: activeSlot.replacementTokens?.[mode] ?? "" })
                        }
                        className="flex w-full min-h-11 items-center rounded-lg px-3 text-left text-xs font-semibold text-slate-800 hover:bg-indigo-50 cursor-pointer"
                      >
                        {label} · {t("daily-orbit:changeReward", { reward: activeSlot.replacementOptions?.[mode] })}
                      </button>
                    ))}
                    {Object.keys(activeSlot.replacementOptions ?? {}).length === 0 ? <p className="p-3 text-xs text-slate-700">{t("daily-orbit:changeUnavailable")}</p> : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <CurrencyPill
                kind="SP"
                tone="onLight"
                value={`+${activeSlot.earnedSp}`}
                label="SP"
              />
            )
          }
        />
      )}

      {/* 4-Tier Difficulty Modal */}
      {showTierModal ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <GalaxyCard className="max-w-md w-full space-y-4">
            <h2 className="text-lg font-extrabold text-white">{t("daily-orbit:tierButton")}</h2>
            {hasVisibleActionError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-sm font-semibold text-rose-200"
              >
                {renderActionErrorMessage()}
              </div>
            ) : null}
            <div className="space-y-2">
              {(["ELEMENTARY", "INTERMEDIATE", "ADVANCED", "MASTER"] as const).map((tier) => {
                const unlocked = session.unlockedTiers.includes(tier);
                return (
                  <button
                    key={tier}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => tierMutation.mutate(tier)}
                    className={`flex w-full min-h-12 items-center justify-between rounded-xl border px-4 text-sm font-bold cursor-pointer ${
                      session.tier === tier
                        ? "border-[#22D3EE] bg-[#6366F1]/30 text-white"
                        : "border-indigo-400/25 bg-[#1E2A55] text-slate-200 disabled:opacity-45"
                    }`}
                  >
                    <span>{t(`daily-orbit:tiers.${tier}`)}</span>
                    <span>{unlocked ? "✓" : "🔒"}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end">
              <GalaxyButton
                variant="secondary"
                onClick={() => {
                  setActionError(null);
                  setShowTierModal(false);
                }}
              >
                {t("common:common.close")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        </div>
      ) : null}
    </div>
  );
}

function Placement({ locale, grade, onExit, onComplete }: {
  locale: Locale;
  grade: number;
  onExit: () => void;
  onComplete: (session: DailyOrbitSession, correct: number) => void;
}) {
  const { t } = useTranslation("daily-orbit");
  const queryClient = useQueryClient();
  const [answers, setAnswers] = useState<DailyOrbitPlacementAnswer[]>([]);
  const userId = useAuthStore((s) => s.user?.id);
  const preview = useQuery({
    queryKey: ["daily-orbit-placement", userId, locale, grade],
    queryFn: () => apiClient.getDailyOrbitPlacement(locale, grade),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  const submit = useMutation({
    mutationFn: (batch: DailyOrbitPlacementAnswer[]) =>
      apiClient.submitDailyOrbitPlacement(batch, locale, grade),
    onSuccess: (result) => onComplete(result.session, result.correct),
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        setAnswers([]);
        void queryClient.invalidateQueries({ queryKey: ["daily-orbit-today"] });
        onExit();
      }
    },
  });
  const questions = preview.data?.questions ?? [];
  const question = questions[answers.length];
  return (
    <div className="space-y-4" aria-busy={preview.isPending || submit.isPending}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-white">
          {question ? t("placementProgress", { current: answers.length + 1, total: questions.length }) : t("placementStart")}
        </h2>
        <GalaxyButton variant="secondary" className="min-h-12" disabled={submit.isPending} onClick={onExit}>
          {t("placementExit")}
        </GalaxyButton>
      </div>
      {preview.isError || submit.isError ? <p role="alert">{t("errorGenericAction")}</p> : null}
      {question ? (
        <QuestionPlayer
          mode="DAILY_ORBIT"
          locale={locale}
          question={question}
          hintsEnabled={false}
          submitting={submit.isPending}
          onSubmit={(draft) => {
            const batch = [...answers, { questionId: question.id, answers: draft }];
            if (batch.length === questions.length) submit.mutate(batch);
            else setAnswers(batch);
          }}
        />
      ) : null}
    </div>
  );
}
