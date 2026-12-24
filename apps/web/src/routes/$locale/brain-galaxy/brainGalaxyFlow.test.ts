import { describe, expect, it, vi } from "vitest";
import type { BrainGalaxyHeartbeat } from "@planetlogi/api-client";
import {
  PendingSubmissionGate,
  resolveFinalSyncOutcome,
  resolveScoreDisplayAfterSubmit,
  scheduleSessionTimeout,
} from "./brainGalaxyFlow";

function rolloverHeartbeat(): BrainGalaxyHeartbeat {
  return {
    usedSec: 1500,
    remainingSec: 0,
    isLockedByTimer: true,
    sessionId: "sess-old",
    sessionDate: "2026-12-23",
    sessionClosed: true,
    closeReason: "DAY_ROLLOVER",
    currentLocalDate: "2026-12-24",
    currentIsOpen: true,
    currentUsedSec: 0,
    currentRemainingSec: 1500,
    currentLockedByTimer: false,
  };
}

describe("Brain Galaxy page flow helpers", () => {
  it("closes the old active game after a final sync retried across midnight", () => {
    const outcome = resolveFinalSyncOutcome(rolloverHeartbeat(), "2026-12-23", true);
    expect(outcome.view.dayRolledOver).toBe(true);
    expect(outcome.view.remainingSec).toBe(1500);
    expect(outcome.view.isLockedByTimer).toBe(false);
    expect(outcome.closeActiveGame).toBe(true);

    const activeHeartbeat: BrainGalaxyHeartbeat = {
      ...rolloverHeartbeat(),
      sessionClosed: false,
      closeReason: "",
      currentLocalDate: "2026-12-23",
      currentRemainingSec: 600,
    };
    expect(resolveFinalSyncOutcome(activeHeartbeat, "2026-12-23", true).closeActiveGame).toBe(false);
    expect(resolveFinalSyncOutcome(rolloverHeartbeat(), "2026-12-23", false).closeActiveGame).toBe(false);
  });

  it("keeps newer local score when an earlier submission response resolves late", () => {
    const stale = resolveScoreDisplayAfterSubmit({
      currentScore: 30,
      currentMoves: 2,
      submittedScore: 15,
      submittedMoves: 1,
      responseScore: 15,
    });
    expect(stale).toEqual({ stale: true, score: 30 });

    const fresh = resolveScoreDisplayAfterSubmit({
      currentScore: 15,
      currentMoves: 1,
      submittedScore: 15,
      submittedMoves: 1,
      responseScore: 15,
    });
    expect(fresh).toEqual({ stale: false, score: 15 });

    const frozenButNewerLocal = resolveScoreDisplayAfterSubmit({
      currentScore: 45,
      currentMoves: 3,
      submittedScore: 15,
      submittedMoves: 1,
      responseScore: 15,
    });
    expect(frozenButNewerLocal).toEqual({ stale: true, score: 45 });
  });

  it("awaits every in-flight score submission before draining", async () => {
    const gate = new PendingSubmissionGate();
    let resolveFirst!: (value: string) => void;
    let resolveSecond!: (value: string) => void;
    let rejectThird!: (reason: Error) => void;
    const first = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<string>((resolve) => {
      resolveSecond = resolve;
    });
    const third = new Promise<string>((_resolve, reject) => {
      rejectThird = reject;
    });

    const trackedFirst = gate.track(first);
    const trackedSecond = gate.track(second);
    const trackedThird = gate.track(third);
    expect(gate.size).toBe(3);

    let drained = false;
    const drain = gate.drain().then(() => {
      drained = true;
    });

    resolveFirst("one");
    await trackedFirst;
    await Promise.resolve();
    expect(drained).toBe(false);

    rejectThird(new Error("network"));
    await expect(trackedThird).rejects.toThrow("network");
    await Promise.resolve();
    expect(drained).toBe(false);

    resolveSecond("two");
    await trackedSecond;
    await drain;
    expect(drained).toBe(true);
    expect(gate.size).toBe(0);
  });

  it("guards board transitions by session generation and supports cancellation", () => {
    vi.useFakeTimers();
    try {
      let generation = 7;
      const fired: string[] = [];

      scheduleSessionTimeout({
        delayMs: 350,
        capturedGeneration: generation,
        getCurrentGeneration: () => generation,
        onFire: () => fired.push("superseded"),
      });
      generation = 8;
      vi.advanceTimersByTime(400);
      expect(fired).toEqual([]);

      scheduleSessionTimeout({
        delayMs: 350,
        capturedGeneration: generation,
        getCurrentGeneration: () => generation,
        onFire: () => fired.push("current"),
      });
      vi.advanceTimersByTime(350);
      expect(fired).toEqual(["current"]);

      const cancelled = scheduleSessionTimeout({
        delayMs: 350,
        capturedGeneration: generation,
        getCurrentGeneration: () => generation,
        onFire: () => fired.push("cancelled"),
      });
      cancelled.cancel();
      vi.advanceTimersByTime(400);
      expect(fired).toEqual(["current"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
