import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Clock, Coins, Lock, Trophy } from "lucide-react";
import { formatClockTime, type Locale } from "@planetlogi/i18n";
import { ApiError, type BrainGalaxyHeartbeat, type MiniGameZone } from "@planetlogi/api-client";
import {
  createMemoryDeck,
  formatGameDecimal,
  generateBalancePuzzle,
  generateFlexRound,
  generatePathfinderLevel,
  generateSpeedRound,
  isScaleBalanced,
  type BrainGameMove,
  type MemoryCard,
} from "@planetlogi/brain-games";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import {
  enterBrainGalaxySession,
  exitBrainGalaxySession,
  fetchAstroCoinBalance,
  fetchBrainGalaxyHub,
  sendSessionHeartbeat,
  submitSessionScore,
} from "./brainGalaxyApi";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { RoundFeedbackBanner, useRoundFeedback } from "./useRoundFeedback";
import {
  applyHubRefreshState,
  applyReconciledSyncResult,
  isSyncFailureBlockingToday,
  type SyncFailureState,
} from "./sessionState";
import {
  PendingSubmissionGate,
  captureLeavingSessionSnapshot,
  resolveFinalSyncOutcome,
  resolveLeavingSessionAfterDrain,
  resolveScoreDisplayAfterSubmit,
  type LeavingSessionSnapshot,
} from "./brainGalaxyFlow";

