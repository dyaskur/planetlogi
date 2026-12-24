import { describe, expect, it } from "vitest";
import {
  applyHubRefreshState,
  applyReconciledSyncResult,
  isSyncFailureBlockingToday,
  type SyncFailureState,
} from "./sessionState";
import type { BrainGalaxyHub } from "@planetlogi/api-client";

function makeHub(overrides?: Partial<BrainGalaxyHub>): BrainGalaxyHub {
  return {
    localDate: "2026-12-23",
    isOpen: true,
    windowNotice: "Open 08:00–20:00",
    accountType: "INDIVIDUAL",
    windowStart: "08:00",
    windowEnd: "20:00",
    idleTimeoutSec: 120,
    dailyCapSec: 1500,
    usedSec: 0,
    remainingSec: 1500,
    isLockedByTimer: false,
    zones: [],
    ...overrides,
  };
}

describe("Brain Galaxy sessionState helpers", () => {
  it("blocks game entry only when sync failure belongs to current local date", () => {
    const sameDayFailure: SyncFailureState = {
      kind: "final",
      gameId: "orbit-pairs",
      sessionId: "sess-1",
      sessionDate: "2026-12-23",
    };
    expect(isSyncFailureBlockingToday(null, "2026-12-23")).toBe(false);
    expect(isSyncFailureBlockingToday(sameDayFailure, "2026-12-23")).toBe(true);
    expect(isSyncFailureBlockingToday(sameDayFailure, "2026-12-24")).toBe(false);
    expect(isSyncFailureBlockingToday(sameDayFailure, undefined)).toBe(true);
    expect(isSyncFailureBlockingToday({ kind: "final", gameId: "orbit-pairs" }, "2026-12-24")).toBe(true);
  });

  it("clears stale overrides, closed flag, and prior-day sync failures when day advances", () => {
    const out = applyHubRefreshState({
      previousLocalDate: "2026-12-23",
      hub: makeHub({ localDate: "2026-12-24", isOpen: true, remainingSec: 1500 }),
      closedDuringGame: true,
      syncFailure: {
        kind: "exit",
        gameId: "rule-switcher",
        sessionId: "old-sess",
        sessionDate: "2026-12-23",
      },
    });
    expect(out.dayChanged).toBe(true);
    expect(out.clearTimerOverrides).toBe(true);
    expect(out.nextClosedDuringGame).toBe(false);
    expect(out.clearErrorNotice).toBe(true);
    expect(out.nextSyncFailure).toBeNull();
  });

  it("clears closedDuringGame when window transitions closed -> open on the same day", () => {
    const sameDayFailure: SyncFailureState = {
      kind: "final",
      gameId: "orbit-pairs",
      sessionId: "sess-1",
      sessionDate: "2026-12-23",
    };
    const out = applyHubRefreshState({
      previousLocalDate: "2026-12-23",
      hub: makeHub({ localDate: "2026-12-23", isOpen: true, remainingSec: 600 }),
      closedDuringGame: true,
      syncFailure: sameDayFailure,
    });
    expect(out.dayChanged).toBe(false);
    expect(out.clearTimerOverrides).toBe(true);
    expect(out.nextClosedDuringGame).toBe(false);
    expect(out.clearErrorNotice).toBe(true);
    expect(out.nextSyncFailure).toEqual(sameDayFailure);
  });

  it("clears a sticky timer lock when hub reports an unlocked inactive session", () => {
    const out = applyHubRefreshState({
      previousLocalDate: "2026-12-23",
      hub: makeHub({
        localDate: "2026-12-23",
        isOpen: true,
        isLockedByTimer: false,
        remainingSec: 900,
        usedSec: 600,
      }),
      closedDuringGame: false,
      syncFailure: null,
      sessionActive: false,
    });
    expect(out.dayChanged).toBe(false);
    expect(out.clearTimerOverrides).toBe(true);
    expect(out.nextClosedDuringGame).toBe(false);
    expect(out.clearErrorNotice).toBe(true);
    expect(out.nextSyncFailure).toBeNull();
  });

  it("keeps a sticky timer lock while the client or server has an active session", () => {
    const activeSession = {
      sessionId: "sess-active",
      gameId: "rule-switcher",
      sessionDate: "2026-12-23",
      seed: 7,
      startedAt: "2026-12-23T03:00:00Z",
      lastSeenAt: "2026-12-23T03:00:10Z",
      windowEndAt: "2026-12-23T13:00:00Z",
    };
    const serverActive = applyHubRefreshState({
      previousLocalDate: "2026-12-23",
      hub: makeHub({
        localDate: "2026-12-23",
        isOpen: true,
        isLockedByTimer: false,
        remainingSec: 900,
        activeSession,
      }),
      closedDuringGame: false,
      syncFailure: null,
      sessionActive: false,
    });
    expect(serverActive.clearTimerOverrides).toBe(false);
    expect(serverActive.clearErrorNotice).toBe(false);
    const clientActive = applyHubRefreshState({
      previousLocalDate: "2026-12-23",
      hub: makeHub({
        localDate: "2026-12-23",
        isOpen: true,
        isLockedByTimer: false,
        remainingSec: 900,
      }),
      closedDuringGame: false,
      syncFailure: null,
      sessionActive: true,
    });
    expect(clientActive.clearTimerOverrides).toBe(false);
    expect(clientActive.clearErrorNotice).toBe(false);
  });

  it("prefers current-day fields when reconciling a prior-day session", () => {
    const view = applyReconciledSyncResult(
      {
        usedSec: 1500,
        remainingSec: 0,
        isLockedByTimer: true,
        sessionId: "old-sess",
        sessionDate: "2026-12-23",
        sessionClosed: true,
        closeReason: "DAY_ROLLOVER",
        currentLocalDate: "2026-12-24",
        currentIsOpen: true,
        currentUsedSec: 0,
        currentRemainingSec: 1500,
        currentLockedByTimer: false,
      },
      "2026-12-23"
    );
    expect(view).toEqual({
      localDate: "2026-12-24",
      remainingSec: 1500,
      isLockedByTimer: false,
      isOpen: true,
      dayRolledOver: true,
    });
  });

  it("falls back to legacy fields when currentLocalDate is omitted", () => {
    const view = applyReconciledSyncResult(
      {
        usedSec: 1500,
        remainingSec: 0,
        isLockedByTimer: true,
        currentIsOpen: true,
        currentUsedSec: 0,
        currentRemainingSec: 1500,
        currentLockedByTimer: true,
      },
      "2026-12-23"
    );
    expect(view).toEqual({
      localDate: "2026-12-23",
      remainingSec: 0,
      isLockedByTimer: true,
      isOpen: undefined,
      dayRolledOver: false,
    });
  });
});
