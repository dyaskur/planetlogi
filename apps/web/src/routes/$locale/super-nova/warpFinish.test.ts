import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@planetlogi/api-client";
import {
  WarpFinishTimeoutError,
  createFrozenWarpSubmission,
  isAmbiguousWarpFinishError,
  withWarpFinishTimeout,
  type WarpAnswersMap,
} from "./warpFinish";

describe("warpFinish", () => {
  it("deep-clones answers so later mutations cannot alter the frozen snapshot", () => {
    const original: WarpAnswersMap = {
      1: { answer: "7" },
      2: { answer: "11" },
    };

    const frozen = createFrozenWarpSubmission({
      sessionId: "warp-1",
      locale: "en",
      answers: original,
    });

    original[1]!.answer = "999";
    original[3] = { answer: "42" };

    expect(frozen).toEqual({
      sessionId: "warp-1",
      locale: "en",
      answers: {
        1: { answer: "7" },
        2: { answer: "11" },
      },
      answeredCount: 2,
    });
  });

  it("merges non-empty trimmed currentInput onto currentQuestionIndex and skips blanks", () => {
    const base: WarpAnswersMap = { 1: { answer: "7" } };

    const merged = createFrozenWarpSubmission({
      sessionId: "warp-2",
      locale: "id",
      answers: base,
      currentQuestionIndex: 2,
      currentInput: { answer: "  14  " },
    });
    expect(merged.answers).toEqual({
      1: { answer: "7" },
      2: { answer: "14" },
    });
    expect(merged.answeredCount).toBe(2);
    expect(base[2]).toBeUndefined();

    const skippedBlank = createFrozenWarpSubmission({
      sessionId: "warp-2",
      locale: "id",
      answers: base,
      currentQuestionIndex: 2,
      currentInput: { answer: "   " },
    });
    expect(skippedBlank.answers).toEqual({ 1: { answer: "7" } });
    expect(skippedBlank.answeredCount).toBe(1);
  });

  it("keeps the keys of multi-part and multiple choice answers and counts each as one", () => {
    const frozen = createFrozenWarpSubmission({
      sessionId: "warp-parts",
      locale: "en",
      answers: { 1: { choice: "B" }, 2: { tens: "", ones: "" } },
      currentQuestionIndex: 3,
      currentInput: { tens: " 4 ", ones: "" },
    });
    expect(frozen.answers).toEqual({
      1: { choice: "B" },
      2: { tens: "", ones: "" },
      3: { tens: "4", ones: "" },
    });
    expect(frozen.answeredCount).toBe(2);
  });

  it("uses explicitAnswers for final-question submits and counts only non-empty entries", () => {
    const explicit: WarpAnswersMap = {
      1: { answer: "5" },
      2: { answer: "  " },
      3: { answer: "9" },
    };

    const frozen = createFrozenWarpSubmission({
      sessionId: "warp-3",
      locale: "en",
      answers: { 1: { answer: "old" } },
      currentQuestionIndex: 4,
      currentInput: { answer: "ignored" },
      explicitAnswers: explicit,
    });

    explicit[1]!.answer = "changed";

    expect(frozen).toEqual({
      sessionId: "warp-3",
      locale: "en",
      answers: {
        1: { answer: "5" },
        2: { answer: "  " },
        3: { answer: "9" },
      },
      answeredCount: 2,
    });
  });

  it("classifies timeouts, disconnects, 408, and 504 as ambiguous errors", () => {
    expect(isAmbiguousWarpFinishError(new WarpFinishTimeoutError())).toBe(true);
    expect(isAmbiguousWarpFinishError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isAmbiguousWarpFinishError(new ApiError(504, "Gateway Timeout"))).toBe(true);
    expect(isAmbiguousWarpFinishError(new ApiError(408, "Request Timeout"))).toBe(true);

    expect(isAmbiguousWarpFinishError(new ApiError(503, "Service Unavailable"))).toBe(false);
    expect(isAmbiguousWarpFinishError(new ApiError(500, "Internal Server Error"))).toBe(false);
    expect(isAmbiguousWarpFinishError(new ApiError(400, "Bad Request"))).toBe(false);
  });

  it("resolves fast promises and rejects slow promises with WarpFinishTimeoutError", async () => {
    vi.useFakeTimers();
    try {
      const fast = withWarpFinishTimeout(Promise.resolve("ok"), 500);
      await expect(fast).resolves.toBe("ok");

      const slow = withWarpFinishTimeout(new Promise<string>(() => {}), 500);
      const assertion = expect(slow).rejects.toBeInstanceOf(WarpFinishTimeoutError);
      await vi.advanceTimersByTimeAsync(500);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
