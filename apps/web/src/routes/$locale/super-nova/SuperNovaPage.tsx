import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Eye, Gem, History, Lock, Pause, Play, RotateCcw, Zap } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import {
  ApiError,
  type QuestionReview,
  type SuperSightSession,
  type SuperWarpStart,
} from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AnswerFields, answerParts } from "../../../components/question-player/AnswerFields";
import { AnswerReview } from "../../../components/question-player/AnswerReview";
import { QuestionStem } from "../../../components/question-player/QuestionStem";
import { apiClient, useAuthStore } from "../../../store/authStore";
import { CosmicScene } from "./CosmicScene";
import { formatNextOpenTime } from "./nextOpen";
import {
  WARP_PAUSE_TIMEOUT_MS,
  createFrozenWarpSubmission,
  hasAnswer,
  isAmbiguousWarpFinishError,
  isCompleteWarpAnswer,
  isRefusedWarpRequest,
  trimWarpAnswer,
  withWarpFinishTimeout,
  type FrozenWarpSubmission,
  type WarpAnswer,
  type WarpAnswersMap,
} from "./warpFinish";

// One tap answers a multiple choice question, so a double tap must not answer
// the question that follows it as well. The same goes for Enter, and for a digit
// typed just as the 10 seconds end.
const WARP_TAP_GUARD_MS = 350;

function isSessionNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && (err.code === "SESSION_NOT_FOUND" || err.status === 404);
}

