import type { BrainGalaxyHeartbeat } from "@planetlogi/api-client";
import type { BrainGameMove } from "@planetlogi/brain-games";
import { applyReconciledSyncResult, type ReconciledSyncView } from "./sessionState";

export interface FinalSyncOutcome {
  view: ReconciledSyncView;
  closeActiveGame: boolean;
}

/**
 * A final-sync success retried after midnight may unlock today's timer, but the
 * old game session is closed. Close the active mini-game locally so the student
 * cannot keep submitting moves against the closed server session.
 */
export function resolveFinalSyncOutcome(
  res: BrainGalaxyHeartbeat,
  currentLocalDate: string | undefined,
  hasActiveGame: boolean
): FinalSyncOutcome {
  const view = applyReconciledSyncResult(res, currentLocalDate);
  return {
    view,
    closeActiveGame: hasActiveGame && (Boolean(res.sessionClosed) || view.dayRolledOver),
  };
}

export interface ScoreDisplayInput {
  currentScore: number;
  currentMoves: number;
  submittedScore: number;
  submittedMoves: number;
  responseScore: number;
}

export interface ScoreDisplayOutcome {
  stale: boolean;
  score: number;
}

/**
 * An in-flight submission response must not roll the displayed score backwards
 * when the student earned newer points/moves while the request was pending.
 */
export function resolveScoreDisplayAfterSubmit(input: ScoreDisplayInput): ScoreDisplayOutcome {
  const stale =
    input.currentMoves > input.submittedMoves || input.currentScore > input.submittedScore;
  return {
    stale,
    score: stale ? input.currentScore : input.responseScore,
  };
}

/**
 * Tracks in-flight score submissions so Back/exit can wait for them before
 * closing the server session. Promises are removed once they settle.
 */
export class PendingSubmissionGate {
  private pending = new Set<Promise<unknown>>();

  track<T>(promise: Promise<T>): Promise<T> {
    const settled = promise.then(
      (value) => {
        this.pending.delete(settled);
        return value;
      },
      (err: unknown) => {
        this.pending.delete(settled);
        throw err;
      }
    );
    this.pending.add(settled);
    return settled;
  }

  async drain(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  get size(): number {
    return this.pending.size;
  }
}

export interface LeavingSessionSnapshot {
  generation: number;
  gameId: string;
  sessionId?: string;
  sessionDate?: string;
  score: number;
  moves: BrainGameMove[];
  lastSubmittedMoveCount: number;
  localTimerExpired: boolean;
  shouldExit: boolean;
}

export interface LeavingSessionOutcome {
  keepPending: boolean;
  pendingScore: {
    gameId: string;
    score: number;
    sessionId?: string;
    moves: BrainGameMove[];
  } | null;
  exitRequest: {
    gameId: string;
    sessionId: string;
    sessionDate?: string;
  } | null;
}

/**
 * Captures the leaving session's state before the page clears active refs and
 * awaits in-flight score submissions, so a re-entry cannot leak new game state.
 */
export function captureLeavingSessionSnapshot(
  snapshot: LeavingSessionSnapshot
): LeavingSessionSnapshot {
  return { ...snapshot, moves: [...snapshot.moves] };
}

export function resolveLeavingSessionAfterDrain(
  snapshot: LeavingSessionSnapshot,
  currentGeneration: number
): LeavingSessionOutcome {
  const reentered = snapshot.generation !== currentGeneration;
  const keepPending =
    !reentered &&
    ((snapshot.localTimerExpired && snapshot.score > 0) ||
      snapshot.moves.length > snapshot.lastSubmittedMoveCount);
  return {
    keepPending,
    pendingScore: keepPending
      ? {
          gameId: snapshot.gameId,
          score: snapshot.score,
          sessionId: snapshot.sessionId,
          moves: [...snapshot.moves],
        }
      : null,
    exitRequest:
      snapshot.shouldExit && snapshot.sessionId
        ? {
            gameId: snapshot.gameId,
            sessionId: snapshot.sessionId,
            sessionDate: snapshot.sessionDate,
          }
        : null,
  };
}

export interface SessionScopedTimeoutOptions {
  delayMs: number;
  capturedGeneration: number;
  getCurrentGeneration: () => number;
  onFire: () => void;
}

export interface SessionScopedTimeoutHandle {
  cancel: () => void;
}

/**
 * Schedules a player-stage transition timeout that only fires for the session
 * generation that scheduled it and can be explicitly cancelled on exit/unmount.
 */
export function scheduleSessionTimeout(
  options: SessionScopedTimeoutOptions
): SessionScopedTimeoutHandle {
  const handle = setTimeout(() => {
    if (options.capturedGeneration !== options.getCurrentGeneration()) return;
    options.onFire();
  }, options.delayMs);
  return {
    cancel: () => clearTimeout(handle),
  };
}
