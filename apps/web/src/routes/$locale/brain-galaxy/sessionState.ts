import type { BrainGalaxyHeartbeat, BrainGalaxyHub } from "@planetlogi/api-client";

export interface SyncFailureState {
  kind: "final" | "exit";
  gameId: string;
  sessionId?: string;
  sessionDate?: string;
}

export interface HubRefreshTransitionInput {
  previousLocalDate?: string;
  hub: BrainGalaxyHub;
  closedDuringGame: boolean;
  syncFailure: SyncFailureState | null;
  sessionActive?: boolean;
}

export interface HubRefreshTransitionOutput {
  nextLocalDate: string;
  dayChanged: boolean;
  clearTimerOverrides: boolean;
  nextClosedDuringGame: boolean;
  clearErrorNotice: boolean;
  nextSyncFailure: SyncFailureState | null;
}

/**
 * A failed final/exit sync only blocks game entry while the student is still on
 * the same local date as the failing session. Once the server's local date
 * rolls forward, GET /hub has reconciled yesterday onto yesterday's tracker and
 * today's games must remain launchable.
 */
export function isSyncFailureBlockingToday(
  failure: SyncFailureState | null,
  currentLocalDate?: string
): boolean {
  if (!failure) return false;
  if (!currentLocalDate || !failure.sessionDate) return true;
  return failure.sessionDate === currentLocalDate;
}

export function applyHubRefreshState(
  input: HubRefreshTransitionInput
): HubRefreshTransitionOutput {
  const { previousLocalDate, hub, closedDuringGame, syncFailure, sessionActive } = input;
  const dayChanged = Boolean(previousLocalDate && previousLocalDate !== hub.localDate);
  const nextSyncFailure =
    syncFailure && syncFailure.sessionDate && syncFailure.sessionDate !== hub.localDate
      ? null
      : syncFailure;
  const unlockedInactive =
    !sessionActive &&
    hub.isOpen &&
    !hub.isLockedByTimer &&
    hub.remainingSec > 0 &&
    !hub.activeSession;

  if (dayChanged) {
    return {
      nextLocalDate: hub.localDate,
      dayChanged: true,
      clearTimerOverrides: true,
      nextClosedDuringGame: false,
      clearErrorNotice: true,
      nextSyncFailure,
    };
  }

  if ((closedDuringGame && hub.isOpen) || unlockedInactive) {
    return {
      nextLocalDate: hub.localDate,
      dayChanged: false,
      clearTimerOverrides: true,
      nextClosedDuringGame: false,
      clearErrorNotice: true,
      nextSyncFailure,
    };
  }

  return {
    nextLocalDate: hub.localDate,
    dayChanged: false,
    clearTimerOverrides: false,
    nextClosedDuringGame: closedDuringGame,
    clearErrorNotice: false,
    nextSyncFailure,
  };
}

export interface ReconciledSyncView {
  localDate?: string;
  remainingSec: number;
  isLockedByTimer: boolean;
  isOpen?: boolean;
  dayRolledOver: boolean;
}

/**
 * Extracts the current-day timer and open-window state from a heartbeat/exit
 * response so reconciling yesterday's session never overwrites today's timer.
 */
export function applyReconciledSyncResult(
  res: BrainGalaxyHeartbeat,
  currentLocalDate?: string
): ReconciledSyncView {
  if (res.currentLocalDate) {
    const dayRolledOver = Boolean(
      (currentLocalDate && currentLocalDate !== res.currentLocalDate) ||
      (res.sessionDate && res.sessionDate !== res.currentLocalDate)
    );
    return {
      localDate: res.currentLocalDate,
      remainingSec: res.currentRemainingSec ?? res.remainingSec,
      isLockedByTimer: res.currentLockedByTimer ?? res.isLockedByTimer,
      isOpen: res.currentIsOpen,
      dayRolledOver,
    };
  }

  return {
    localDate: currentLocalDate,
    remainingSec: res.remainingSec,
    isLockedByTimer: res.isLockedByTimer,
    isOpen: undefined,
    dayRolledOver: false,
  };
}
