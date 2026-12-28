import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, CheckCircle2, Pause, Play, Timer, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import {
  ApiError,
  type DifficultyFilter,
  type RenderedQuestion,
  type SpeedDrillView as SpeedDrillDTO,
} from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient } from "../../../store/authStore";
import { registerLocaleSwitchGuard } from "../../../store/navigationGuard";

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function buildInitialDraft(q: RenderedQuestion): Record<string, string> {
  if (q.parts && q.parts.length > 0) {
    const out: Record<string, string> = {};
    for (const part of q.parts) out[part.key] = "";
    return out;
  }
  return {};
}

function firstBlankKey(q: RenderedQuestion, answers: Record<string, string>): string | null {
  if (q.inputType === "mcq" && q.options) return answers.choice?.trim() ? null : "choice";
  const keys = q.parts && q.parts.length > 0 ? q.parts.map((part) => part.key) : ["answer"];
  return keys.find((key) => !answers[key]?.trim()) ?? null;
}

export function SpeedDrillView({
  locale,
  grade,
  curriculum,
  difficulty,
  onBackToSkills,
}: {
  locale: Locale;
  grade: number;
  curriculum: string;
  difficulty: DifficultyFilter;
  onBackToSkills: () => void;
}) {
  const { t } = useTranslation(["training", "common", "player"]);
  const queryClient = useQueryClient();

  const [durationSec, setDurationSec] = useState<120 | 300>(120);
  const [drill, setDrill] = useState<SpeedDrillDTO | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lastFeedback, setLastFeedback] = useState<"correct" | "wrong" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [answerRequired, setAnswerRequired] = useState(false);
  const answerInputRefs = useRef<Record<string, HTMLInputElement | HTMLButtonElement | null>>({});
  const [reviewFilter, setReviewFilter] = useState<"ALL" | "FLAGGED">("ALL");
  const [tickRemaining, setTickRemaining] = useState<{
    drillId: string;
    serverNow: string;
    rem: number;
  } | null>(null);
  const serverDeadlineOffsetRef = useRef<number>(0);

  // Any change to the draft, including moving to another question, clears the
  // "type your answer first" notice.
  function updateAnswers(next: Parameters<typeof setAnswers>[0]) {
    setAnswerRequired(false);
    setAnswers(next);
  }

  const isRunning = drill?.status === "ACTIVE" || drill?.status === "PAUSED";
  const isFinished = drill?.status === "COMPLETED" || drill?.status === "EXPIRED";
  const displayRemaining =
    drill &&
    drill.status === "ACTIVE" &&
    tickRemaining?.drillId === drill.drillId &&
    tickRemaining.serverNow === drill.serverNow
      ? tickRemaining.rem
      : (drill?.remainingSec ?? 0);

  // Sync display countdown strictly from the server-computed remainingSec + serverNow.
  useEffect(() => {
    if (!drill || drill.status !== "ACTIVE") return;
    const serverNowMs = Date.parse(drill.serverNow);
    const deadlineMs = Date.parse(drill.deadlineAt);
    if (Number.isFinite(serverNowMs) && Number.isFinite(deadlineMs)) {
      serverDeadlineOffsetRef.current = deadlineMs - (serverNowMs - Date.now());
    } else {
      serverDeadlineOffsetRef.current = Date.now() + drill.remainingSec * 1000;
    }
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((serverDeadlineOffsetRef.current - Date.now()) / 1000));
      setTickRemaining({ drillId: drill.drillId, serverNow: drill.serverNow, rem });
      if (rem === 0) {
        window.clearInterval(id);
        void apiClient
          .finishSpeedDrill(drill.drillId, locale)
          .then((finished) => {
            setDrill(finished);
            void queryClient.invalidateQueries({ queryKey: ["weekly-goal"] });
          })
          .catch(() => {
            // Keep calm UI; next action reconciles against server.
          });
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [drill, locale, queryClient]);

  useEffect(() => {
    if (!isRunning) return;
    return registerLocaleSwitchGuard(() => window.confirm(t("training:leavePracticeConfirm")));
  }, [isRunning, t]);

  const startMutation = useMutation({
    mutationFn: () =>
      apiClient.startSpeedDrill({
        grade,
        durationSec,
        curriculum,
        difficulty,
        locale,
      }),
    onSuccess: (started) => {
      setErrorMsg(null);
      setLastFeedback(null);
      setDrill(started);
      setQIdx(0);
      updateAnswers(started.questions[0] ? buildInitialDraft(started.questions[0]) : {});
      setReviewFilter("ALL");
    },
    onError: () => {
      setErrorMsg(t("training:speedDrill.errorGeneric"));
    },
  });

  const pauseMutation = useMutation({
    mutationFn: () => apiClient.pauseSpeedDrill(drill!.drillId, locale),
    onSuccess: (updated) => {
      setErrorMsg(null);
      setDrill(updated);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.detail?.includes("pause limit")) {
        setErrorMsg(t("training:speedDrill.errorPauseLimit"));
      } else if (err instanceof ApiError && err.detail?.includes("deadline")) {
        setErrorMsg(t("training:speedDrill.errorExpired"));
        void apiClient.finishSpeedDrill(drill!.drillId, locale).then(setDrill).catch(() => {});
      } else {
        setErrorMsg(t("training:speedDrill.errorGeneric"));
      }
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => apiClient.resumeSpeedDrill(drill!.drillId, locale),
    onSuccess: (updated) => {
      setErrorMsg(null);
      setDrill(updated);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.detail?.includes("deadline")) {
        setErrorMsg(t("training:speedDrill.errorExpired"));
        void apiClient.finishSpeedDrill(drill!.drillId, locale).then(setDrill).catch(() => {});
      } else {
        setErrorMsg(t("training:speedDrill.errorGeneric"));
      }
    },
  });

  const finishMutation = useMutation({
    mutationFn: () => apiClient.finishSpeedDrill(drill!.drillId, locale),
    onSuccess: (finished) => {
      setErrorMsg(null);
      setDrill(finished);
      void queryClient.invalidateQueries({ queryKey: ["weekly-goal"] });
      void queryClient.invalidateQueries({ queryKey: ["training-skills"] });
    },
    onError: () => {
      setErrorMsg(t("training:speedDrill.errorGeneric"));
    },
  });

  const answerMutation = useMutation({
    mutationFn: (vars: { questionIndex: number; submitted: Record<string, string> }) =>
      apiClient.submitSpeedDrillAnswer(drill!.drillId, vars.questionIndex, vars.submitted, locale),
    onSuccess: (res) => {
      setErrorMsg(null);
      setLastFeedback(res.isCorrect ? "correct" : "wrong");
      void queryClient.invalidateQueries({ queryKey: ["weekly-goal"] });
      void queryClient.invalidateQueries({ queryKey: ["training-skills"] });

      setDrill((prev) => {
        if (!prev) return prev;
        const answeredSet = new Set(prev.answeredIndexes);
        answeredSet.add(res.questionIndex);
        const correctSet = new Set(prev.correctIndexes);
        if (res.isCorrect) correctSet.add(res.questionIndex);
        return {
          ...prev,
          totalAnswered: res.totalAnswered,
          correctCount: res.correctCount,
          remainingSec: res.remainingSec,
          serverNow: res.serverNow,
          answeredIndexes: Array.from(answeredSet),
          correctIndexes: Array.from(correctSet),
        };
      });

      const nextIdx = qIdx + 1;
      if (drill && nextIdx < drill.questions.length) {
        setQIdx(nextIdx);
        updateAnswers(buildInitialDraft(drill.questions[nextIdx]!));
      } else if (drill) {
        finishMutation.mutate();
      }
    },
    onError: (err) => {
      if (err instanceof ApiError && err.detail?.includes("deadline")) {
        setErrorMsg(t("training:speedDrill.errorExpired"));
        if (drill) {
          void apiClient.finishSpeedDrill(drill.drillId, locale).then(setDrill).catch(() => {});
        }
      } else {
        setErrorMsg(t("training:speedDrill.errorGeneric"));
      }
    },
  });

  const bookmarkMutation = useMutation({
    mutationFn: (vars: { questionIndex: number; bookmarked: boolean }) =>
      apiClient.bookmarkSpeedDrillQuestion(drill!.drillId, vars.questionIndex, vars.bookmarked),
    onSuccess: (res) => {
      setDrill((prev) =>
        prev ? { ...prev, bookmarkedIndexes: res.bookmarkedIndexes } : prev
      );
    },
    onError: () => {
      setErrorMsg(t("training:bookmark.toggleError"));
    },
  });

  const currentQuestion = drill?.questions[qIdx];
  const isCurrentBookmarked = drill
    ? drill.bookmarkedIndexes.includes(qIdx + 1)
    : false;
  const calmProgressPct = drill
    ? Math.min(100, Math.max(0, (displayRemaining / drill.durationSec) * 100))
    : 100;
  const lowTimeCalm = drill?.status === "ACTIVE" && displayRemaining <= 30 && displayRemaining > 0;

  const reviewItems = useMemo(() => {
    const list = drill?.reviewItems ?? [];
    if (reviewFilter === "FLAGGED") return list.filter((item) => item.bookmarked);
    return list;
  }, [drill?.reviewItems, reviewFilter]);

  if (!drill) {
    return (
      <GalaxyCard className="space-y-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-xl font-extrabold text-white">
            <Timer className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
            <span>{t("training:speedDrill.title")}</span>
          </h2>
          <p className="text-sm text-slate-300">{t("training:speedDrill.subtitle")}</p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-cyan-200">
            {t("training:speedDrill.durationLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {([120, 300] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setDurationSec(sec)}
                className={`min-h-11 rounded-xl border-2 px-4 text-sm font-bold cursor-pointer ${
                  durationSec === sec
                    ? "border-[#22D3EE] bg-[#6366F1]/30 text-white"
                    : "border-indigo-400/20 bg-[#1E2A55] text-slate-200 hover:border-indigo-400/50"
                }`}
              >
                {sec === 120
                  ? t("training:speedDrill.duration2m")
                  : t("training:speedDrill.duration5m")}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#0B1026]/60 px-4 py-3 text-xs text-slate-200 space-y-1">
          <p className="font-bold text-cyan-200">{t("training:speedDrill.scopeLabel")}</p>
          <p>
            {t("training:speedDrill.scopeMixed", { grade })} •{" "}
            {t(`training:difficulty.${difficulty}`)}
          </p>
        </div>

        {errorMsg ? (
          <p role="alert" className="text-sm font-bold text-red-300">
            {errorMsg}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <GalaxyButton
            className="min-h-12"
            disabled={startMutation.isPending}
            onClick={() => startMutation.mutate()}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>{t("training:speedDrill.startBtn")}</span>
          </GalaxyButton>
          <GalaxyButton variant="secondary" className="min-h-12" onClick={onBackToSkills}>
            {t("training:backToSkills")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    );
  }

  if (isFinished) {
    return (
      <div className="space-y-4">
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold text-white">
              {drill.status === "EXPIRED"
                ? t("training:speedDrill.summaryExpiredTitle")
                : t("training:speedDrill.summaryTitle")}
            </h2>
            <div className="flex flex-wrap gap-2">
              <GalaxyButton className="min-h-11" onClick={() => setDrill(null)}>
                {t("training:speedDrill.startAnotherBtn")}
              </GalaxyButton>
              <GalaxyButton variant="secondary" className="min-h-11" onClick={onBackToSkills}>
                {t("training:backToSkills")}
              </GalaxyButton>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-[#0B1026]/70 p-3 text-center">
              <p className="text-xs text-slate-400">{t("training:speedDrill.statAnswered")}</p>
              <p className="mt-1 text-2xl font-extrabold text-white planetlogi-tabular">
                {drill.totalAnswered}
              </p>
            </div>
            <div className="rounded-xl bg-[#0B1026]/70 p-3 text-center">
              <p className="text-xs text-slate-400">{t("training:speedDrill.statCorrect")}</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-300 planetlogi-tabular">
                {drill.correctCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#0B1026]/70 p-3 text-center">
              <p className="text-xs text-slate-400">{t("training:speedDrill.statAccuracy")}</p>
              <p className="mt-1 text-2xl font-extrabold text-cyan-200 planetlogi-tabular">
                {drill.accuracyPct}%
              </p>
            </div>
            <div className="rounded-xl bg-[#0B1026]/70 p-3 text-center">
              <p className="text-xs text-slate-400">{t("training:speedDrill.statPace")}</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-200 planetlogi-tabular">
                {drill.questionsPerMin}
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-cyan-300">
                {t("training:speedDrill.reviewHeading")}
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setReviewFilter("ALL")}
                  className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                    reviewFilter === "ALL"
                      ? "bg-[#22D3EE] text-slate-950"
                      : "bg-[#1E2A55] text-slate-200"
                  }`}
                >
                  {t("training:speedDrill.reviewAll", {
                    count: drill.reviewItems?.length ?? 0,
                  })}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("FLAGGED")}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                    reviewFilter === "FLAGGED"
                      ? "bg-amber-400 text-slate-950"
                      : "bg-[#1E2A55] text-amber-200"
                  }`}
                >
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                  {t("training:speedDrill.reviewFlagged", {
                    count: drill.bookmarkedIndexes.length,
                  })}
                </button>
              </div>
            </div>

            {reviewItems.length === 0 ? (
              <p className="text-sm text-slate-300">{t("training:speedDrill.noReviewItems")}</p>
            ) : (
              <div className="space-y-2.5">
                {reviewItems.map((item) => (
                  <div
                    key={item.questionIndex}
                    className="space-y-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/60 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#0B1026] px-2 py-0.5 font-bold text-cyan-300 planetlogi-tabular">
                        Q{item.questionIndex}
                      </span>
                      {item.isCorrect === true ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("training:bookmark.correctBadge")}
                        </span>
                      ) : item.isCorrect === false ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("training:bookmark.incorrectBadge")}
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-300">
                          {t("training:bookmark.unansweredLabel")}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-white">{item.question.stem}</p>
                    {item.workedSolution?.steps?.length ? (
                      <ol className="list-decimal space-y-0.5 pl-4 text-slate-300">
                        {item.workedSolution.steps.map((st, idx) => (
                          <li key={idx}>{st.text}</li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </GalaxyCard>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <GalaxyCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-live="off"
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-lg font-extrabold planetlogi-tabular ${
                lowTimeCalm
                  ? "bg-amber-400/20 text-amber-200 border border-amber-300/40"
                  : "bg-cyan-500/15 text-cyan-200 border border-cyan-400/30"
              }`}
            >
              <Timer className="h-5 w-5" aria-hidden="true" />
              <span className="sr-only">{t("training:speedDrill.timeLeft")}: </span>
              {formatClock(displayRemaining)}
            </span>
            <span className="text-xs font-bold text-slate-200 planetlogi-tabular">
              {t("training:speedDrill.solvedCount", { count: drill.totalAnswered })}
            </span>
            <span className="text-xs font-bold text-emerald-300 planetlogi-tabular">
              {t("training:speedDrill.correctCount", { count: drill.correctCount })}
            </span>
            {lastFeedback ? (
              <span
                role="status"
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  lastFeedback === "correct"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-amber-500/20 text-amber-200"
                }`}
              >
                {lastFeedback === "correct"
                  ? t("training:bookmark.correctBadge")
                  : t("training:bookmark.incorrectBadge")}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {drill.status === "PAUSED" ? (
              <GalaxyButton
                className="min-h-11"
                disabled={resumeMutation.isPending}
                onClick={() => resumeMutation.mutate()}
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>{t("training:speedDrill.resumeBtn")}</span>
              </GalaxyButton>
            ) : (
              <GalaxyButton
                variant="secondary"
                className="min-h-11"
                disabled={pauseMutation.isPending || drill.pauseCount >= drill.maxPauses}
                onClick={() => pauseMutation.mutate()}
              >
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>{t("training:speedDrill.pauseBtn")}</span>
              </GalaxyButton>
            )}
            <GalaxyButton
              variant="secondary"
              className="min-h-11"
              disabled={finishMutation.isPending}
              onClick={() => finishMutation.mutate()}
            >
              {t("training:speedDrill.finishBtn")}
            </GalaxyButton>
          </div>
        </div>

        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1026]">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              lowTimeCalm ? "bg-amber-400" : "bg-gradient-to-r from-[#22D3EE] to-[#6366F1]"
            }`}
            style={{ width: `${calmProgressPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span>
            {t("training:speedDrill.pausesLeft", {
              left: Math.max(0, drill.maxPauses - drill.pauseCount),
            })}
          </span>
          {lowTimeCalm ? (
            <span className="font-semibold text-amber-200">
              {t("training:speedDrill.almostDone")}
            </span>
          ) : null}
        </div>
      </GalaxyCard>

      {errorMsg ? (
        <GalaxyCard>
          <p role="alert" className="text-sm font-bold text-red-300">
            {errorMsg}
          </p>
        </GalaxyCard>
      ) : null}

      {drill.status === "PAUSED" ? (
        <GalaxyCard className="space-y-4 py-10 text-center">
          <h3 className="text-xl font-extrabold text-cyan-200">
            {t("training:speedDrill.pausedTitle")}
          </h3>
          <p className="text-sm text-slate-300">{t("training:speedDrill.pausedDesc")}</p>
          <div className="pt-2">
            <GalaxyButton
              className="min-h-12"
              disabled={resumeMutation.isPending}
              onClick={() => resumeMutation.mutate()}
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>{t("training:speedDrill.resumeBtn")}</span>
            </GalaxyButton>
          </div>
        </GalaxyCard>
      ) : currentQuestion ? (
        <div className="rounded-3xl bg-[#FFFDF7] p-5 text-slate-900 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-lg bg-indigo-100 px-3 py-1 text-xs font-extrabold text-indigo-800 planetlogi-tabular">
              Q{qIdx + 1} / {drill.totalQuestions}
            </span>
            <button
              type="button"
              onClick={() =>
                bookmarkMutation.mutate({
                  questionIndex: qIdx + 1,
                  bookmarked: !isCurrentBookmarked,
                })
              }
              aria-pressed={isCurrentBookmarked}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold cursor-pointer ${
                isCurrentBookmarked
                  ? "border-amber-500 bg-amber-100 text-amber-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Bookmark
                className={`h-4 w-4 ${isCurrentBookmarked ? "fill-amber-500" : ""}`}
                aria-hidden="true"
              />
              <span>
                {isCurrentBookmarked
                  ? t("training:bookmark.flaggedBtn")
                  : t("training:bookmark.flagBtn")}
              </span>
            </button>
          </div>

          <p className="text-lg font-bold leading-snug text-slate-900">{currentQuestion.stem}</p>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (answerMutation.isPending) return;
              const blankKey = firstBlankKey(currentQuestion, answers);
              if (blankKey) {
                setAnswerRequired(true);
                answerInputRefs.current[blankKey]?.focus();
                return;
              }
              answerMutation.mutate({
                questionIndex: qIdx + 1,
                submitted: answers,
              });
            }}
          >
            {currentQuestion.inputType === "mcq" && currentQuestion.options ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {currentQuestion.options.map((opt, optIdx) => {
                  const selected = answers.choice === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      ref={(el) => {
                        if (optIdx === 0) answerInputRefs.current.choice = el;
                      }}
                      onClick={() => updateAnswers({ choice: opt.key })}
                      className={`min-h-12 rounded-xl border-2 px-4 py-2.5 text-left text-sm font-bold cursor-pointer ${
                        selected
                          ? "border-indigo-600 bg-indigo-50 text-indigo-950"
                          : "border-slate-300 bg-white text-slate-800 hover:border-indigo-400"
                      }`}
                    >
                      <span className="mr-2 font-extrabold text-indigo-700">{opt.key}.</span>
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : currentQuestion.parts && currentQuestion.parts.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {currentQuestion.parts.map((part) => (
                  <label key={part.key} className="flex flex-col gap-1 text-xs font-bold text-slate-700">
                    <span>{part.label ?? part.key}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      ref={(el) => {
                        answerInputRefs.current[part.key] = el;
                      }}
                      value={answers[part.key] ?? ""}
                      onChange={(e) =>
                        updateAnswers((prev) => ({ ...prev, [part.key]: e.target.value }))
                      }
                      className="min-h-12 w-36 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            ) : (
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                ref={(el) => {
                  answerInputRefs.current.answer = el;
                }}
                aria-label={t("player:answerPlaceholder")}
                placeholder={t("player:answerPlaceholder")}
                value={answers.answer ?? ""}
                onChange={(e) => updateAnswers({ answer: e.target.value })}
                className="min-h-12 w-full max-w-xs rounded-xl border-2 border-slate-300 bg-white px-4 text-lg font-bold text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            )}

            {answerRequired ? (
              <p
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900"
              >
                {t("player:answerRequired")}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <GalaxyButton
                type="submit"
                className="min-h-12"
                disabled={answerMutation.isPending}
              >
                {t("training:speedDrill.submitAnswerBtn")}
              </GalaxyButton>
              <GalaxyButton
                type="button"
                variant="secondary"
                className="min-h-12"
                onClick={() => {
                  const nextIdx = qIdx + 1;
                  if (nextIdx < drill.questions.length) {
                    setQIdx(nextIdx);
                    updateAnswers(buildInitialDraft(drill.questions[nextIdx]!));
                  } else {
                    finishMutation.mutate();
                  }
                }}
              >
                {t("training:speedDrill.skipBtn")}
              </GalaxyButton>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