function formatClock(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

interface ActiveSessionMeta {
  sessionId?: string;
  sessionDate: string;
  seed: number;
  idleTimeoutSec: number;
}

interface PendingScoreState {
  gameId: string;
  score: number;
  sessionId?: string;
  moves: BrainGameMove[];
}

export function BrainGalaxyPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("brain-galaxy");
  const qc = useQueryClient();

  const [activeGame, setActiveGame] = useState<MiniGameZone | null>(null);
  const [activeSession, setActiveSession] = useState<ActiveSessionMeta | null>(null);
  const [remainingSecOverride, setRemainingSec] = useState<number | null>(null);
  const [timerLockedOverride, setTimerLocked] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [moves, setMoves] = useState<BrainGameMove[]>([]);
  const [scoreNotice, setScoreNotice] = useState<string | null>(null);
  const [scoreNoticeIsWarning, setScoreNoticeIsWarning] = useState(false);
  const [scoreError, setScoreError] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [closedDuringGame, setClosedDuringGame] = useState(false);
  const [pendingScore, setPendingScore] = useState<PendingScoreState | null>(null);
  const [syncFailure, setSyncFailure] = useState<SyncFailureState | null>(null);
  const [exitDrainPending, setExitDrainPending] = useState(false);
  const [pendingUnlockZone, setPendingUnlockZone] = useState<MiniGameZone | null>(null);
  const roundFeedback = useRoundFeedback();
  const clearFeedback = roundFeedback.clearFeedback;

  const finalHeartbeatSent = useRef(false);
  const localTimerExpired = useRef(false);
  const gameSession = useRef(0);
  const activeSessionRef = useRef<ActiveSessionMeta | null>(null);
  const activeGameRef = useRef<MiniGameZone | null>(null);
  const movesRef = useRef<BrainGameMove[]>([]);
  const scoreRef = useRef(0);
  const lastSubmittedMoveCountRef = useRef(0);
  const submissionSeqRef = useRef(0);
  const lastAppliedSubmissionSeqRef = useRef(0);
  const [submissionGate] = useState(() => new PendingSubmissionGate());
  const leavingSessionRef = useRef<LeavingSessionSnapshot | null>(null);

  function clearStageTimers() {
    clearFeedback();
  }

  // Per-game interactive state
  const [memoryBoard, setMemoryBoard] = useState(0);
  const [deck, setDeck] = useState<MemoryCard[]>(() => createMemoryDeck(1));
  const [flippedIds, setFlippedIds] = useState<string[]>([]);
  const [flexIdx, setFlexIdx] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [balanceLvl, setBalanceLvl] = useState(0);
  const [chosenWeights, setChosenWeights] = useState<number[]>([]);
  const [pathLvl, setPathLvl] = useState(0);
  const [chosenTileIdxs, setChosenTileIdxs] = useState<number[]>([]);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);
  useEffect(() => {
    activeGameRef.current = activeGame;
  }, [activeGame]);
  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);
  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  const hubQuery = useQuery({
    queryKey: ["brain-galaxy-hub", locale],
    queryFn: () => fetchBrainGalaxyHub(locale),
  });
  const balanceQuery = useQuery({
    queryKey: ["brain-galaxy-balance"],
    queryFn: fetchAstroCoinBalance,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const coinBalance = balanceQuery.data;
  const feedbackShowingRef = useRef(false);
  const refetchHub = hubQuery.refetch;
  const lastHubDate = useRef<string | undefined>(undefined);
  const closedDuringGameRef = useRef(false);
  const syncFailureRef = useRef<SyncFailureState | null>(null);

  useEffect(() => {
    closedDuringGameRef.current = closedDuringGame;
  }, [closedDuringGame]);
  useEffect(() => {
    syncFailureRef.current = syncFailure;
  }, [syncFailure]);

  useEffect(() => {
    if (!hubQuery.data) return;
    const transition = applyHubRefreshState({
      previousLocalDate: lastHubDate.current,
      hub: hubQuery.data,
      closedDuringGame: closedDuringGameRef.current,
      syncFailure: syncFailureRef.current,
      sessionActive: activeGameRef.current !== null,
    });
    lastHubDate.current = transition.nextLocalDate;
    if (transition.clearTimerOverrides) {
      setRemainingSec(null);
      setTimerLocked(null);
    }
    if (transition.nextClosedDuringGame !== closedDuringGameRef.current) {
      setClosedDuringGame(transition.nextClosedDuringGame);
    }
    if (transition.clearErrorNotice) {
      setErrorNotice(null);
    }
    if (transition.nextSyncFailure !== syncFailureRef.current) {
      setSyncFailure(transition.nextSyncFailure);
    }
  }, [hubQuery.data]);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const result = await refetchHub();
      if (!cancelled && result.isSuccess && result.data) {
        const transition = applyHubRefreshState({
          previousLocalDate: lastHubDate.current,
          hub: result.data,
          closedDuringGame: closedDuringGameRef.current,
          syncFailure: syncFailureRef.current,
          sessionActive: activeGameRef.current !== null,
        });
        lastHubDate.current = transition.nextLocalDate;
        if (transition.clearTimerOverrides) {
          setRemainingSec(null);
          setTimerLocked(null);
        }
        if (transition.nextClosedDuringGame !== closedDuringGameRef.current) {
          setClosedDuringGame(transition.nextClosedDuringGame);
        }
        if (transition.clearErrorNotice) {
          setErrorNotice(null);
        }
        if (transition.nextSyncFailure !== syncFailureRef.current) {
          setSyncFailure(transition.nextSyncFailure);
        }
      }
    };
    if (closedDuringGame) void check();
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [closedDuringGame, refetchHub]);

  // Best-effort keepalive session exit on tab hide / reload / close.
  useEffect(() => {
    const onPageHide = () => {
      const meta = activeSessionRef.current;
      if (!meta?.sessionId || localTimerExpired.current) return;
      void exitBrainGalaxySession(meta.sessionId, true).catch(() => {
        // Server reconciles remaining elapsed time on next hub load, entry, or idle timeout.
      });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, []);

  const currentLocalDate = hubQuery.data?.localDate;
  const remainingSec = remainingSecOverride ?? hubQuery.data?.remainingSec ?? 1500;
  const timerLocked = timerLockedOverride ?? hubQuery.data?.isLockedByTimer ?? false;
  const syncBlocksToday = isSyncFailureBlockingToday(syncFailure, currentLocalDate);

  function applySyncOutcome(res: BrainGalaxyHeartbeat) {
    const view = applyReconciledSyncResult(res, lastHubDate.current ?? currentLocalDate);
    if (view.localDate) {
      lastHubDate.current = view.localDate;
    }
    setRemainingSec(view.remainingSec);
    setTimerLocked(view.isLockedByTimer);
    if (view.dayRolledOver && view.isOpen !== false) {
      setClosedDuringGame(false);
      setErrorNotice(null);
    } else if (view.isOpen === false) {
      setClosedDuringGame(true);
    }
  }

  function snapshotPendingScore(gameId: string, overrideSessionId?: string): PendingScoreState {
    return {
      gameId,
      score: scoreRef.current,
      sessionId: overrideSessionId ?? activeSessionRef.current?.sessionId,
      moves: [...movesRef.current],
    };
  }

  const enterMut = useMutation({
    mutationFn: (gameId: string) => enterBrainGalaxySession(gameId, locale),
    onSuccess: (res, gameId) => {
      gameSession.current += 1;
      const fullZone =
        hubQuery.data?.zones.find((z) => z.gameId === gameId) ?? res.zone;
      const seed = res.seed ?? 0;
      const meta: ActiveSessionMeta = {
        sessionId: res.sessionId,
        sessionDate: res.sessionDate ?? hubQuery.data?.localDate ?? "",
        seed,
        idleTimeoutSec: res.idleTimeoutSec ?? hubQuery.data?.idleTimeoutSec ?? 120,
      };
      setActiveGame(fullZone);
      setActiveSession(meta);
      activeGameRef.current = fullZone;
      activeSessionRef.current = meta;
      setRemainingSec(res.heartbeat.remainingSec);
      setTimerLocked(res.heartbeat.isLockedByTimer);
      setScore(0);
      scoreRef.current = 0;
      setMoves([]);
      movesRef.current = [];
      lastSubmittedMoveCountRef.current = 0;
      submissionSeqRef.current = 0;
      lastAppliedSubmissionSeqRef.current = 0;
      finalHeartbeatSent.current = false;
      localTimerExpired.current = false;
      setSyncFailure(null);
      setScoreNotice(null);
      setScoreNoticeIsWarning(false);
      setScoreError(false);
      setErrorNotice(null);
      clearStageTimers();
      leavingSessionRef.current = null;
      setMemoryBoard(0);
      setDeck(createMemoryDeck(seed > 0 ? seed : 1));
      setFlippedIds([]);
      setFlexIdx(0);
      setSpeedIdx(0);
      setBalanceLvl(0);
      setChosenWeights([]);
      setPathLvl(0);
      setChosenTileIdxs([]);
      setPendingUnlockZone(null);
      void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
      void qc.invalidateQueries({ queryKey: ["brain-galaxy-balance"] });
    },
    onError: (err: Error) => {
      if (err instanceof ApiError) {
        const msg = (err.detail ?? "").toLowerCase();
        if (err.status === 400 && msg.includes("insufficient")) {
          setErrorNotice(t("entryInsufficientCoins"));
          return;
        }
        if (err.status === 403 && msg.includes("operating hours")) {
          setClosedDuringGame(true);
          setErrorNotice(t("closedDuringGame"));
          void refetchHub();
          return;
        }
        if (err.status === 403 && msg.includes("daily")) {
          setTimerLocked(true);
          setRemainingSec(0);
          setErrorNotice(t("timerExpiredTitle"));
          void refetchHub();
          return;
        }
      }
      setErrorNotice(t("entryError"));
    },
  });

  const heartbeatMut = useMutation({
    mutationFn: (vars: {
      gameId: string;
      elapsedSec: number;
      session: number;
      sessionId?: string;
    }) =>
      sendSessionHeartbeat({
        gameId: vars.gameId,
        elapsedSec: vars.elapsedSec,
        sessionId: vars.sessionId,
      }),
    onSuccess: (hb, vars) => {
      if (vars.session !== gameSession.current) return;
      setErrorNotice(null);

      if (hb.sessionClosed) {
        gameSession.current += 1;
        clearStageTimers();
        const currentGame = activeGameRef.current;
        if (currentGame) {
          setPendingScore(snapshotPendingScore(currentGame.gameId, vars.sessionId));
        }
        applySyncOutcome(hb);
        if (hb.closeReason === "TIMER_EXPIRED") {
          setRemainingSec(0);
          setTimerLocked(true);
          localTimerExpired.current = true;
        } else {
          setActiveGame(null);
          setActiveSession(null);
          activeGameRef.current = null;
          activeSessionRef.current = null;
          if (hb.closeReason === "WINDOW_CLOSED") {
            setClosedDuringGame(true);
            setErrorNotice(t("closedDuringGame"));
          } else if (hb.closeReason === "DAY_ROLLOVER") {
            setErrorNotice(t("sessionDayRollover"));
          } else if (hb.closeReason === "IDLE_TIMEOUT") {
            setErrorNotice(t("sessionIdleTimeout"));
          } else if (hb.closeReason === "SUPERSEDED") {
            setErrorNotice(t("sessionSuperseded"));
          }
          void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
        }
        return;
      }

      if (localTimerExpired.current) return;
      setRemainingSec(hb.remainingSec);
      if (hb.isLockedByTimer) {
        setTimerLocked(true);
      }
    },
    onError: (err: Error, vars) => {
      if (vars.session !== gameSession.current) return;
      if (
        err instanceof ApiError &&
        err.status === 403 &&
        err.detail === "brain galaxy is outside operating hours"
      ) {
        gameSession.current += 1;
        clearStageTimers();
        const currentGame = activeGameRef.current;
        if (currentGame) {
          setPendingScore(snapshotPendingScore(currentGame.gameId, vars.sessionId));
        }
        setActiveGame(null);
        setActiveSession(null);
        activeGameRef.current = null;
        activeSessionRef.current = null;
        setClosedDuringGame(true);
        setErrorNotice(t("closedDuringGame"));
        void refetchHub();
      } else {
        setErrorNotice(t("heartbeatError"));
      }
    },
  });
  const sendHeartbeat = heartbeatMut.mutate;

  // Final authoritative reconciliation when the local countdown expires.
  // Fails closed on the same local date with an explicit retry button; once the
  // server's local date rolls over, GET /hub reconciles yesterday automatically.
  const finalHeartbeatMut = useMutation({
    mutationFn: (vars: { gameId: string; sessionId?: string; sessionDate?: string }) =>
      sendSessionHeartbeat({
        gameId: vars.gameId,
        elapsedSec: 0,
        sessionId: vars.sessionId,
        final: true,
      }),
    onSuccess: (res, vars) => {
      setSyncFailure((prev) =>
        prev?.kind === "final" &&
        prev.gameId === vars.gameId &&
        prev.sessionId === vars.sessionId
          ? null
          : prev
      );
      const outcome = resolveFinalSyncOutcome(
        res,
        lastHubDate.current ?? currentLocalDate,
        activeGameRef.current !== null
      );
      if (res.currentLocalDate) {
        applySyncOutcome(res);
      }
      if (outcome.closeActiveGame) {
        clearStageTimers();
        gameSession.current += 1;
        const currentGame = activeGameRef.current;
        const meta = activeSessionRef.current;
        const keepPending =
          scoreRef.current > 0 ||
          movesRef.current.length > lastSubmittedMoveCountRef.current;
        if (currentGame && keepPending) {
          setPendingScore(snapshotPendingScore(currentGame.gameId, meta?.sessionId));
        }
        setActiveGame(null);
        setActiveSession(null);
        activeGameRef.current = null;
        activeSessionRef.current = null;
        setErrorNotice(null);
      }
      void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
    },
    onError: (_err, vars) => {
      setSyncFailure({
        kind: "final",
        gameId: vars.gameId,
        sessionId: vars.sessionId,
        sessionDate: vars.sessionDate,
      });
    },
  });
  const sendFinalHeartbeat = finalHeartbeatMut.mutate;

  // Explicit exit reconciliation when returning to the Galaxy Island mid-session.
  const exitSessionMut = useMutation({
    mutationFn: (vars: { gameId: string; sessionId: string; sessionDate?: string }) =>
      exitBrainGalaxySession(vars.sessionId, false),
    onSuccess: (res, vars) => {
      setSyncFailure((prev) =>
        prev?.kind === "exit" && prev.sessionId === vars.sessionId ? null : prev
      );
      applySyncOutcome(res);
      void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
    },
    onError: (_err, vars) => {
      setSyncFailure({
        kind: "exit",
        gameId: vars.gameId,
        sessionId: vars.sessionId,
        sessionDate: vars.sessionDate,
      });
    },
  });
  const sendExitSession = exitSessionMut.mutate;

  useEffect(() => {
    if (!activeGame || !timerLocked || remainingSecOverride !== 0 || finalHeartbeatSent.current) return;
    finalHeartbeatSent.current = true;
    sendFinalHeartbeat({
      gameId: activeGame.gameId,
      sessionId: activeSessionRef.current?.sessionId,
      sessionDate: activeSessionRef.current?.sessionDate,
    });
  }, [activeGame, timerLocked, remainingSecOverride, sendFinalHeartbeat]);

  const submitScoreMut = useMutation({
    mutationFn: (submission: {
      gameId: string;
      score: number;
      sessionId?: string;
      moves: BrainGameMove[];
      pending: boolean;
      generation: number;
    }) =>
      submitSessionScore({
        gameId: submission.gameId,
        score: submission.score,
        sessionId: submission.sessionId,
        moves: submission.moves,
      }),
    onMutate: (submission) => {
      if (submission.generation !== gameSession.current) {
        return { submissionSeq: lastAppliedSubmissionSeqRef.current };
      }
      setScoreNotice(null);
      setScoreNoticeIsWarning(false);
      setScoreError(false);
      if (submission.pending) {
        return { submissionSeq: lastAppliedSubmissionSeqRef.current };
      }
      const submissionSeq = submissionSeqRef.current + 1;
      submissionSeqRef.current = submissionSeq;
      return { submissionSeq };
    },
    onSuccess: (res, submission, context) => {
      const leavingSnapshot = leavingSessionRef.current;
      const matchesLeavingSession =
        leavingSnapshot !== null &&
        leavingSnapshot.generation === gameSession.current &&
        submission.generation === leavingSnapshot.generation - 1;
      if (submission.generation !== gameSession.current && !matchesLeavingSession) {
        void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
        return;
      }
      if (matchesLeavingSession) {
        leavingSnapshot.lastSubmittedMoveCount = Math.max(
          leavingSnapshot.lastSubmittedMoveCount,
          submission.moves.length
        );
        void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
        return;
      }
      let latestResponse = true;
      if (submission.pending) {
        setPendingScore(null);
      } else {
        lastSubmittedMoveCountRef.current = Math.max(
          lastSubmittedMoveCountRef.current,
          submission.moves.length
        );
        const seq = context?.submissionSeq ?? 0;
        latestResponse = seq >= lastAppliedSubmissionSeqRef.current;
        if (latestResponse) {
          lastAppliedSubmissionSeqRef.current = seq;
        }
        const display = resolveScoreDisplayAfterSubmit({
          currentScore: scoreRef.current,
          currentMoves: movesRef.current.length,
          submittedScore: submission.score,
          submittedMoves: submission.moves.length,
          responseScore: res.score,
        });
        if (latestResponse && !display.stale) {
          setScore(res.score);
          scoreRef.current = res.score;
        }
      }
      if (submission.pending || latestResponse) {
        setScoreNoticeIsWarning(Boolean(res.alreadyFinalized));
        setScoreNotice(
          res.alreadyFinalized
            ? t("scoreAlreadyFinalized", { score: res.score })
            : res.isNewRecord
              ? t("newRecord", { best: res.bestScore })
              : t("savedScore", { best: res.bestScore })
        );
      }
      void qc.invalidateQueries({ queryKey: ["brain-galaxy-hub"] });
    },
    onError: (_err, submission) => {
      const leavingSnapshot = leavingSessionRef.current;
      const matchesLeavingSession =
        leavingSnapshot !== null &&
        leavingSnapshot.generation === gameSession.current &&
        submission.generation === leavingSnapshot.generation - 1;
      if (submission.generation !== gameSession.current && !matchesLeavingSession) return;
      setScoreError(true);
    },
  });

  function submitScore(submission: {
    gameId: string;
    score: number;
    sessionId?: string;
    moves: BrainGameMove[];
    pending: boolean;
  }) {
    const tracked = submissionGate.track(
      submitScoreMut.mutateAsync({ ...submission, generation: gameSession.current })
    );
    void tracked.catch(() => {
      // Error state is surfaced by the mutation's onError handler.
    });
  }

  useEffect(() => {
    feedbackShowingRef.current = roundFeedback.isShowing;
  }, [roundFeedback.isShowing]);

  // Live 1s HUD countdown + authoritative server heartbeat every 10s while playing.
  // Pauses only the HUD round clock during the brief right/wrong feedback window so
  // fast answers never reset the 10s authoritative server heartbeat cadence.
  useEffect(() => {
    if (!activeGame || timerLocked) return;
    const session = gameSession.current;
    const sessionId = activeSession?.sessionId;
    const tick = window.setInterval(() => {
      if (feedbackShowingRef.current) return;
      setRemainingSec((r) => {
        const cur = r ?? 1500;
        if (cur <= 1) {
          localTimerExpired.current = true;
          setTimerLocked(true);
          return 0;
        }
        return cur - 1;
      });
    }, 1000);
    const beat = window.setInterval(() => {
      sendHeartbeat({
        gameId: activeGame.gameId,
        elapsedSec: 10,
        session,
        sessionId,
      });
    }, 10000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(beat);
    };
  }, [activeGame, activeSession?.sessionId, timerLocked, sendHeartbeat]);

  async function handleBackToIsland() {
    if (!activeGame) return;
    const gameId = activeGame.gameId;
    const meta = activeSessionRef.current;
    const shouldExit = Boolean(meta?.sessionId && !localTimerExpired.current);
    const leavingGeneration = gameSession.current + 1;
    const leavingSnapshot = captureLeavingSessionSnapshot({
      generation: leavingGeneration,
      gameId,
      sessionId: meta?.sessionId,
      sessionDate: meta?.sessionDate,
      score: scoreRef.current,
      moves: movesRef.current,
      lastSubmittedMoveCount: lastSubmittedMoveCountRef.current,
      localTimerExpired: localTimerExpired.current,
      shouldExit,
    });
    leavingSessionRef.current = leavingSnapshot;

    clearStageTimers();
    gameSession.current = leavingGeneration;
    setActiveGame(null);
    setActiveSession(null);
    activeGameRef.current = null;
    activeSessionRef.current = null;

    // Preserve newer moves from the leaving snapshot and wait for any in-flight
    // score submission before exiting the server session, so Back cannot close
    // it prematurely and a re-entry cannot read the new game's refs.
    setExitDrainPending(true);
    await submissionGate.drain();
    if (leavingSessionRef.current === leavingSnapshot) {
      leavingSessionRef.current = null;
    }
    const outcome = resolveLeavingSessionAfterDrain(leavingSnapshot, gameSession.current);
    if (outcome.pendingScore) {
      setPendingScore(outcome.pendingScore);
    }
    if (outcome.exitRequest) {
      sendExitSession(outcome.exitRequest);
    }
    setExitDrainPending(false);
  }

  function handleRetrySyncFailure() {
    if (!syncFailure) return;
    if (syncFailure.kind === "exit" && syncFailure.sessionId) {
      sendExitSession({
        gameId: syncFailure.gameId,
        sessionId: syncFailure.sessionId,
        sessionDate: syncFailure.sessionDate,
      });
    } else {
      sendFinalHeartbeat({
        gameId: syncFailure.gameId,
        sessionId: syncFailure.sessionId,
        sessionDate: syncFailure.sessionDate,
      });
    }
  }

  function appendMove(move: BrainGameMove) {
    setMoves((prev) => {
      const next = [...prev, move];
      movesRef.current = next;
      return next;
    });
  }

  // Memory card tap
  function handleMemoryTap(card: MemoryCard) {
    if (
      timerLocked ||
      roundFeedback.isShowing ||
      card.matched ||
      flippedIds.includes(card.id) ||
      flippedIds.length >= 2
    ) {
      return;
    }
    const next = [...flippedIds, card.id];
    setFlippedIds(next);
    if (next.length === 2) {
      const first = deck.find((c) => c.id === next[0]);
      const second = deck.find((c) => c.id === next[1]);
      if (first && second && first.pairId === second.pairId) {
        appendMove({
          kind: "memory_pair",
          board: memoryBoard,
          firstId: first.id,
          secondId: second.id,
        });
        const updated = deck.map((c) =>
          c.pairId === first.pairId ? { ...c, matched: true } : c
        );
        setDeck(updated);
        const boardCleared = updated.every((c) => c.matched);
        const nextBoard = memoryBoard + 1;
        const seed = activeSessionRef.current?.seed ?? 0;
        const capturedGeneration = gameSession.current;
        setScore((s) => {
          const v = s + 25;
          scoreRef.current = v;
          return v;
        });
        setFlippedIds([]);
        roundFeedback.showFeedback(
          { tone: "correct", text: t("feedback.points", { points: 25 }) },
          boardCleared
            ? () => {
                if (gameSession.current !== capturedGeneration) return;
                setMemoryBoard(nextBoard);
                setDeck(
                  createMemoryDeck(seed > 0 ? seed + nextBoard : (Date.now() % 100) + nextBoard)
                );
              }
            : undefined
        );
      } else {
        const capturedGeneration = gameSession.current;
        roundFeedback.showFeedback(
          { tone: "wrong", text: t("feedback.orbitMismatch") },
          () => {
            if (gameSession.current !== capturedGeneration) return;
            setFlippedIds([]);
          }
        );
      }
    }
  }

  const activeSeed = activeSession?.seed ?? 0;

  // Active 25-min Healthy Pause Screen
  if (timerLocked && activeGame) {
    return (
      <div className="mx-auto max-w-xl">
        <GalaxyCard className="py-10 text-center space-y-4 border-amber-400/40">
          <Lock className="mx-auto h-10 w-10 text-amber-300" />
          <h1 className="text-2xl font-extrabold text-white">{t("timerExpiredTitle")}</h1>
          <p className="text-sm text-slate-300">{t("timerExpiredBody")}</p>
          {finalHeartbeatMut.isError ? (
            <div role="alert" className="space-y-2 text-sm text-rose-300">
              <p>{t("finalHeartbeatError")}</p>
              <GalaxyButton
                variant="secondary"
                className="min-h-11"
                onClick={() =>
                  sendFinalHeartbeat({
                    gameId: activeGame.gameId,
                    sessionId: activeSessionRef.current?.sessionId,
                    sessionDate: activeSessionRef.current?.sessionDate,
                  })
                }
              >
                {t("retry")}
              </GalaxyButton>
            </div>
          ) : null}
          <GalaxyButton className="min-h-11" onClick={handleBackToIsland}>
            {t("backToIsland")}
          </GalaxyButton>
        </GalaxyCard>
      </div>
    );
  }

  // Active Mini-Game Stage (All 5 Zones playable with touch & keyboard!)
  if (activeGame) {
    const flexRound = generateFlexRound(flexIdx, activeSeed);
    const speedRound = generateSpeedRound(speedIdx, activeSeed);
    const balPuzzle = generateBalancePuzzle(balanceLvl, activeSeed);
    const pathLevel = generatePathfinderLevel(pathLvl, activeSeed);
    const chosenPathSum = chosenTileIdxs.reduce((acc, idx) => acc + (pathLevel.tiles[idx] ?? 0), 0);

    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {errorNotice ? (
          <div role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200">
            {errorNotice}
          </div>
        ) : null}
        {scoreError ? <div role="alert" className="text-sm font-bold text-rose-300">{t("scoreError")}</div> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              {t(`zones.${activeGame.zone}`)}
            </p>
            <h1 className="text-2xl font-extrabold text-white">
              {activeGame.icon} {activeGame.title}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3 py-2 text-sm font-extrabold text-amber-200 planetlogi-tabular">
              <Clock className="h-4 w-4" /> {formatClock(remainingSec)}
            </span>
            <span className="rounded-xl bg-emerald-500/20 px-3 py-2 text-sm font-extrabold text-emerald-200 planetlogi-tabular">
              {t("scoreLabel")}: {score}
            </span>
          </div>
        </div>

        {/* 1. MEMORY: Orbit Pairs */}
        {activeGame.gameId === "orbit-pairs" ? (
          <GalaxyCard className="space-y-4">
            <p className="text-sm text-slate-200">{t("instructions.orbitPairs")}</p>
            <RoundFeedbackBanner
              feedback={roundFeedback.feedback}
              reducedMotion={roundFeedback.reducedMotion}
            />
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {deck.map((card) => {
                const open = card.matched || flippedIds.includes(card.id);
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={roundFeedback.isShowing}
                    onClick={() => handleMemoryTap(card)}
                    className={`min-h-20 rounded-2xl border text-lg font-extrabold transition-all cursor-pointer disabled:cursor-not-allowed ${
                      card.matched
                        ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                        : open
                          ? "border-cyan-300 bg-[#6366F1] text-white"
                          : "border-indigo-400/30 bg-[#1E2A55] text-indigo-300 hover:bg-[#2A3A73]"
                    }`}
                  >
                    {open ? formatGameDecimal(card.label, locale) : "★"}
                  </button>
                );
              })}
            </div>
          </GalaxyCard>
        ) : null}

        {/* 2. FLEXIBILITY: Rule Switcher */}
        {activeGame.gameId === "rule-switcher" ? (
          <GalaxyCard className="space-y-5 text-center py-6">
            <p className="text-sm text-slate-300">{t("instructions.ruleSwitcher")}</p>
            <span className="inline-block rounded-xl bg-indigo-500/30 px-4 py-2 text-sm font-extrabold text-cyan-200">
              {flexRound.rule === "EVEN" ? t("ruleEven") : t("ruleCyan")}
            </span>
            <div className="flex justify-center">
              <div
                className={`flex h-28 w-28 items-center justify-center rounded-full text-4xl font-extrabold text-slate-950 shadow-xl ${
                  flexRound.color === "cyan" ? "bg-[#22D3EE]" : "bg-[#FBBF24]"
                }`}
              >
                {flexRound.number}
              </div>
            </div>
            <p className="text-sm font-bold text-white">{t(`meteorColor.${flexRound.color}`)}</p>
            <RoundFeedbackBanner
              feedback={roundFeedback.feedback}
              reducedMotion={roundFeedback.reducedMotion}
            />
            <div className="flex justify-center gap-3">
              {(
                [
                  { accept: true, label: t("yesBtn"), variant: "primary" as const },
                  { accept: false, label: t("noBtn"), variant: "secondary" as const },
                ] as const
              ).map(({ accept, label, variant }) => (
                <GalaxyButton
                  key={String(accept)}
                  className="min-h-11"
                  variant={variant}
                  disabled={roundFeedback.isShowing}
                  onClick={() => {
                    if (roundFeedback.isShowing) return;
                    const capturedGeneration = gameSession.current;
                    appendMove({ kind: "flex_answer", round: flexIdx, accept });
                    const isCorrect = accept === flexRound.expectedAccept;
                    if (isCorrect) {
                      setScore((s) => {
                        const v = s + 15;
                        scoreRef.current = v;
                        return v;
                      });
                    }
                    const reason =
                      flexRound.rule === "EVEN"
                        ? flexRound.number % 2 === 0
                          ? t("feedback.ruleEvenYes", { number: flexRound.number })
                          : t("feedback.ruleEvenNo", { number: flexRound.number })
                        : flexRound.color === "cyan"
                          ? t("feedback.ruleCyanYes")
                          : t("feedback.ruleCyanNo");
                    roundFeedback.showFeedback(
                      {
                        tone: isCorrect ? "correct" : "wrong",
                        text: isCorrect ? t("feedback.points", { points: 15 }) : reason,
                        shake: !isCorrect,
                      },
                      () => {
                        if (gameSession.current !== capturedGeneration) return;
                        setFlexIdx((i) => i + 1);
                      }
                    );
                  }}
                >
                  {label}
                </GalaxyButton>
              ))}
            </div>
          </GalaxyCard>
        ) : null}

        {/* 3. SPEED: Comet Blitz */}
        {activeGame.gameId === "comet-blitz" ? (
          <GalaxyCard className="space-y-5 text-center py-6">
            <p className="text-sm text-slate-300">{t("instructions.cometBlitz")}</p>
            <RoundFeedbackBanner
              feedback={roundFeedback.feedback}
              reducedMotion={roundFeedback.reducedMotion}
            />
            <div className="grid grid-cols-2 gap-4">
              {(
                [
                  {
                    side: "left" as const,
                    expr: speedRound.leftExpr,
                    borderClass: "border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/30",
                  },
                  {
                    side: "right" as const,
                    expr: speedRound.rightExpr,
                    borderClass: "border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/30",
                  },
                ] as const
              ).map(({ side, expr, borderClass }) => (
                <button
                  key={side}
                  type="button"
                  disabled={roundFeedback.isShowing}
                  onClick={() => {
                    if (roundFeedback.isShowing) return;
                    const capturedGeneration = gameSession.current;
                    appendMove({ kind: "speed_pick", round: speedIdx, side });
                    const isCorrect = speedRound.winner === side;
                    if (isCorrect) {
                      setScore((s) => {
                        const v = s + 20;
                        scoreRef.current = v;
                        return v;
                      });
                    }
                    roundFeedback.showFeedback(
                      {
                        tone: isCorrect ? "correct" : "wrong",
                        text: isCorrect
                          ? t("feedback.points", { points: 20 })
                          : t("feedback.cometWrong", {
                              leftExpr: speedRound.leftExpr,
                              leftVal: speedRound.leftVal,
                              rightExpr: speedRound.rightExpr,
                              rightVal: speedRound.rightVal,
                              winnerVal: Math.max(speedRound.leftVal, speedRound.rightVal),
                            }),
                        shake: !isCorrect,
                      },
                      () => {
                        if (gameSession.current !== capturedGeneration) return;
                        setSpeedIdx((i) => i + 1);
                      }
                    );
                  }}
                  className={`min-h-28 rounded-2xl border-2 text-2xl font-extrabold text-white cursor-pointer disabled:cursor-not-allowed ${borderClass}`}
                >
                  ☄️ {expr}
                </button>
              ))}
            </div>
          </GalaxyCard>
        ) : null}

        {/* 4. PROBLEM SOLVING: Star Balance */}
        {activeGame.gameId === "balance-scale" ? (
          <GalaxyCard className="space-y-4">
            <p className="text-sm text-slate-300">{t("instructions.balanceScale")}</p>
            <div className="flex flex-wrap items-center justify-around gap-4 rounded-2xl bg-[#0B1026] p-5">
              <div className="text-center">
                <p className="text-xs font-bold uppercase text-cyan-300">{t("targetLabel")}</p>
                <p className="text-3xl font-extrabold text-white planetlogi-tabular">
                  {balPuzzle.targetWeight} kg
                </p>
              </div>
              <span className="text-2xl">⚖️</span>
              <div className="text-center">
                <p className="text-xs font-bold uppercase text-amber-300">{t("currentSum")}</p>
                <p className="text-3xl font-extrabold text-white planetlogi-tabular">
                  {chosenWeights.reduce((a, b) => a + b, 0)} kg
                </p>
              </div>
            </div>
            <RoundFeedbackBanner
              feedback={roundFeedback.feedback}
              reducedMotion={roundFeedback.reducedMotion}
            />
            <div className="flex flex-wrap gap-2">
              {balPuzzle.availableWeights.map((w) => (
                <button
                  key={w}
                  type="button"
                  disabled={roundFeedback.isShowing}
                  onClick={() => {
                    if (roundFeedback.isShowing) return;
                    const capturedGeneration = gameSession.current;
                    const next = [...chosenWeights, w];
                    const nextSum = next.reduce((a, b) => a + b, 0);
                    if (isScaleBalanced(balPuzzle.targetWeight, next)) {
                      setChosenWeights(next);
                      appendMove({ kind: "balance_solve", level: balanceLvl, weights: next });
                      setScore((s) => {
                        const v = s + 30;
                        scoreRef.current = v;
                        return v;
                      });
                      roundFeedback.showFeedback(
                        { tone: "correct", text: t("feedback.points", { points: 30 }) },
                        () => {
                          if (gameSession.current !== capturedGeneration) return;
                          setChosenWeights([]);
                          setBalanceLvl((l) => l + 1);
                        }
                      );
                    } else if (nextSum > balPuzzle.targetWeight) {
                      setChosenWeights(next);
                      roundFeedback.showFeedback(
                        {
                          tone: "wrong",
                          text: t("feedback.balanceOver", {
                            sum: nextSum,
                            target: balPuzzle.targetWeight,
                          }),
                          shake: true,
                        },
                        () => {
                          if (gameSession.current !== capturedGeneration) return;
                          setChosenWeights([]);
                        }
                      );
                    } else {
                      setChosenWeights(next);
                    }
                  }}
                  className="min-h-12 min-w-16 rounded-xl bg-[#6366F1] px-4 text-base font-extrabold text-white hover:bg-indigo-400 cursor-pointer disabled:cursor-not-allowed"
                >
                  +{w}
                </button>
              ))}
              <GalaxyButton
                className="min-h-11"
                variant="secondary"
                disabled={roundFeedback.isShowing}
                onClick={() => setChosenWeights([])}
              >
                {t("resetScale")}
              </GalaxyButton>
            </div>
          </GalaxyCard>
        ) : null}

        {/* 5. ADVENTURE: Star Pathfinder */}
        {activeGame.gameId === "star-pathfinder" ? (
          <GalaxyCard className="space-y-4">
            <p className="text-sm text-slate-300">{t("instructions.starPathfinder")}</p>
            <div className="flex items-center justify-between rounded-xl bg-[#0B1026] px-4 py-3 text-sm font-bold">
              <span className="text-cyan-300">
                {t("targetLabel")}: {pathLevel.targetSum}
              </span>
              <span className="text-amber-300">
                {t("currentSum")}: {chosenPathSum} ({chosenTileIdxs.length}/3)
              </span>
            </div>
            <RoundFeedbackBanner
              feedback={roundFeedback.feedback}
              reducedMotion={roundFeedback.reducedMotion}
            />
            <div className="grid grid-cols-3 gap-3">
              {pathLevel.tiles.map((val, idx) => {
                const selected = chosenTileIdxs.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={roundFeedback.isShowing}
                    onClick={() => {
                      if (roundFeedback.isShowing) return;
                      const capturedGeneration = gameSession.current;
                      const next = selected
                        ? chosenTileIdxs.filter((i) => i !== idx)
                        : chosenTileIdxs.length < 3
                          ? [...chosenTileIdxs, idx]
                          : chosenTileIdxs;
                      const sum = next.reduce((acc, i) => acc + (pathLevel.tiles[i] ?? 0), 0);
                      if (next.length === 3 && sum === pathLevel.targetSum) {
                        setChosenTileIdxs(next);
                        appendMove({ kind: "pathfinder_solve", level: pathLvl, tileIndices: next });
                        setScore((s) => {
                          const v = s + 35;
                          scoreRef.current = v;
                          return v;
                        });
                        roundFeedback.showFeedback(
                          { tone: "correct", text: t("feedback.points", { points: 35 }) },
                          () => {
                            if (gameSession.current !== capturedGeneration) return;
                            setChosenTileIdxs([]);
                            setPathLvl((l) => l + 1);
                          }
                        );
                      } else if (next.length === 3) {
                        setChosenTileIdxs(next);
                        const expr = next.map((i) => pathLevel.tiles[i] ?? 0).join(" + ");
                        roundFeedback.showFeedback(
                          {
                            tone: "wrong",
                            text: t("feedback.pathfinderWrong", {
                              expr,
                              sum,
                              target: pathLevel.targetSum,
                            }),
                            shake: true,
                          },
                          () => {
                            if (gameSession.current !== capturedGeneration) return;
                            setChosenTileIdxs([]);
                          }
                        );
                      } else {
                        setChosenTileIdxs(next);
                      }
                    }}
                    className={`min-h-16 rounded-2xl border text-xl font-extrabold cursor-pointer disabled:cursor-not-allowed ${
                      selected
                        ? "border-pink-400 bg-pink-500/35 text-white"
                        : "border-indigo-400/30 bg-[#1E2A55] text-slate-100"
                    }`}
                  >
                    🚀 {val}
                  </button>
                );
              })}
            </div>
          </GalaxyCard>
        ) : null}

        {scoreNotice ? (
          <div
            className={`rounded-xl px-4 py-2.5 text-sm font-bold ${
              scoreNoticeIsWarning
                ? "border border-amber-400/40 bg-amber-500/15 text-amber-200"
                : "bg-emerald-500/20 text-emerald-200"
            }`}
          >
            {scoreNotice}
          </div>
        ) : null}

        <div className="flex flex-wrap justify-between gap-2">
          <GalaxyButton className="min-h-11" variant="secondary" onClick={handleBackToIsland}>
            {t("backToIsland")}
          </GalaxyButton>
          <GalaxyButton
            className="min-h-11"
            onClick={() =>
              submitScore({
                gameId: activeGame.gameId,
                score,
                sessionId: activeSessionRef.current?.sessionId,
                moves: [...movesRef.current],
                pending: false,
              })
            }
            disabled={submitScoreMut.isPending}
          >
            <Trophy className="h-4 w-4 mr-1.5" /> {t("submitScore")}
          </GalaxyButton>
        </div>
      </div>
    );
  }

  // Galaxy Island Hub Map (5 Zones)
  const hub = hubQuery.data;
  const syncPending = finalHeartbeatMut.isPending || exitSessionMut.isPending;
  // The next opening is always the start of the opening hours in the student's timezone.
  const closedText =
    hub?.isOpen !== false
      ? null
      : hub.nextOpenDate && hub.windowStart
        ? t(hub.nextOpenDate === hub.localDate ? "closedToday" : "closedTomorrow", {
            time: formatClockTime(hub.windowStart, locale),
          })
        : t("closedNow");

  if (!hub) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("subtitle")}</p>
        </div>
        <GalaxyCard className="space-y-4">
          {hubQuery.isError ? (
            <>
              <p role="alert" className="text-sm font-semibold text-rose-200">
                {t("hubError")}
              </p>
              <GalaxyButton className="min-h-11" onClick={() => void hubQuery.refetch()}>
                {t("retry")}
              </GalaxyButton>
            </>
          ) : (
            <p role="status" className="text-sm font-semibold text-slate-300">
              {t("hubLoading")}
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
          <h1 className="text-3xl font-extrabold text-white">{t("title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("subtitle")}</p>
          {!closedDuringGame ? (
            <>
              <p className="mt-1 text-xs text-cyan-300">{hub?.windowNotice}</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {t("idlePolicyNote", { minutes: Math.max(1, Math.round((hub?.idleTimeoutSec ?? 120) / 60)) })}
              </p>
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <GalaxyCard className="flex items-center gap-3 px-5 py-3 border-amber-400/35">
            <Coins className="h-6 w-6 text-amber-300" />
            <div>
              <p className="text-xs font-semibold text-slate-300">{t("coinBalanceLabel")}</p>
              <p className="text-2xl font-extrabold text-white planetlogi-tabular">
                {coinBalance !== undefined ? t("coinBalanceShort", { balance: coinBalance }) : "—"}
              </p>
            </div>
          </GalaxyCard>
          <GalaxyCard className="flex items-center gap-3 px-5 py-3 border-emerald-400/35">
            <Clock className="h-6 w-6 text-emerald-300" />
            <div>
              <p className="text-xs font-semibold text-slate-300">{t("timerLabel")}</p>
              <p className="text-2xl font-extrabold text-white planetlogi-tabular">
                {formatClock(remainingSec)}
              </p>
            </div>
          </GalaxyCard>
        </div>
      </div>

      {errorNotice ? (
        <div role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200">
          {errorNotice}
        </div>
      ) : null}
      {hubQuery.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-rose-300">
          <span>{t("hubError")}</span>
          <button type="button" className="min-h-11 px-2 underline cursor-pointer" onClick={() => void hubQuery.refetch()}>
            {t("retry")}
          </button>
        </div>
      ) : null}
      {timerLocked ? <p className="text-sm font-bold text-amber-200">{t("timerExpiredTitle")}</p> : null}
      {syncPending ? <p role="status" className="text-sm text-amber-200">{t("finalHeartbeatPending")}</p> : null}
      {syncFailure ? (
        <div role="alert" className="space-y-2 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          <p>{syncFailure.kind === "exit" ? t("exitSyncError") : t("finalHeartbeatError")}</p>
          <GalaxyButton className="min-h-11" variant="secondary" onClick={handleRetrySyncFailure}>
            {t("retry")}
          </GalaxyButton>
        </div>
      ) : null}
      {scoreError ? <p role="alert" className="text-sm font-bold text-rose-300">{t("scoreError")}</p> : null}
      {scoreNotice ? (
        <p className={`text-sm font-bold ${scoreNoticeIsWarning ? "text-amber-200" : "text-emerald-300"}`}>
          {scoreNotice}
        </p>
      ) : null}
      {pendingScore ? (
        <GalaxyCard className="space-y-3">
          <p className="text-sm text-white">{t("pendingScore", { score: pendingScore.score })}</p>
          <div className="flex flex-wrap gap-2">
            <GalaxyButton
              className="min-h-11"
              disabled={submitScoreMut.isPending}
              onClick={() =>
                submitScore({
                  ...pendingScore,
                  pending: true,
                })
              }
            >
              {t("submitScore")}
            </GalaxyButton>
            <GalaxyButton
              className="min-h-11"
              variant="secondary"
              disabled={submitScoreMut.isPending}
              onClick={() => {
                if (window.confirm(t("discardScoreConfirm"))) {
                  setPendingScore(null);
                  setScoreError(false);
                }
              }}
            >
              {t("discardScore")}
            </GalaxyButton>
          </div>
        </GalaxyCard>
      ) : null}

      {closedText ? (
        <p
          role="status"
          className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3 text-sm font-bold text-amber-200"
        >
          {closedText}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(hub?.zones ?? []).map((z) => {
          const needsUnlock = !z.unlockedToday;
          const balanceUnknown = needsUnlock && coinBalance === undefined;
          const insufficientCoins =
            needsUnlock && coinBalance !== undefined && coinBalance < z.entryCostAc;
          return (
            <GalaxyCard key={z.gameId} className="flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="rounded-lg px-2.5 py-1 text-xs font-extrabold text-slate-950"
                    style={{ backgroundColor: z.accentColor }}
                  >
                    {t(`zones.${z.zone}`)}
                  </span>
                  <span className="text-xs font-bold text-amber-200">
                    {z.unlockedToday
                      ? t("unlockedToday")
                      : t("entryCost", { cost: z.entryCostAc })}
                  </span>
                </div>
                <h2 className="text-xl font-extrabold text-white">
                  {z.icon} {z.title}
                </h2>
                <p className="text-sm text-slate-300">{z.description}</p>
                <p className="text-xs font-semibold text-cyan-300">
                  {t("bestScore", { score: z.bestScore })}
                </p>
                {(z.legacyBestScore ?? 0) > 0 ? (
                  <p className="text-xs font-semibold text-amber-200/80">
                    {t("legacyBestScore", { score: z.legacyBestScore })}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <GalaxyButton
                  className="w-full min-h-11"
                  aria-describedby={closedText ? `closed-${z.gameId}` : undefined}
                  onClick={() => {
                    if (needsUnlock) {
                      setPendingUnlockZone(z);
                    } else {
                      enterMut.mutate(z.gameId);
                    }
                  }}
                  disabled={
                    enterMut.isPending ||
                    exitDrainPending ||
                    closedDuringGame ||
                    timerLocked ||
                    Boolean(pendingScore) ||
                    syncPending ||
                    syncBlocksToday ||
                    hub?.isOpen === false ||
                    balanceUnknown ||
                    insufficientCoins
                  }
                >
                  {z.unlockedToday
                    ? t("playButton")
                    : t("unlockButton", { cost: z.entryCostAc })}
                </GalaxyButton>
                {closedText ? (
                  <p id={`closed-${z.gameId}`} className="text-xs font-semibold text-amber-200">
                    {closedText}
                  </p>
                ) : balanceUnknown && balanceQuery.isError ? (
                  <div role="alert" className="flex flex-wrap items-center gap-2 text-xs font-semibold text-rose-300">
                    <span>{t("balanceLoadError")}</span>
                    <button
                      type="button"
                      className="min-h-11 px-1 underline cursor-pointer"
                      onClick={() => void balanceQuery.refetch()}
                    >
                      {t("retry")}
                    </button>
                  </div>
                ) : balanceUnknown ? (
                  <p role="status" className="text-xs font-semibold text-slate-300">{t("balanceLoading")}</p>
                ) : insufficientCoins ? (
                  <p className="text-xs font-semibold text-amber-200">{t("noCoinsHint")}</p>
                ) : null}
              </div>
            </GalaxyCard>
          );
        })}
      </div>

      <ConfirmDialog
        open={pendingUnlockZone !== null}
        title={
          pendingUnlockZone ? t("unlockConfirmTitle", { game: pendingUnlockZone.title }) : ""
        }
        description={
          pendingUnlockZone
            ? t("unlockConfirmBody", {
                game: pendingUnlockZone.title,
                cost: pendingUnlockZone.entryCostAc,
                balance: coinBalance !== undefined ? coinBalance : "—",
              })
            : ""
        }
        confirmLabel={
          pendingUnlockZone ? t("unlockButton", { cost: pendingUnlockZone.entryCostAc }) : ""
        }
        cancelLabel={t("cancel")}
        confirmVariant="primary"
        confirmDisabled={
          enterMut.isPending ||
          !pendingUnlockZone ||
          coinBalance === undefined ||
          coinBalance < pendingUnlockZone.entryCostAc
        }
        onCancel={() => setPendingUnlockZone(null)}
        onConfirm={() => {
          if (!pendingUnlockZone) return;
          const gameId = pendingUnlockZone.gameId;
          setPendingUnlockZone(null);
          enterMut.mutate(gameId);
        }}
      />
    </div>
  );
}
