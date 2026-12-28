import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, Gift, Printer } from "lucide-react";
import type { AstroQuizAttemptView, RenderedQuestion } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";

const MAX_ELAPSED_SEC = 24 * 60 * 60;
// Stop checkpoints after two minutes without input so an abandoned tab cannot keep
// resetting the server's 15-minute idle gap.
const CHECKPOINT_IDLE_MS = 2 * 60 * 1000;

function formatTimer(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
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


export function AstroQuizPage({ locale }: { locale: Locale }) {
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
  const payload = (
    d: Record<number, Record<string, string>>,
    revisions: Record<number, number>
  ): PaperPayload => ({
    account,
    paperCode: activePaperCode!,
    locale,
    sentAt: Date.now(),
    elapsedSec,
    drafts: d,
    revisions,
  });
  const draftRevisionsRef = useRef<Record<number, number>>({});
  function markDraft(index: number, answers: Record<string, string>): number {
    const revision = (draftRevisionsRef.current[index] ?? 0) + 1;
    draftRevisionsRef.current[index] = revision;
    setDraftEdits((prev) => ({ ...prev, [index]: answers }));
    return revision;
  }
  function dirtyPayload(): PaperPayload {
    const revisions: Record<number, number> = {};
    for (const key of Object.keys(draftEdits)) {
      const index = Number(key);
      revisions[index] = draftRevisionsRef.current[index] ?? 0;
    }
    return payload(draftEdits, revisions);
  }
  const secondsSince = (sentAt: number) => Math.max(0, Math.floor((Date.now() - sentAt) / 1000));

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
    setDraftEdits((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(sent)) {
        const index = Number(key);
        // An edit that happened after the request was sent keeps the draft
        // dirty even when its value happens to match the saved value again.
        if (draftRevisionsRef.current[index] === sentRevisions[index]) delete next[index];
      }
      return next;
    });
  }

  const saveMutation = useMutation({
    mutationFn: (p: PaperPayload) =>
      apiClient.saveAstroQuizPaper(p.paperCode, p.elapsedSec, p.drafts, p.locale),
    onSuccess: (updated, p) => {
      queryClient.setQueryData<AstroQuizAttemptView>(
        ["astro-quiz-attempt", p.account, p.paperCode, p.locale],
        (current) =>
          current?.status === "SUBMITTED" && updated.status === "IN_PROGRESS" ? current : updated
      );
      if (p.account === account && p.paperCode === activePaperCode) {
        clearSavedDrafts(p.drafts, p.revisions);
        setSessionSec(secondsSince(p.sentAt));
        setActionError(null);
      }
    },
    onError: (_err, p) => {
      if (p.paperCode === activePaperCode) setActionError(t("astro-quiz:actionError"));
    },
  });

  const submitMutation = useMutation({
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
      }
    },
    onError: (_err, p) => {
      if (p.paperCode === activePaperCode) setActionError(t("astro-quiz:submitError"));
    },
    onSettled: () => {
      submitInFlightRef.current = false;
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
  const saveCheckpoint = saveMutation.mutate;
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
      if (next && next.elapsedSec > 0) saveCheckpoint(next);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [
    activePaperCode,
    attempt?.status,
    saveCheckpoint,
    saveMutation.isPending,
    submitMutation.isPending,
  ]);

  if (activePaperCode && attemptQuery.isError) {
    return (
      <GalaxyCard className="space-y-3 text-center">
        <p role="alert" className="text-sm font-bold text-red-300">
          {t("astro-quiz:loadError")}
        </p>
        <GalaxyButton variant="secondary" onClick={() => setActivePaperCode(null)}>
          {t("astro-quiz:backToPapers")}
        </GalaxyButton>
      </GalaxyCard>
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
            >
              <GalaxyButton variant="secondary">
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{t("astro-quiz:printWorksheet")}</span>
              </GalaxyButton>
            </Link>

            {!submitted ? (
              <>
                <GalaxyButton
                  variant="secondary"
                  onClick={() => saveMutation.mutate(dirtyPayload())}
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
              onClick={() => {
                setSubmitConfirmOpen(false);
                setActivePaperCode(null);
              }}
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
            <p className="text-base font-extrabold text-emerald-200">
              🎉{" "}
              {t("astro-quiz:scoreBanner", {
                score: attempt.score,
                total: attempt.totalQuestions,
              })}
            </p>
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
            const hasDraft =
              Boolean(drafts[pq.index] && Object.values(drafts[pq.index]!).some((v) => v.trim() !== "")) ||
              Boolean(pq.draftAnswer && Object.values(pq.draftAnswer).some((v) => v.trim() !== ""));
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
          saving={saveMutation.isPending}
          workedSolution={submitted ? (activeQ.workedSolution ?? null) : null}
          onDraftChange={(answers) => {
            markDraft(activeQ.index, answers);
          }}
          onSaveDraft={(answers) => {
            // Saving an untouched cached answer would let a stale tab
            // overwrite a newer save from another tab. Returning false keeps
            // QuestionPlayer from claiming the unchanged answer was saved.
            if (draftEdits[activeQ.index] === undefined) return Promise.resolve(false);
            const revision = markDraft(activeQ.index, answers);
            return saveMutation.mutateAsync(
              payload({ [activeQ.index]: answers }, { [activeQ.index]: revision })
            );
          }}
          onSubmit={(answers) => {
            if (draftEdits[activeQ.index] !== undefined) {
              markDraft(activeQ.index, answers);
            }
            if (activeQ.index < attempt.questions.length) {
              setQIdx(activeQ.index + 1);
            }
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
                {paper.status === "SUBMITTED" ? ` (${paper.bestScore}/${paper.questionCount})` : ""}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <GalaxyButton
                className="flex-1"
                onClick={() => {
                  setSubmitConfirmOpen(false);
                  setActivePaperCode(paper.code);
                  setQIdx(1);
                  setSessionSec(0);
                  setDraftEdits({});
                  setActionError(null);
                }}
              >
                {t("astro-quiz:openPaper")}
              </GalaxyButton>
              <Link
                to="/$locale/astro-quiz/print/$paperCode"
                params={{ locale, paperCode: paper.code }}
              >
                <GalaxyButton variant="secondary" aria-label={t("astro-quiz:printWorksheet")}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                </GalaxyButton>
              </Link>
            </div>
          </GalaxyCard>
        ))}
      </div>
    </div>
  );
}