export function SuperNovaPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation(["stories", "social"]);
  const qc = useQueryClient();
  const timezone = useAuthStore((s) => s.user?.timezone);

  const [isPractice, setIsPractice] = useState(false);
  const [sightSess, setSightSess] = useState<SuperSightSession | null>(null);
  const [sightPractice, setSightPractice] = useState(false);
  const [sightFeedback, setSightFeedback] = useState<"hit" | "miss" | null>(null);
  const [sightTimeLeft, setSightTimeLeft] = useState(300);
  const [sightLeaveAsked, setSightLeaveAsked] = useState(false);

  const [warpSess, setWarpSess] = useState<SuperWarpStart | null>(null);
  const [warpIdx, setWarpIdx] = useState(0);
  const [warpInput, setWarpInput] = useState<WarpAnswer>({});
  const [, setWarpAnswers] = useState<WarpAnswersMap>({});
  const [warpGlobalSec, setWarpGlobalSec] = useState(120);
  const [warpQSec, setWarpQSec] = useState(10);
  const [pauseQueued, setPauseQueued] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [warpPausesLeft, setWarpPausesLeft] = useState<number | undefined>(undefined);
  const [warpPauseError, setWarpPauseError] = useState<"pause" | "resume" | null>(null);
  const [warpResult, setWarpResult] = useState<number | null>(null);
  const [warpReview, setWarpReview] = useState<QuestionReview[]>([]);
  const [warpExpired, setWarpExpired] = useState(false);
  const [frozenWarp, setFrozenWarp] = useState<FrozenWarpSubmission | null>(null);
  const [warpFinishError, setWarpFinishError] = useState<"server" | "ambiguous" | null>(null);
  const [isRetryingWarp, setIsRetryingWarp] = useState(false);
  const [hubPage, setHubPage] = useState(1);
  const [startError, setStartError] = useState<string | null>(null);
  const [sightTapError, setSightTapError] = useState<string | null>(null);
  const [sightSessionLost, setSightSessionLost] = useState(false);
  const [warpSessionLost, setWarpSessionLost] = useState(false);

  function superNovaErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
      if (err.status === 403) return t("superNova.closedError");
      if (err.status === 409) return t("superNova.alreadyDoneError");
    }
    return t("superNova.startError");
  }

  function formatNextOpen(nextOpenAt?: string): string {
    const time = formatNextOpenTime(nextOpenAt, locale, timezone);
    return time
      ? t("superNova.opensAtLabel", { time })
      : t("superNova.opensScheduleFallback");
  }

  // Ref mirrors keep event handlers and timers synchronous so answers are
  // frozen before any late keystroke or interval tick can sneak through.
  const warpIdxRef = useRef(0);
  const warpInputRef = useRef<WarpAnswer>({});
  const warpFieldsRef = useRef<Record<string, HTMLElement | null>>({});
  const warpShownAtRef = useRef(0);
  // The 10 seconds ended and the question changed by itself, perhaps while the
  // child was still typing.
  const warpAutoChangedRef = useRef(false);
  // A key that was already down when the question changed belongs to the old one.
  const warpKeyHeldRef = useRef(false);
  const warpClockAskedAtRef = useRef(0);
  // Number of the next pause that the server has not confirmed yet.
  const warpNextPauseRef = useRef(1);
  const warpAnswersRef = useRef<WarpAnswersMap>({});
  const warpGlobalSecRef = useRef(120);
  const warpQSecRef = useRef(10);
  const pauseQueuedRef = useRef(false);
  const warpLocaleRef = useRef<Locale>(locale);
  const activeWarpSessionIdRef = useRef<string | null>(null);
  const activeSightSessionIdRef = useRef<string | null>(null);
  const sightEndsAtRef = useRef(0);
  const frozenWarpRef = useRef<FrozenWarpSubmission | null>(null);

  const hubQuery = useQuery({
    queryKey: ["super-nova-hub", locale, hubPage],
    queryFn: () => apiClient.getSuperNovaHub(locale, hubPage),
  });

  const startSightMut = useMutation({
    mutationFn: (practice: boolean) => apiClient.startSuperSight(practice, locale),
    onMutate: () => setStartError(null),
    onSuccess: (s, practice) => {
      activeSightSessionIdRef.current = s.sessionId;
      setSightSess(s);
      setSightPractice(practice);
      setSightTimeLeft(s.timeLimitSec);
      sightEndsAtRef.current = Date.now() + s.timeLimitSec * 1000;
      setSightLeaveAsked(false);
      finishSightMut.reset();
      setSightFeedback(null);
      setSightTapError(null);
      setSightSessionLost(false);
      setStartError(null);
    },
    onError: (err) => {
      setStartError(superNovaErrorMessage(err));
    },
  });

  const tapSightMut = useMutation({
    mutationFn: (vars: { sessionId: string; x: number; y: number; practice: boolean }) =>
      apiClient.tapSuperSight(vars.sessionId, vars.x, vars.y, locale),
    onMutate: () => setSightTapError(null),
    onSuccess: (res, vars) => {
      if (activeSightSessionIdRef.current !== vars.sessionId) return;
      // A reply that was overtaken by the end of the round must not reopen it.
      setSightSess((shown) => (shown?.completed ? shown : res.session));
      setSightPractice(vars.practice);
      // A tap on a round that was already over counts for nothing, right or wrong.
      const wasOver = res.session.endReason === "time_up" || res.session.endReason === "left";
      setSightFeedback(res.hit ? "hit" : wasOver ? null : "miss");
      setSightTapError(null);
      if (res.session.completed) {
        void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
      }
    },
    onError: (err, vars) => {
      if (activeSightSessionIdRef.current !== vars.sessionId) return;
      if (isSessionNotFoundError(err)) {
        setSightSessionLost(true);
        void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
        return;
      }
      setSightTapError(t("superNova.tapError"));
    },
  });

  // Ends the round on the server, which records the score that was reached.
  const finishSightMut = useMutation({
    retry: false,
    // Offline, fail at once so that the student can try again.
    networkMode: "always",
    mutationFn: ({ sessionId }: { sessionId: string; leave: boolean }) =>
      withWarpFinishTimeout(apiClient.finishSuperSight(sessionId, locale)),
    onSuccess: (session, { sessionId, leave }) => {
      void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
      if (activeSightSessionIdRef.current !== sessionId) return;
      if (leave) {
        leaveSightSession();
        return;
      }
      setSightSess(session);
      setSightFeedback(null);
      setSightTapError(null);
    },
    onError: (err, { sessionId, leave }) => {
      if (activeSightSessionIdRef.current !== sessionId || !isSessionNotFoundError(err)) return;
      void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
      if (leave) leaveSightSession();
      else setSightSessionLost(true);
    },
  });

  const sightRunning = sightSess !== null && !sightSess.completed && !sightSessionLost;
  const sightTimeUp = sightRunning && sightTimeLeft <= 0;

  function askToLeaveSight() {
    finishSightMut.reset();
    setSightLeaveAsked(true);
  }

  function leaveSightSession() {
    activeSightSessionIdRef.current = null;
    setSightLeaveAsked(false);
    setSightPractice(false);
    setSightFeedback(null);
    setSightSessionLost(false);
    setSightTapError(null);
    setSightSess(null);
  }

  function restartSightSession() {
    const practice = sightPractice;
    leaveSightSession();
    startSightMut.mutate(practice);
  }

  const finishWarpMut = useMutation({
    retry: false,
    mutationFn: (submission: FrozenWarpSubmission) =>
      withWarpFinishTimeout(
        apiClient.finishSuperWarp(submission.sessionId, submission.answers, submission.locale)
      ),
    onSuccess: (res, submission) => {
      if (activeWarpSessionIdRef.current !== submission.sessionId) return;
      setWarpFinishError(null);
      setIsRetryingWarp(false);
      setWarpResult(res.score);
      setWarpReview(res.review ?? []);
      setWarpExpired(res.expired === true);
      void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
    },
    onError: (err, submission) => {
      if (activeWarpSessionIdRef.current !== submission.sessionId) return;
      setIsRetryingWarp(false);
      if (isSessionNotFoundError(err)) {
        setWarpSessionLost(true);
        setWarpFinishError(null);
        void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
        return;
      }
      // Preserve frozenWarp intact so Retry resubmits the exact same snapshot.
      setWarpFinishError(isAmbiguousWarpFinishError(err) ? "ambiguous" : "server");
    },
  });

  const startWarpMut = useMutation({
    mutationFn: () => apiClient.startSuperWarp(isPractice, locale),
    onMutate: () => setStartError(null),
    onSuccess: (w) => {
      activeWarpSessionIdRef.current = w.sessionId;
      warpLocaleRef.current = locale;
      frozenWarpRef.current = null;
      warpIdxRef.current = 0;
      warpInputRef.current = {};
      warpShownAtRef.current = Date.now();
      warpAutoChangedRef.current = false;
      warpKeyHeldRef.current = false;
      warpAnswersRef.current = {};
      warpGlobalSecRef.current = w.durationSec;
      warpQSecRef.current = w.autoSkipSec;
      warpNextPauseRef.current = 1;
      pauseQueuedRef.current = false;

      setWarpSess(w);
      setWarpIdx(0);
      setWarpInput({});
      setWarpAnswers({});
      setWarpGlobalSec(w.durationSec);
      setWarpQSec(w.autoSkipSec);
      setPauseQueued(false);
      setIsPaused(false);
      setWarpPausesLeft(w.pausesLeft);
      setWarpPauseError(null);
      setFrozenWarp(null);
      setWarpFinishError(null);
      setWarpSessionLost(false);
      setIsRetryingWarp(false);
      setWarpResult(null);
      setWarpReview([]);
      setWarpExpired(false);
      setStartError(null);
      finishWarpMut.reset();
    },
    onError: (err) => {
      setStartError(superNovaErrorMessage(err));
    },
  });

  function setWarpClock(sec: number) {
    warpGlobalSecRef.current = sec;
    setWarpGlobalSec(sec);
  }

  // The server's clock may have run since the page asked it to stop or start.
  function secondsSinceAsked(): number {
    return Math.round((Date.now() - warpClockAskedAtRef.current) / 1000);
  }

  // No reply is worth more time than the sprint has left.
  function warpReplyTimeoutMs(): number {
    return Math.min(WARP_PAUSE_TIMEOUT_MS, warpGlobalSecRef.current * 1000);
  }

  // The question is back on the screen, so the page's clock runs again. If the
  // time ran out while waiting, the answers go in at once, before the server's
  // clock turns them down.
  function playOn(sec: number, error: "pause" | null) {
    const left = Math.max(0, Math.min(warpGlobalSecRef.current, sec));
    setWarpClock(left);
    if (left === 0) {
      beginWarpFinish();
      return;
    }
    warpShownAtRef.current = Date.now();
    setWarpPauseError(error);
    setIsPaused(false);
  }

  const pauseWarpMut = useMutation({
    retry: false,
    // Offline, fail at once instead of waiting for a connection with the clock stopped.
    networkMode: "always",
    mutationFn: ({ sessionId, pause }: { sessionId: string; pause: number }) =>
      withWarpFinishTimeout(
        apiClient.pauseSuperWarp(sessionId, pause, locale),
        warpReplyTimeoutMs()
      ),
    onSuccess: (clock, { sessionId, pause }) => {
      if (activeWarpSessionIdRef.current !== sessionId || frozenWarpRef.current !== null) return;
      warpNextPauseRef.current = pause + 1;
      setWarpPausesLeft(clock.pausesLeft);
      setWarpClock(Math.min(warpGlobalSecRef.current, clock.remainingSec));
    },
    onError: (err, { sessionId }) => {
      if (activeWarpSessionIdRef.current !== sessionId || frozenWarpRef.current !== null) return;
      if (isSessionNotFoundError(err)) {
        setWarpSessionLost(true);
        setIsPaused(false);
        void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
        return;
      }
      playOn(warpGlobalSecRef.current - secondsSinceAsked(), "pause");
    },
  });

  const resumeWarpMut = useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: ({ sessionId, pause }: { sessionId: string; pause: number }) =>
      withWarpFinishTimeout(
        apiClient.resumeSuperWarp(sessionId, pause, locale),
        warpReplyTimeoutMs()
      ),
    onSuccess: (clock, { sessionId }) => {
      if (activeWarpSessionIdRef.current !== sessionId || frozenWarpRef.current !== null) return;
      setWarpPausesLeft(clock.pausesLeft);
      playOn(clock.remainingSec - secondsSinceAsked(), null);
    },
    onError: (err, { sessionId }) => {
      if (activeWarpSessionIdRef.current !== sessionId || frozenWarpRef.current !== null) return;
      if (isSessionNotFoundError(err)) {
        setWarpSessionLost(true);
        setIsPaused(false);
        void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
        return;
      }
      if (isRefusedWarpRequest(err)) {
        setWarpPauseError("resume");
        return;
      }
      // No usable reply: the server's clock may be running, so waiting here
      // could cost the sprint. Playing on is safe either way, because a clock
      // that still stands accepts the answers too.
      playOn(warpGlobalSecRef.current - secondsSinceAsked(), null);
    },
  });

  // The question disappears at once; the server is told in the same moment.
  function pauseWarp() {
    if (!warpSess) return;
    pauseQueuedRef.current = false;
    warpClockAskedAtRef.current = Date.now();
    setPauseQueued(false);
    setWarpPauseError(null);
    setIsPaused(true);
    pauseWarpMut.mutate({ sessionId: warpSess.sessionId, pause: warpNextPauseRef.current });
  }

  function resumeWarp() {
    if (!warpSess) return;
    warpClockAskedAtRef.current = Date.now();
    resumeWarpMut.mutate({ sessionId: warpSess.sessionId, pause: warpNextPauseRef.current - 1 });
  }

  // Freeze an immutable answer snapshot before sending the first finish
  // request, stopping gameplay input and timers immediately.
  function beginWarpFinish(explicitAnswers?: WarpAnswersMap) {
    if (!warpSess || warpResult !== null || frozenWarpRef.current !== null) return;
    const current = warpSess.questions[warpIdxRef.current];
    const frozen = createFrozenWarpSubmission({
      sessionId: warpSess.sessionId,
      locale: warpLocaleRef.current,
      answers: warpAnswersRef.current,
      currentQuestionIndex: current?.index,
      // A half-filled answer counts as left open, like everywhere else.
      currentInput: current && isWarpInputComplete(current) ? warpInputRef.current : {},
      explicitAnswers,
    });
    frozenWarpRef.current = frozen;
    warpAnswersRef.current = frozen.answers;
    pauseQueuedRef.current = false;

    setFrozenWarp(frozen);
    setWarpAnswers(frozen.answers);
    setWarpFinishError(null);
    setIsRetryingWarp(false);
    setPauseQueued(false);
    setIsPaused(false);
    setWarpPauseError(null);
    finishWarpMut.mutate(frozen);
  }

  function isWarpInputComplete({ question }: SuperWarpStart["questions"][number]) {
    const keys =
      question.inputType === "mcq" ? ["choice"] : answerParts(question).map((part) => part.key);
    return isCompleteWarpAnswer(keys, warpInputRef.current);
  }

  function finishWarpNow() {
    beginWarpFinish();
  }

  function retryWarpFinish() {
    const frozen = frozenWarpRef.current;
    if (!frozen || finishWarpMut.isPending || warpResult !== null) return;
    setWarpFinishError(null);
    setIsRetryingWarp(true);
    finishWarpMut.mutate(frozen);
  }

  function exitWarpSession() {
    activeWarpSessionIdRef.current = null;
    frozenWarpRef.current = null;
    warpInputRef.current = {};
    warpAnswersRef.current = {};
    pauseQueuedRef.current = false;

    setWarpSess(null);
    setFrozenWarp(null);
    setWarpFinishError(null);
    setWarpSessionLost(false);
    setIsRetryingWarp(false);
    setWarpResult(null);
    setWarpReview([]);
    setWarpExpired(false);
    setIsPaused(false);
    setPauseQueued(false);
    setWarpPauseError(null);
    finishWarpMut.reset();
    void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
  }

  function restartWarpSession() {
    exitWarpSession();
    startWarpMut.mutate();
  }

  // Ref mirrors so the timer interval can call the latest finish and pause
  // logic without re-creating itself on every keystroke.
  const finishWarpNowRef = useRef<() => void>(() => {});
  const warpQuestionTimeUpRef = useRef<() => void>(() => {});
  useEffect(() => {
    finishWarpNowRef.current = finishWarpNow;
    warpQuestionTimeUpRef.current = () => leaveWarpQuestion(null);
  });

  // Super Sight countdown. It reads the clock instead of counting ticks, because
  // a phone that sleeps stops the ticks but not the server's deadline.
  useEffect(() => {
    if (!sightRunning || sightTimeUp) return;
    const id = window.setInterval(() => {
      setSightTimeLeft(Math.max(0, Math.ceil((sightEndsAtRef.current - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sightRunning, sightTimeUp]);

  // At 0:00 the round ends by itself.
  const finishSightAtZeroRef = useRef<() => void>(() => {});
  useEffect(() => {
    finishSightAtZeroRef.current = () => {
      setSightLeaveAsked(false);
      if (sightSess && !finishSightMut.isPending) {
        finishSightMut.mutate({ sessionId: sightSess.sessionId, leave: false });
      }
    };
  });
  useEffect(() => {
    if (sightTimeUp) finishSightAtZeroRef.current();
  }, [sightTimeUp]);

  // Super Warp dual timer (2-min global + 10s per question)
  useEffect(() => {
    if (!warpSess || warpResult !== null || frozenWarp !== null || isPaused) return;
    const id = window.setInterval(() => {
      if (frozenWarpRef.current !== null) return;

      const nextGlobal = warpGlobalSecRef.current - 1;
      if (nextGlobal <= 0) {
        warpGlobalSecRef.current = 0;
        setWarpGlobalSec(0);
        finishWarpNowRef.current();
        return;
      }
      warpGlobalSecRef.current = nextGlobal;
      setWarpGlobalSec(nextGlobal);

      const nextQ = warpQSecRef.current - 1;
      if (nextQ <= 0) {
        warpQuestionTimeUpRef.current();
        return;
      }
      warpQSecRef.current = nextQ;
      setWarpQSec(nextQ);
    }, 1000);
    return () => window.clearInterval(id);
  }, [warpSess, warpResult, frozenWarp, isPaused]);

  // Every new question is ready for the keyboard. On a touch screen that would
  // cover a picture, and options need no keyboard at all.
  useEffect(() => {
    const question = warpSess?.questions[warpIdx]?.question;
    if (!question || frozenWarp !== null || isPaused) return;
    const choice = question.inputType === "mcq";
    const field = warpFieldsRef.current[choice ? "choice" : answerParts(question)[0]!.key];
    if (!field) return;
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (touch && (choice || question.diagram)) field.blur();
    else field.focus({ preventScroll: choice });
  }, [warpSess, warpIdx, frozenWarp, isPaused]);

  function changeWarpInput(key: string, value: string) {
    if (frozenWarpRef.current !== null) return;
    if (key === "choice") {
      submitWarpQuestion({ choice: value });
      return;
    }
    // The box stays in the page, so a digit meant for the question that just
    // ran out would land in this one.
    if (warpAutoChangedRef.current && inWarpGuard()) return;
    const next = { ...warpInputRef.current, [key]: value };
    warpInputRef.current = next;
    setWarpInput(next);
  }

  function inWarpGuard() {
    return Date.now() - warpShownAtRef.current < WARP_TAP_GUARD_MS;
  }

  function submitWarpQuestion(answer: WarpAnswer) {
    if (isPaused) return;
    // Too early to be meant for this question: the screen has just changed by
    // itself, or it is an empty second press right after an answer.
    const early =
      warpAutoChangedRef.current ||
      "choice" in answer ||
      (warpIdxRef.current > 0 && !hasAnswer(answer));
    if (early && inWarpGuard()) return;
    leaveWarpQuestion(answer);
  }

  // Goes on to the next question, or ends the sprint after the last one. Without
  // an answer the 10 seconds are over: what the child has typed by then counts,
  // if every box is filled in.
  function leaveWarpQuestion(answer: WarpAnswer | null) {
    if (!warpSess || warpResult !== null || frozenWarpRef.current !== null) return;
    const current = warpSess.questions[warpIdxRef.current];
    if (!current) return;
    const nextIdx = warpIdxRef.current + 1;
    const isLast = nextIdx >= warpSess.questions.length;
    if (!answer && isLast) {
      warpQSecRef.current = 0;
      setWarpQSec(0);
      beginWarpFinish();
      return;
    }
    const given = answer ?? (isWarpInputComplete(current) ? warpInputRef.current : null);
    if (given) {
      const nextAnswers = { ...warpAnswersRef.current, [current.index]: trimWarpAnswer(given) };
      warpAnswersRef.current = nextAnswers;
      setWarpAnswers(nextAnswers);
    }
    warpInputRef.current = {};
    setWarpInput({});
    warpShownAtRef.current = Date.now();
    warpAutoChangedRef.current = answer === null;
    warpKeyHeldRef.current = true;
    if (isLast) {
      beginWarpFinish(warpAnswersRef.current);
      return;
    }
    // The next question gets the full 10 seconds, also after a pause.
    warpIdxRef.current = nextIdx;
    setWarpIdx(nextIdx);
    warpQSecRef.current = warpSess.autoSkipSec;
    setWarpQSec(warpSess.autoSkipSec);
    if (pauseQueuedRef.current) pauseWarp();
  }

  function dropHeldWarpKey(event: KeyboardEvent) {
    if (!event.repeat) warpKeyHeldRef.current = false;
    else if (warpKeyHeldRef.current) event.preventDefault();
  }

  // Active Super Sight Screen
  if (sightSess) {
    if (sightSessionLost) {
      return (
        <div className="mx-auto max-w-2xl space-y-4">
          <h1 className="text-2xl font-extrabold text-white">{sightSess.title}</h1>
          <GalaxyCard className="space-y-4 border-amber-400/40 bg-amber-500/10 py-8 text-center">
            <AlertTriangle className="mx-auto h-9 w-9 text-amber-300" aria-hidden="true" />
            <div role="alert" className="space-y-2">
              <h2 className="text-xl font-extrabold text-amber-100">
                {t("superNova.sessionNotFoundTitle")}
              </h2>
              <p className="text-sm text-amber-50/90">{t("superNova.sessionNotFoundBody")}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <GalaxyButton onClick={restartSightSession} disabled={startSightMut.isPending}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t("superNova.startAgain")}
              </GalaxyButton>
              <GalaxyButton variant="secondary" onClick={leaveSightSession}>
                {t("superNova.backToHub")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        </div>
      );
    }

    const sightRanOut =
      sightSess.endReason === "time_up" || (sightSess.endReason === "left" && sightTimeLeft <= 0);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">{sightSess.title}</h1>
            {sightRunning && !sightTimeUp ? (
              <p className="text-sm text-cyan-200">{t("superNova.sightTapHint")}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-emerald-500/20 px-3 py-2 text-sm font-bold text-emerald-200">
              {t("superNova.sightFound", { found: sightSess.foundCount })}
            </span>
            <span className="rounded-xl bg-rose-500/20 px-3 py-2 text-sm font-bold text-rose-200">
              {t("superNova.sightWrong", { wrong: sightSess.wrongCount, max: sightSess.maxWrong })}
            </span>
            <span className="rounded-xl bg-indigo-500/20 px-3 py-2 text-sm font-bold text-white planetlogi-tabular">
              {Math.floor(sightTimeLeft / 60)}:{String(sightTimeLeft % 60).padStart(2, "0")}
            </span>
          </div>
        </div>

        {sightTapError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-2 text-sm font-semibold text-rose-200"
          >
            {sightTapError}
          </div>
        ) : null}

        {sightFeedback ? (
          <div
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${
              sightFeedback === "hit"
                ? "bg-emerald-500/20 text-emerald-200"
                : "bg-amber-500/20 text-amber-200"
            }`}
          >
            {sightFeedback === "hit"
              ? sightPractice
                ? t("superNova.sightHitPractice")
                : t("superNova.sightHit")
              : t("superNova.sightMiss")}
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <GalaxyCard className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {t("superNova.sightSceneA")}
            </p>
            <CosmicScene objects={sightSess.sceneA ?? []} sceneTestId="super-sight-scene-a" />
          </GalaxyCard>
          <GalaxyCard className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              {t("superNova.sightSceneB")}
            </p>
            <CosmicScene
              objects={sightSess.sceneB ?? []}
              hotspotObjects={sightSess.sceneA ?? []}
              foundPoints={sightSess.foundPoints}
              sceneTestId="super-sight-scene-b"
              targetLabel={(id) => t("superNova.sightTarget", { n: id })}
              onTapNormalized={(x, y) => {
                if (
                  sightRunning &&
                  !sightTimeUp &&
                  !tapSightMut.isPending &&
                  !finishSightMut.isPending
                ) {
                  tapSightMut.mutate({
                    sessionId: sightSess.sessionId,
                    x,
                    y,
                    practice: sightPractice,
                  });
                }
              }}
            />
          </GalaxyCard>
        </div>

        {sightSess.completed ? (
          <GalaxyCard className="flex flex-wrap items-center justify-between gap-4 border-emerald-400/40 bg-emerald-500/10">
            <div role="status">
              <h2 className="text-xl font-extrabold text-emerald-200">
                {sightRanOut ? t("superNova.sightTimeUp") : t("superNova.sightComplete")}
              </h2>
              {sightRanOut ? (
                <p className="text-sm text-white">
                  {t("superNova.sightTimeUpFound", { found: sightSess.foundCount })}
                </p>
              ) : null}
              <p className="text-sm text-white">
                {sightPractice
                  ? t("superNova.sightPracticeScore", { score: sightSess.score })
                  : t("superNova.scoreAward", { score: sightSess.score })}
              </p>
            </div>
            <GalaxyButton onClick={leaveSightSession}>{t("superNova.backToHub")}</GalaxyButton>
          </GalaxyCard>
        ) : sightTimeUp ? (
          <GalaxyCard className="flex flex-wrap items-center justify-between gap-4 border-amber-400/40 bg-amber-500/10">
            <div>
              <h2 className="text-xl font-extrabold text-amber-100">{t("superNova.sightTimeUp")}</h2>
              {finishSightMut.isError ? (
                <p role="alert" className="text-sm text-amber-50/90">
                  {t("superNova.sightFinishError")}
                </p>
              ) : (
                <p role="status" className="text-sm text-amber-50/90">
                  {t("superNova.sightSaving")}
                </p>
              )}
            </div>
            {finishSightMut.isError ? (
              <div className="flex flex-wrap items-center gap-3">
                <GalaxyButton
                  onClick={() =>
                    finishSightMut.mutate({ sessionId: sightSess.sessionId, leave: false })
                  }
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {t("superNova.retry")}
                </GalaxyButton>
                {/* The hub records a round whose time is up, so leaving loses nothing. */}
                <GalaxyButton
                  variant="secondary"
                  onClick={() => {
                    leaveSightSession();
                    void qc.invalidateQueries({ queryKey: ["super-nova-hub"] });
                  }}
                >
                  {t("superNova.backToHub")}
                </GalaxyButton>
              </div>
            ) : null}
          </GalaxyCard>
        ) : (
          <GalaxyButton variant="secondary" onClick={askToLeaveSight}>
            {t("superNova.backToHub")}
          </GalaxyButton>
        )}

        <ConfirmDialog
          open={sightLeaveAsked && sightRunning && !sightTimeUp}
          title={t("superNova.sightLeaveTitle")}
          description={
            sightSess.foundCount === 0
              ? t("superNova.sightLeaveBodyEmpty")
              : sightPractice
                ? t("superNova.sightLeaveBodyPractice", { score: sightSess.score })
                : t("superNova.sightLeaveBody", { score: sightSess.score })
          }
          confirmVariant="primary"
          confirmLabel={
            finishSightMut.isPending
              ? t("superNova.sightSaving")
              : finishSightMut.isError
                ? t("superNova.retry")
                : t("superNova.sightLeaveConfirm")
          }
          confirmDisabled={finishSightMut.isPending}
          cancelLabel={t("superNova.sightLeaveCancel")}
          onConfirm={() => finishSightMut.mutate({ sessionId: sightSess.sessionId, leave: true })}
          onCancel={() => setSightLeaveAsked(false)}
        >
          {finishSightMut.isError ? (
            <p role="alert" className="text-sm font-semibold text-rose-200">
              {t("superNova.sightFinishError")}
            </p>
          ) : null}
        </ConfirmDialog>
      </div>
    );
  }

  // Active Super Warp Screen
  if (warpSess) {
    if (warpSessionLost) {
      return (
        <div className="mx-auto max-w-2xl space-y-4">
          <h1 className="text-2xl font-extrabold text-white">{t("superNova.warpTitle")}</h1>
          <GalaxyCard className="space-y-4 border-amber-400/40 bg-amber-500/10 py-8 text-center">
            <AlertTriangle className="mx-auto h-9 w-9 text-amber-300" aria-hidden="true" />
            <div role="alert" className="space-y-2">
              <h2 className="text-xl font-extrabold text-amber-100">
                {t("superNova.sessionNotFoundTitle")}
              </h2>
              <p className="text-sm text-amber-50/90">{t("superNova.sessionNotFoundBody")}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <GalaxyButton onClick={restartWarpSession} disabled={startWarpMut.isPending}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t("superNova.startAgain")}
              </GalaxyButton>
              <GalaxyButton variant="secondary" onClick={exitWarpSession}>
                {t("superNova.backToHub")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        </div>
      );
    }

    const activeQ = warpSess.questions[warpIdx];
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-white">{t("superNova.warpTitle")}</h1>
          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-indigo-500/25 px-3 py-1.5 text-sm font-bold text-white planetlogi-tabular">
              {t("superNova.warpTimeLeft")}: {Math.floor(warpGlobalSec / 60)}:
              {String(warpGlobalSec % 60).padStart(2, "0")}
            </span>
            <span className="rounded-xl bg-amber-500/25 px-3 py-1.5 text-sm font-bold text-amber-200 planetlogi-tabular">
              {t("superNova.warpQuestionTimer")}: {warpQSec}s
            </span>
          </div>
        </div>

        {warpResult !== null && warpExpired ? (
          <GalaxyCard className="space-y-4 text-center py-8">
            <h2 className="text-2xl font-extrabold text-amber-200">
              {t("social:superWarp.expiredTitle")}
            </h2>
            <p className="text-base text-white">{t("social:superWarp.expiredBody")}</p>
            <GalaxyButton onClick={exitWarpSession}>{t("superNova.backToHub")}</GalaxyButton>
          </GalaxyCard>
        ) : warpResult !== null ? (
          <GalaxyCard className="space-y-5 text-center py-8">
            <h2
              className={`text-2xl font-extrabold ${warpResult > 0 ? "text-emerald-300" : "text-cyan-200"}`}
            >
              {t("superNova.warpResultTitle")}
            </h2>
            <p className="text-lg font-bold text-white">
              {warpResult > 0
                ? t("superNova.warpResultScore", { score: warpResult })
                : t("superNova.warpResultNone")}
            </p>
            <GalaxyButton onClick={exitWarpSession}>{t("superNova.backToHub")}</GalaxyButton>
            {warpReview.length > 0 ? <AnswerReview items={warpReview} locale={locale} /> : null}
          </GalaxyCard>
        ) : frozenWarp !== null ? (
          <GalaxyCard className="space-y-4 text-center py-8 border-cyan-400/35">
            {finishWarpMut.isPending || warpFinishError === null ? (
              <Lock className="mx-auto h-9 w-9 text-cyan-300" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mx-auto h-9 w-9 text-rose-300" aria-hidden="true" />
            )}
            <p className="inline-block rounded-xl bg-indigo-500/20 px-3 py-1.5 text-sm font-bold text-cyan-200 planetlogi-tabular">
              {t("social:superWarp.lockedAnswersCount", {
                count: frozenWarp.answeredCount,
                total: warpSess.questions.length,
              })}
            </p>
            {finishWarpMut.isPending || warpFinishError === null ? (
              <div className="space-y-3">
                <h2 className="text-xl font-extrabold text-cyan-200">
                  {t("social:superWarp.finalizingTitle")}
                </h2>
                <p role="status" className="text-sm text-cyan-100">
                  {t("social:superWarp.finalizingBody")}
                </p>
                {isRetryingWarp ? (
                  <GalaxyButton disabled>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {t("social:superWarp.retryingFinish")}
                  </GalaxyButton>
                ) : null}
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-rose-400/40 bg-rose-500/10 p-4 text-left"
                >
                  <h2 className="text-lg font-extrabold text-rose-200">
                    {t("social:superWarp.finishErrorTitle")}
                  </h2>
                  <p className="text-sm text-rose-100">
                    {warpFinishError === "ambiguous"
                      ? t("social:superWarp.finishAmbiguousError")
                      : t("social:superWarp.finishErrorBody")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <GalaxyButton onClick={retryWarpFinish} disabled={finishWarpMut.isPending}>
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {t("social:superWarp.retryFinish")}
                  </GalaxyButton>
                  <GalaxyButton
                    variant="secondary"
                    onClick={exitWarpSession}
                    disabled={finishWarpMut.isPending}
                  >
                    {t("superNova.backToHub")}
                  </GalaxyButton>
                </div>
              </div>
            )}
          </GalaxyCard>
        ) : isPaused ? (
          <GalaxyCard className="space-y-4 text-center py-8">
            <h2 className="text-xl font-extrabold text-cyan-200">{t("superNova.warpPausedTitle")}</h2>
            <p className="text-sm text-slate-300">{t("superNova.warpPausedBody")}</p>
            {warpPauseError === "resume" ? (
              <p role="alert" className="text-sm font-semibold text-amber-200">
                {t("social:superWarp.resumeFailed")}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <GalaxyButton
                onClick={resumeWarp}
                disabled={pauseWarpMut.isPending || resumeWarpMut.isPending}
              >
                <Play className="h-4 w-4 mr-1" /> {t("superNova.warpResume")}
              </GalaxyButton>
              {warpPauseError === "resume" ? (
                <GalaxyButton
                  variant="secondary"
                  onClick={finishWarpNow}
                  disabled={resumeWarpMut.isPending}
                >
                  {t("superNova.warpFinish")}
                </GalaxyButton>
              ) : null}
            </div>
          </GalaxyCard>
        ) : activeQ ? (
          <GalaxyCard className="space-y-4">
            <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              #{activeQ.index} / {warpSess.questions.length}
            </p>
            {warpPauseError === "pause" ? (
              <p role="alert" className="text-sm font-semibold text-amber-200">
                {t("social:superWarp.pauseFailed")}
              </p>
            ) : null}
            <QuestionStem question={activeQ.question} className="text-xl font-bold text-white" />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitWarpQuestion(warpInputRef.current);
              }}
              onKeyDownCapture={dropHeldWarpKey}
              className="flex flex-wrap items-end gap-3"
            >
              <AnswerFields
                question={activeQ.question}
                idPrefix="warp-ans"
                values={warpInput}
                onChange={changeWarpInput}
                labelFor={(part) => part.label ?? t("superNova.answerLabel")}
                registerField={(key, el) => {
                  warpFieldsRef.current[key] = el;
                }}
              />
              {activeQ.question.inputType === "mcq" ? null : (
                <GalaxyButton type="submit" className="min-h-12">
                  {t("superNova.submitAnswer")}
                </GalaxyButton>
              )}
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {warpPausesLeft === undefined ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={warpPausesLeft <= 0}
                    onClick={() => {
                      if (frozenWarpRef.current !== null) return;
                      const next = !pauseQueuedRef.current;
                      pauseQueuedRef.current = next;
                      setPauseQueued(next);
                    }}
                    className="flex min-h-11 items-center gap-2 rounded-xl border border-indigo-400/30 bg-white/5 px-3 text-sm font-semibold text-indigo-200 hover:bg-white/10 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Pause className="h-4 w-4" />
                    {pauseQueued ? t("superNova.warpPauseQueued") : t("superNova.warpPauseAfter")}
                  </button>
                  <span className="text-xs font-semibold text-slate-300 planetlogi-tabular">
                    {t("social:superWarp.pausesLeft", { left: warpPausesLeft })}
                  </span>
                </div>
              )}
              <GalaxyButton variant="secondary" onClick={finishWarpNow}>
                {t("superNova.warpFinish")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        ) : null}
      </div>
    );
  }

  // Main Super Nova Hub
  const hub = hubQuery.data;
  if (hubQuery.isError || !hub) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("superNova.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("superNova.subtitle")}</p>
          <p className="mt-1 text-xs text-cyan-300">{t("superNova.openHours")}</p>
        </div>
        <GalaxyCard className="space-y-4">
          {hubQuery.isError ? (
            <>
              <p role="alert" className="text-sm font-semibold text-rose-200">
                {t("superNova.loadError")}
              </p>
              <GalaxyButton onClick={() => void hubQuery.refetch()}>
                {t("superNova.retry")}
              </GalaxyButton>
            </>
          ) : (
            <p role="status" className="text-sm font-semibold text-slate-300">
              {t("superNova.loading")}
            </p>
          )}
        </GalaxyCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("superNova.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("superNova.subtitle")}</p>
          <p className="mt-1 text-xs text-cyan-300">{t("superNova.openHours")}</p>
        </div>
        <GalaxyCard className="flex items-center gap-3 px-5 py-3 border-cyan-400/35">
          <Gem className="h-7 w-7 text-[#22D3EE]" />
          <div>
            <p className="text-xs font-semibold text-slate-300">{t("superNova.weeklyDiamond")}</p>
            <p className="text-2xl font-extrabold text-white planetlogi-tabular">
              {hub.weeklyDiamondScore} S
            </p>
          </div>
        </GalaxyCard>
      </div>

      {/* Practice vs Challenge Switcher */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setIsPractice(false);
            setStartError(null);
          }}
          className={`min-h-11 rounded-xl px-4 text-sm font-bold cursor-pointer ${
            !isPractice ? "bg-[#6366F1] text-white" : "bg-white/10 text-slate-300"
          }`}
        >
          🏆 {t("superNova.challengeMode")}
        </button>
        <button
          type="button"
          onClick={() => {
            setIsPractice(true);
            setStartError(null);
          }}
          className={`min-h-11 rounded-xl px-4 text-sm font-bold cursor-pointer ${
            isPractice ? "bg-emerald-600 text-white" : "bg-white/10 text-slate-300"
          }`}
        >
          🧪 {t("superNova.practiceMode")}
        </button>
        {isPractice ? <span className="text-xs text-emerald-300">{t("superNova.practiceHint")}</span> : null}
      </div>

      {!hub.isOpen && !isPractice ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4"
        >
          <p className="text-sm font-semibold text-amber-100">
            {t("superNova.closedBanner", {
              when: formatNextOpen(hub.nextOpenAt),
            })}
          </p>
          <GalaxyButton
            onClick={() => {
              setIsPractice(true);
              setStartError(null);
            }}
          >
            {t("superNova.switchToPractice")}
          </GalaxyButton>
        </div>
      ) : null}

      {startError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-3.5 text-sm font-semibold text-rose-200"
        >
          {startError}
        </div>
      ) : null}

      {/* Two Game Mode Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <GalaxyCard className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/20 text-cyan-300">
              <Eye className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold text-white">{t("superNova.sightTitle")}</h2>
              <p className="text-sm text-slate-300">{t("superNova.sightDesc")}</p>
            </div>
          </div>
          <GalaxyButton
            onClick={() => startSightMut.mutate(isPractice)}
            disabled={startSightMut.isPending || (!hub.isOpen && !isPractice)}
          >
            {t("superNova.sightStart")}
          </GalaxyButton>
        </GalaxyCard>

        <GalaxyCard className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
              <Zap className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold text-white">{t("superNova.warpTitle")}</h2>
              <p className="text-sm text-slate-300">{t("superNova.warpDesc")}</p>
            </div>
          </div>
          <GalaxyButton
            onClick={() => startWarpMut.mutate()}
            disabled={startWarpMut.isPending || (!hub.isOpen && !isPractice)}
          >
            {t("superNova.warpStart")}
          </GalaxyButton>
        </GalaxyCard>
      </div>

      {/* Score History */}
      <GalaxyCard className="space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-indigo-300" />
          <h2 className="text-lg font-bold text-white">{t("superNova.historyTitle")}</h2>
        </div>
        {hub.history.length ? (
          <>
            <div className="divide-y divide-indigo-400/15">
              {hub.history.map((h) => (
                <div key={h.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-semibold text-white">
                    {h.mode === "SUPER_SIGHT" ? t("superNova.sightTitle") : t("superNova.warpTitle")}{" "}
                    {h.isPractice ? `(${t("superNova.practiceMode")})` : ""}
                  </span>
                  <span className="font-bold text-cyan-300 planetlogi-tabular">
                    {h.isPractice
                      ? t("superNova.practiceHistoryScore", { score: h.score })
                      : t("superNova.scoreAward", { score: h.score })}
                  </span>
                </div>
              ))}
            </div>
            {hub.historyPages && hub.historyPages > 1 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <GalaxyButton
                  variant="secondary"
                  disabled={(hub.historyPage ?? 1) >= hub.historyPages}
                  onClick={() => setHubPage((p) => p + 1)}
                >
                  {t("superNova.historyOlder")}
                </GalaxyButton>
                <span className="text-xs font-semibold text-slate-400 planetlogi-tabular">
                  {t("superNova.historyPageLabel", {
                    page: hub.historyPage ?? 1,
                    total: hub.historyPages,
                  })}
                </span>
                <GalaxyButton
                  variant="secondary"
                  disabled={(hub.historyPage ?? 1) <= 1}
                  onClick={() => setHubPage((p) => Math.max(1, p - 1))}
                >
                  {t("superNova.historyNewer")}
                </GalaxyButton>
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-slate-400">{t("superNova.historyEmpty")}</p>
        )}
      </GalaxyCard>
    </div>
  );
}
