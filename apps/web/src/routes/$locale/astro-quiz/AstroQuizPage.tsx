import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Clock, Gift, Printer, RotateCcw } from "lucide-react";
import type { AstroQuizAttemptView, RenderedQuestion } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";

const MAX_ELAPSED_SEC = 24 * 60 * 60;
// Stop checkpoints after two minutes without input so an abandoned tab cannot keep
// resetting the server's 15-minute idle gap.
const CHECKPOINT_IDLE_MS = 2 * 60 * 1000;
// How long leaving the paper waits for the save before asking the learner what to do.
const LEAVE_SAVE_TIMEOUT_MS = 8 * 1000;

function formatTimer(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

// The request identity (account, paper, locale) and send time travel with the payload so a
// late response is written under the key it belongs to and seconds counted while the request
// was in flight are not lost from the display.
type PaperPayload = {
  account: string;
  paperCode: string;
  locale: string;
  sentAt: number;
  elapsedSec: number;
  drafts: Record<number, Record<string, string>>;
  revisions: Record<number, number>;
};

function stampPayload(fields: Omit<PaperPayload, "sentAt">): PaperPayload {
  return { ...fields, sentAt: Date.now() };
}

function secondsSince(sentAt: number): number {
  return Math.max(0, Math.floor((Date.now() - sentAt) / 1000));
}

function isQuestionBlank(
  question: RenderedQuestion,
  answer: Record<string, string> | undefined
): boolean {
  if (!answer) return true;
  if (question.inputType === "mcq") {
    const choice = answer.choice;
    return typeof choice !== "string" || choice.trim() === "";
  }
  const parts =
    question.parts && question.parts.length > 0 ? question.parts : [{ key: "answer" }];
  return parts.some((part) => {
    const value = answer[part.key];
    return typeof value !== "string" || value.trim() === "";
  });
}

function hasAnswerText(answer: Record<string, string> | undefined): boolean {
  return answer !== undefined && Object.values(answer).some((value) => value.trim() !== "");
}

/** Another child signing in on the same device starts clean: answers typed under one account
 * must never be saved to the next one. */
export function AstroQuizPage({ locale }: { locale: Locale }) {
  const account = useAccountScope();
  return <AstroQuizPapers key={account} locale={locale} />;
}

function AstroQuizPapers({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["astro-quiz", "common"]);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const account = useAccountScope();
  const [selectedGrade, setSelectedGrade] = useState<number | null>(null);
  const grade = selectedGrade ?? user?.grade ?? 1;
  const [category, setCategory] = useState("ALL");
  const [activePaperCode, setActivePaperCode] = useState<string | null>(null);
  const [qIdx, setQIdx] = useState(1);
  const [sessionSec, setSessionSec] = useState(0);
  const [draftEdits, setDraftEdits] = useState<Record<number, Record<string, string>>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const submitInFlightRef = useRef(false);

  const papersQuery = useQuery({
    queryKey: ["astro-quiz-papers", account, grade, category, locale],
    queryFn: () => apiClient.getAstroQuizPapers(grade, category, locale),
  });

  const attemptQuery = useQuery({
    queryKey: ["astro-quiz-attempt", account, activePaperCode, locale],
    queryFn: () => apiClient.openAstroQuizPaper(activePaperCode!, locale),
    enabled: Boolean(activePaperCode),
  });

  const attempt = attemptQuery.data;
  const hasUnsavedDrafts = Object.keys(draftEdits).length > 0;

  // Opening a paper starts it on the server, so the list must stop saying "Not started".
  const openedPaperCode = attempt?.status === "IN_PROGRESS" ? attempt.paperCode : null;
  useEffect(() => {
    if (!openedPaperCode) return;
    void queryClient.invalidateQueries({ queryKey: ["astro-quiz-papers", account] });
  }, [openedPaperCode, account, queryClient]);

  // Saved answers come from the attempt; local edits win until the next save.
  const drafts = useMemo(() => {
    const merged: Record<number, Record<string, string>> = {};
    for (const pq of attempt?.questions ?? []) {
      if (pq.draftAnswer) merged[pq.index] = pq.draftAnswer;
    }
    return { ...merged, ...draftEdits };
  }, [attempt, draftEdits]);

  const blankQuestionIndexes = useMemo(() => {
    if (!attempt) return [];
    return attempt.questions
      .filter((pq) => isQuestionBlank(pq.question, drafts[pq.index] ?? pq.draftAnswer))
      .map((pq) => pq.index);
  }, [attempt, drafts]);

  // Server-measured elapsed time plus the seconds since the last server response, capped at the
  // server's 24-hour limit (display only: the server ignores the client's elapsedSec).
  const elapsedSec = Math.min(MAX_ELAPSED_SEC, (attempt?.elapsedSec ?? 0) + sessionSec);
  const timerCapped = elapsedSec >= MAX_ELAPSED_SEC;

  // Live elapsed timer while paper is IN_PROGRESS
  useEffect(() => {
    if (!activePaperCode || attempt?.status === "SUBMITTED") return;
    const stored = attempt?.elapsedSec ?? 0;
    const id = window.setInterval(
      () => setSessionSec((s) => Math.min(s + 1, Math.max(0, MAX_ELAPSED_SEC - stored))),
      1000
    );
    return () => window.clearInterval(id);
  }, [activePaperCode, attempt?.status, attempt?.elapsedSec]);

  const draftRevisionsRef = useRef<Record<number, number>>({});
  // Mirrors draftEdits so code that runs after an await sees what is unsaved right now.
  const draftEditsRef = useRef<Record<number, Record<string, string>>>({});
  function updateDraftEdits(next: Record<number, Record<string, string>>) {
    draftEditsRef.current = next;
    setDraftEdits(next);
  }
  function markDraft(index: number, answers: Record<string, string>) {
    const revision = (draftRevisionsRef.current[index] ?? 0) + 1;
    draftRevisionsRef.current[index] = revision;
    updateDraftEdits({ ...draftEditsRef.current, [index]: answers });
  }
  function dirtyPayload(): PaperPayload {
    const unsaved = draftEditsRef.current;
    const revisions: Record<number, number> = {};
    for (const key of Object.keys(unsaved)) {
      const index = Number(key);
      revisions[index] = draftRevisionsRef.current[index] ?? 0;
    }
    return stampPayload({
      account,
      paperCode: activePaperCode!,
      locale,
      elapsedSec,
      drafts: unsaved,
      revisions,
    });
  }

  const checkpointRef = useRef<PaperPayload | null>(null);
  useEffect(() => {
    checkpointRef.current =
      activePaperCode && attempt?.status !== "SUBMITTED" ? dirtyPayload() : null;
  });

  const lastActivityRef = useRef(0);
  useEffect(() => {
    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };
    markActivity();
    window.addEventListener("pointerdown", markActivity, { passive: true });
    window.addEventListener("keydown", markActivity);
    window.addEventListener("touchstart", markActivity, { passive: true });
    window.addEventListener("scroll", markActivity, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("touchstart", markActivity);
      window.removeEventListener("scroll", markActivity);
    };
  }, []);

  // Only locally edited questions are sent, so a checkpoint cannot write a stale
  // cached answer over a newer save from another tab. An index stays dirty when
  // the learner edited it again while the request was in flight.
  function clearSavedDrafts(
    sent: Record<number, Record<string, string>>,
    sentRevisions: Record<number, number>
  ) {
    const next = { ...draftEditsRef.current };
    for (const key of Object.keys(sent)) {
      const index = Number(key);
      // An edit that happened after the request was sent keeps the draft
      // dirty even when its value happens to match the saved value again.
      if (draftRevisionsRef.current[index] === sentRevisions[index]) delete next[index];
    }
    updateDraftEdits(next);
  }

  // networkMode "always": while offline the request must fail and say so instead of waiting
  // silently for the connection.
  const saveMutation = useMutation({
    networkMode: "always",
    mutationFn: (p: PaperPayload) =>
      apiClient.saveAstroQuizPaper(p.paperCode, p.elapsedSec, p.drafts, p.locale),
    onSuccess: (updated, p) => {
      queryClient.setQueryData<AstroQuizAttemptView>(
        ["astro-quiz-attempt", p.account, p.paperCode, p.locale],
        (current) =>
          current?.status === "SUBMITTED" && updated.status === "IN_PROGRESS" ? current : updated
      );
      // The same paper cached in the other language does not have these answers yet.
      queryClient.removeQueries({
        queryKey: ["astro-quiz-attempt", p.account, p.paperCode],
        type: "inactive",
        predicate: (query) => query.queryKey[3] !== p.locale,
      });
      // After a language switch the answers stay unsaved here until the paper in the new
      // language has them too.
      if (p.account === account && p.paperCode === activePaperCode && p.locale === locale) {
        clearSavedDrafts(p.drafts, p.revisions);
        setSessionSec(secondsSince(p.sentAt));
        setActionError(null);
        setSaveFailed(false);
      }
    },
    onError: (_err, p) => {
      if (p.paperCode !== activePaperCode) return;
      setActionError(t("astro-quiz:actionError"));
      setSaveFailed(true);
    },
  });

  // Cleared in the layout phase, before a redirect from another component (sign-out) can ask
  // the navigation blocker below.
  const mountedRef = useRef(false);
  // Answers the pending "may I leave?" question once the learner chooses in the dialog.
  const leaveDecisionRef = useRef<((leave: boolean) => void) | null>(null);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      leaveDecisionRef.current?.(true);
      leaveDecisionRef.current = null;
    };
  }, []);

  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  // Counts openings and closings, so late work can tell that it belongs to an earlier one.
  const paperVisitRef = useRef(0);
  /**
   * Sends every unsaved answer, one request at a time so an older response cannot replace a
   * newer one. Resolves to false when the save failed. `evenIfClean` also moves the paper timer.
   */
  async function saveDrafts({ evenIfClean = false } = {}): Promise<boolean> {
    const visit = paperVisitRef.current;
    while (saveInFlightRef.current) await saveInFlightRef.current;
    // The paper this call belongs to may have been closed during the wait.
    if (!mountedRef.current || visit !== paperVisitRef.current) return true;
    if (!activePaperCode || attempt?.status === "SUBMITTED") return true;
    if (!evenIfClean && Object.keys(draftEditsRef.current).length === 0) return true;
    const request = saveMutation
      .mutateAsync(dirtyPayload())
      .then(
        () => true,
        () => false
      )
      .finally(() => {
        saveInFlightRef.current = null;
      });
    saveInFlightRef.current = request;
    return request;
  }

  /** Saves, but never holds the learner on the page longer than the timeout. */
  function saveBeforeLeaving(): Promise<unknown> {
    return Promise.race([
      saveDrafts(),
      new Promise((resolve) => window.setTimeout(resolve, LEAVE_SAVE_TIMEOUT_MS)),
    ]);
  }

  function decideLeave(leave: boolean) {
    setLeaveConfirmOpen(false);
    leaveDecisionRef.current?.(leave);
    leaveDecisionRef.current = null;
  }

  /** Resolves to true when the paper may close: everything is saved, or the learner gave it up. */
  async function mayLeavePaper(): Promise<boolean> {
    const nothingToKeep = () =>
      !mountedRef.current || Object.keys(draftEditsRef.current).length === 0;
    if (nothingToKeep()) return true;
    setLeaving(true);
    await saveBeforeLeaving();
    if (nothingToKeep()) {
      if (mountedRef.current) setLeaving(false);
      return true;
    }
    setLeaving(false);
    setSubmitConfirmOpen(false);
    leaveDecisionRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      leaveDecisionRef.current = resolve;
      setLeaveConfirmOpen(true);
    });
  }

  async function closePaper() {
    setSubmitConfirmOpen(false);
    if (!(await mayLeavePaper()) || !mountedRef.current) return;
    paperVisitRef.current += 1;
    updateDraftEdits({});
    setActionError(null);
    setSaveFailed(false);
    setActivePaperCode(null);
  }

  // Header links, the print link and the browser's Back button.
  useBlocker({
    disabled: !activePaperCode || !hasUnsavedDrafts,
    shouldBlockFn: async ({ current, next }) => {
      if (current.routeId === next.routeId) {
        // Language switch: the paper stays open and keeps its unsaved answers.
        await saveBeforeLeaving();
        return false;
      }
      return !(await mayLeavePaper());
    },
    // A reload or a closed tab saves through the listeners below. The browser's own warning is
    // only for answers that already failed to save.
    enableBeforeUnload: () => saveFailed && hasUnsavedDrafts,
  });

  // The page can disappear without another event after it is hidden (reload, closed tab, phone
  // switching apps). saveAstroQuizPaper uses a keepalive request, which outlives the page.
  const saveDraftsRef = useRef<typeof saveDrafts | null>(null);
  useEffect(() => {
    saveDraftsRef.current = saveDrafts;
  });
  useEffect(() => {
    let pageGone = false;
    const onPageHide = () => {
      pageGone = true;
      const last = checkpointRef.current;
      if (!last || Object.keys(last.drafts).length === 0) return;
      void apiClient
        .saveAstroQuizPaper(last.paperCode, last.elapsedSec, last.drafts, last.locale)
        .catch(() => {
          // Nobody is left to tell. If the page comes back, the answers are still unsaved here.
        });
    };
    const onPageShow = () => {
      pageGone = false;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== "hidden" || pageGone || submitInFlightRef.current) return;
      void saveDraftsRef.current?.();
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const submitMutation = useMutation({
    networkMode: "always",
    mutationFn: (p: PaperPayload) =>
      apiClient.submitAstroQuizPaper(p.paperCode, p.elapsedSec, p.drafts, p.locale),
    onSuccess: (updated, p) => {
      queryClient.setQueryData<AstroQuizAttemptView>(
        ["astro-quiz-attempt", p.account, p.paperCode, p.locale],
        (current) =>
          current?.status === "SUBMITTED" && updated.status === "IN_PROGRESS" ? current : updated
      );
      void queryClient.invalidateQueries({ queryKey: ["astro-quiz-papers", p.account] });
      if (p.account === account && p.paperCode === activePaperCode) {
        clearSavedDrafts(p.drafts, p.revisions);
        setSessionSec(0);
        setActionError(null);
        setSaveFailed(false);
      }
    },
    onError: (_err, p) => {
      if (p.paperCode === activePaperCode) setActionError(t("astro-quiz:submitError"));
    },
    onSettled: () => {
      submitInFlightRef.current = false;
    },
  });

  const retakeMutation = useMutation({
    networkMode: "always",
    mutationFn: (paperCode: string) => apiClient.retakeAstroQuizPaper(paperCode, locale),
    onSuccess: (nextAttempt, paperCode) => {
      queryClient.setQueryData<AstroQuizAttemptView>(
        ["astro-quiz-attempt", account, paperCode, locale],
        nextAttempt
      );
      void queryClient.invalidateQueries({
        queryKey: ["astro-quiz-attempt", account, paperCode],
        predicate: (q) => q.queryKey[3] !== locale,
      });
      void queryClient.invalidateQueries({ queryKey: ["astro-quiz-papers", account] });
      paperVisitRef.current += 1;
      setSubmitConfirmOpen(false);
      setActivePaperCode(paperCode);
      setQIdx(1);
      setSessionSec(0);
      updateDraftEdits({});
      setActionError(null);
      setSaveFailed(false);
    },
    onError: () => {
      setActionError(t("astro-quiz:retakeError"));
    },
  });

  function submitPaperRequest() {
    if (submitInFlightRef.current || submitMutation.isPending) return;
    submitInFlightRef.current = true;
    submitMutation.mutate(dirtyPayload());
  }

  function requestPaperSubmit() {
    if (submitInFlightRef.current || submitMutation.isPending || saveMutation.isPending) return;
    setSubmitConfirmOpen(true);
  }

  function confirmPaperSubmit() {
    setSubmitConfirmOpen(false);
    submitPaperRequest();
  }

  // Periodic checkpoints keep the server-measured timer current even when
  // the learner works for more than the 15-minute idle gap without saving.
  useEffect(() => {
    if (
      !activePaperCode ||
      attempt?.status === "SUBMITTED" ||
      submitMutation.isPending ||
      saveMutation.isPending
    ) {
      return;
    }
    const id = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastActivityRef.current > CHECKPOINT_IDLE_MS) return;
      const next = checkpointRef.current;
      if (next && next.elapsedSec > 0) void saveDraftsRef.current?.({ evenIfClean: true });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [
    activePaperCode,
    attempt?.status,
    saveMutation.isPending,
    submitMutation.isPending,
  ]);

  const leaveDialog = (
    <ConfirmDialog
      open={leaveConfirmOpen}
      title={t("astro-quiz:leaveUnsavedTitle")}
      description={t("astro-quiz:leaveUnsavedBody")}
      cancelLabel={t("astro-quiz:leaveUnsavedStay")}
      confirmLabel={t("astro-quiz:leaveUnsavedLeave")}
      cancelVariant="gold"
      onCancel={() => decideLeave(false)}
      onConfirm={() => decideLeave(true)}
    />
  );

  if (activePaperCode && attemptQuery.isError) {
    return (
      <>
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("astro-quiz:loadError")}
          </p>
          <GalaxyButton variant="secondary" onClick={() => void closePaper()} disabled={leaving}>
            {t("astro-quiz:backToPapers")}
          </GalaxyButton>
        </GalaxyCard>
        {leaveDialog}
      </>
    );
  }

  if (activePaperCode && !attempt) {
    return (
      <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
    );
  }

  if (activePaperCode && attempt) {
    const activeQ = attempt.questions[qIdx - 1] ?? attempt.questions[0]!;
    const submitted = attempt.status === "SUBMITTED";
    const saveState = saveMutation.isPending
      ? "saving"
      : saveFailed && hasUnsavedDrafts
        ? "unsaved"
        : !hasUnsavedDrafts && attempt.questions.some((pq) => hasAnswerText(pq.draftAnswer))
          ? "saved"
          : null;

    return (
      <div className="space-y-4">
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase text-cyan-300">{attempt.paperCode}</p>
            <h1 className="text-xl font-extrabold text-white">{attempt.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 font-mono text-sm font-bold text-cyan-200">
              <Clock className="h-4 w-4" aria-hidden="true" />
              {formatTimer(submitted ? attempt.elapsedSec : elapsedSec)}
            </span>

            <Link
              to="/$locale/astro-quiz/print/$paperCode"
              params={{ locale, paperCode: attempt.paperCode }}
              className={galaxyButtonClass("secondary")}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>{t("astro-quiz:printWorksheet")}</span>
            </Link>

            {!submitted ? (
              <>
                <GalaxyButton
                  variant="secondary"
                  onClick={() => void saveDrafts({ evenIfClean: true })}
                  disabled={saveMutation.isPending || submitMutation.isPending}
                >
                  {t("astro-quiz:savePaper")}
                </GalaxyButton>
                <GalaxyButton
                  variant="gold"
                  onClick={requestPaperSubmit}
                  disabled={submitMutation.isPending || saveMutation.isPending}
                >
                  {t("astro-quiz:submitPaper")}
                </GalaxyButton>
              </>
            ) : null}

            <GalaxyButton
              variant="ghost"
              onClick={() => void closePaper()}
              disabled={leaving}
            >
              {t("astro-quiz:backToPapers")}
            </GalaxyButton>
          </div>
        </GalaxyCard>

        {actionError ? (
          <p role="alert" className="text-sm font-bold text-red-300">
            {actionError}
          </p>
        ) : null}
        {timerCapped ? (
          <p role="status" className="text-sm font-bold text-amber-200">
            {t("astro-quiz:timerLimitReached")}
          </p>
        ) : null}

        {submitted ? (
          <GalaxyCard className="border-emerald-400/50 bg-emerald-500/15 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-extrabold text-emerald-200">
                  🎉{" "}
                  {t("astro-quiz:scoreBanner", {
                    score: attempt.score,
                    total: attempt.totalQuestions,
                  })}
                </p>
                {(attempt.attemptNumber ?? 1) > 1 ? (
                  <span className="rounded-full bg-indigo-500/30 px-2.5 py-0.5 text-xs font-bold text-indigo-100">
                    {t("astro-quiz:attemptBadge", { number: attempt.attemptNumber })}
                  </span>
                ) : null}
              </div>
              {(attempt.attemptNumber ?? 1) > 1 ||
              (attempt.bestScore !== undefined && attempt.bestScore !== attempt.score) ? (
                <p className="text-xs font-semibold text-emerald-100">
                  {t("astro-quiz:bestAndLatestScore", {
                    best: attempt.bestScore ?? attempt.score,
                    latest: attempt.latestScore ?? attempt.score,
                    total: attempt.totalQuestions,
                  })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {attempt.supplyPodAwarded ? (
                <span className="rounded-full bg-amber-400/20 px-3 py-1 text-xs font-bold text-amber-200">
                  {t("astro-quiz:supplyPodBadge")}
                </span>
              ) : attempt.supplyPodRetryable ? (
                <GalaxyButton
                  variant="gold"
                  onClick={submitPaperRequest}
                  disabled={submitMutation.isPending}
                >
                  <Gift className="h-4 w-4" aria-hidden="true" />
                  <span>{t("astro-quiz:retrySupplyPod")}</span>
                </GalaxyButton>
              ) : null}
              <GalaxyButton
                variant="secondary"
                onClick={() => retakeMutation.mutate(attempt.paperCode)}
                disabled={retakeMutation.isPending}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>{t("astro-quiz:retakePaper")}</span>
              </GalaxyButton>
            </div>
            {attempt.supplyPodPendingPaper ? (
              <p className="w-full text-xs font-semibold text-amber-200">
                {t("astro-quiz:supplyPodPendingOn", { paper: attempt.supplyPodPendingPaper })}
              </p>
            ) : null}
          </GalaxyCard>
        ) : null}

        {/* Question Proficiency Sidebar Strip */}
        <div className="flex flex-wrap gap-1.5">
          {attempt.questions.map((pq) => {
            const hasDraft = hasAnswerText(drafts[pq.index]) || hasAnswerText(pq.draftAnswer);
            const tone = submitted
              ? pq.isCorrect
                ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                : "border-red-400 bg-red-500/20 text-red-200"
              : hasDraft
                ? "border-cyan-400 bg-cyan-500/20 text-cyan-100"
                : "border-indigo-400/25 bg-[#1E2A55] text-slate-200";
            return (
              <button
                key={pq.index}
                type="button"
                onClick={() => setQIdx(pq.index)}
                className={`min-h-11 min-w-11 rounded-xl border text-xs font-bold cursor-pointer ${tone} ${
                  pq.index === activeQ.index ? "ring-2 ring-[#FBBF24]" : ""
                }`}
              >
                Q{pq.index}
              </button>
            );
          })}
          {/* Beside the question, because a phone has scrolled past the clock by now. */}
          {!submitted ? (
            <span
              role="status"
              className={`inline-flex items-center gap-1 px-1 text-xs font-bold ${
                saveState === "unsaved"
                  ? "text-amber-200"
                  : saveState === "saved"
                    ? "text-emerald-300"
                    : "text-slate-300"
              }`}
            >
              {saveState === "saved" ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
              {saveState ? t(`astro-quiz:saveState.${saveState}`) : null}
            </span>
          ) : null}
        </div>

        <QuestionPlayer
          mode="ASTRO_QUIZ"
          locale={locale}
          question={activeQ.question}
          locked={submitted}
          isCorrect={submitted ? (activeQ.isCorrect ?? false) : null}
          submittedAnswer={
            submitted
              ? (activeQ.draftAnswer ?? drafts[activeQ.index])
              : (drafts[activeQ.index] ?? activeQ.draftAnswer)
          }
          submitting={submitMutation.isPending}
          answerSaved={
            draftEdits[activeQ.index] === undefined && hasAnswerText(activeQ.draftAnswer)
          }
          workedSolution={submitted ? (activeQ.workedSolution ?? null) : null}
          onDraftChange={(answers) => {
            markDraft(activeQ.index, answers);
          }}
          onSubmit={(answers) => {
            // An untouched answer is already on the server. Sending it again would let a stale
            // tab overwrite a newer save from another tab.
            if (draftEditsRef.current[activeQ.index] !== undefined) {
              markDraft(activeQ.index, answers);
            }
            if (activeQ.index < attempt.questions.length) {
              setQIdx(activeQ.index + 1);
            }
            void saveDrafts();
          }}
          onNext={
            activeQ.index < attempt.questions.length ? () => setQIdx(activeQ.index + 1) : undefined
          }
        />

        <ConfirmDialog
          open={submitConfirmOpen}
          title={t("astro-quiz:submitConfirmTitle")}
          description={
            blankQuestionIndexes.length > 0
              ? t("astro-quiz:submitConfirmUnanswered", {
                  count: blankQuestionIndexes.length,
                  total: attempt.questions.length,
                })
              : t("astro-quiz:submitConfirmAllAnswered")
          }
          cancelLabel={t("astro-quiz:submitConfirmCheckAgain")}
          confirmLabel={t("astro-quiz:submitConfirmSubmit")}
          confirmVariant="gold"
          confirmDisabled={submitMutation.isPending}
          onCancel={() => setSubmitConfirmOpen(false)}
          onConfirm={confirmPaperSubmit}
        >
          {blankQuestionIndexes.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                {t("astro-quiz:submitConfirmUnansweredList")}
              </p>
              <div className="flex flex-wrap gap-2">
                {blankQuestionIndexes.map((index) => (
                  <button
                    key={index}
                    type="button"
                    aria-label={t("astro-quiz:goToQuestion", { number: index })}
                    onClick={() => {
                      setSubmitConfirmOpen(false);
                      setQIdx(index);
                    }}
                    className="min-h-11 min-w-11 rounded-xl border border-cyan-400/40 bg-[#1E2A55] px-3 text-sm font-bold text-cyan-100 hover:bg-[#2A3A73] cursor-pointer"
                  >
                    {index}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </ConfirmDialog>
        {leaveDialog}
      </div>
    );
  }

  const claimed = papersQuery.data?.supplyPodClaimedThisWeek ?? false;

  return (
    <div className="space-y-6">
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">📝 {t("astro-quiz:title")}</h1>
            <p className="text-sm text-slate-300">{t("astro-quiz:subtitle")}</p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-400/15 px-3.5 py-2 text-xs font-bold text-amber-200">
            <Gift className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {claimed ? t("astro-quiz:supplyPodClaimed") : t("astro-quiz:supplyPodBanner")}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5, 6].map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGrade(g)}
                className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                  grade === g ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
                }`}
              >
                {t("common:common.grade", { grade: g })}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(["ALL", "ESSENTIAL", "TOP_SCHOOL", "HOTS"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-11 rounded-xl px-3 text-xs font-bold cursor-pointer ${
                  category === cat ? "bg-[#22D3EE] text-slate-950" : "bg-[#1E2A55] text-slate-200"
                }`}
              >
                {t(`astro-quiz:categories.${cat}`)}
              </button>
            ))}
          </div>
        </div>
      </GalaxyCard>

      {actionError ? (
        <div role="alert" className="rounded-xl border border-rose-400/50 bg-rose-500/20 px-4 py-3 text-sm font-bold text-rose-100">
          {actionError}
        </div>
      ) : null}

      {papersQuery.isError ? (
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("astro-quiz:loadError")}
          </p>
          <GalaxyButton variant="secondary" onClick={() => void papersQuery.refetch()}>
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : papersQuery.isPending ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(papersQuery.data?.papers ?? []).map((paper) => (
          <GalaxyCard key={paper.code} className="flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="rounded-lg bg-indigo-500/30 px-2 py-0.5 font-bold text-indigo-200">
                  {t(`astro-quiz:categories.${paper.category}`)}
                </span>
                <span className="font-mono text-slate-400">{paper.code}</span>
              </div>
              <h2 className="text-base font-extrabold text-white">{paper.title}</h2>
              <p className="text-xs text-slate-300">
                {t("astro-quiz:questionShort", { count: paper.questionCount })} •{" "}
                {t(`astro-quiz:statuses.${paper.status}`)}
                {paper.status === "SUBMITTED"
                  ? (paper.attemptCount ?? 1) > 1 ||
                    (paper.latestScore !== undefined && paper.latestScore !== paper.bestScore)
                    ? ` (${t("astro-quiz:bestAndLatestScore", {
                        best: paper.bestScore,
                        latest: paper.latestScore ?? paper.bestScore,
                        total: paper.questionCount,
                      })})`
                    : ` (${paper.bestScore}/${paper.questionCount})`
                  : paper.status === "IN_PROGRESS" &&
                      (paper.attemptCount ?? 1) > 1 &&
                      paper.bestScore > 0
                    ? ` (${t("astro-quiz:bestScoreOnly", {
                        best: paper.bestScore,
                        total: paper.questionCount,
                      })})`
                    : ""}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <GalaxyButton
                className="flex-1"
                onClick={() => {
                  // Always continue from the server's copy of the answers and the timer.
                  queryClient.removeQueries({
                    queryKey: ["astro-quiz-attempt", account, paper.code],
                  });
                  paperVisitRef.current += 1;
                  setSubmitConfirmOpen(false);
                  setActivePaperCode(paper.code);
                  setQIdx(1);
                  setSessionSec(0);
                  updateDraftEdits({});
                  setActionError(null);
                  setSaveFailed(false);
                }}
              >
                {t(
                  paper.status === "SUBMITTED"
                    ? "astro-quiz:viewPaper"
                    : paper.status === "IN_PROGRESS"
                      ? "astro-quiz:resumePaper"
                      : "astro-quiz:startPaper"
                )}
              </GalaxyButton>
              {paper.status === "SUBMITTED" ? (
                <GalaxyButton
                  variant="secondary"
                  onClick={() => retakeMutation.mutate(paper.code)}
                  disabled={retakeMutation.isPending}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{t("astro-quiz:retakePaper")}</span>
                </GalaxyButton>
              ) : null}
              <Link
                to="/$locale/astro-quiz/print/$paperCode"
                params={{ locale, paperCode: paper.code }}
                aria-label={`${t("astro-quiz:printWorksheet")}: ${paper.title}`}
                className={galaxyButtonClass("secondary")}
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </GalaxyCard>
        ))}
      </div>
    </div>
  );
}
