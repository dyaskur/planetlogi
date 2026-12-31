import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";

export type WarpAnswer = Record<string, string>;
export type WarpAnswersMap = Record<number, WarpAnswer>;

export interface FrozenWarpSubmission {
  sessionId: string;
  locale: Locale;
  answers: WarpAnswersMap;
  answeredCount: number;
}

export const WARP_FINISH_TIMEOUT_MS = 15_000;
export const WARP_PAUSE_TIMEOUT_MS = 5_000;

export class WarpFinishTimeoutError extends Error {
  constructor(message = "Super Warp finish request timed out") {
    super(message);
    this.name = "WarpFinishTimeoutError";
  }
}

export function trimWarpAnswer(answer: WarpAnswer): WarpAnswer {
  return Object.fromEntries(Object.entries(answer).map(([key, value]) => [key, value.trim()]));
}

export function hasAnswer(answer: WarpAnswer): boolean {
  return Object.values(answer).some((value) => value.trim().length > 0);
}

/** Whether every box of the question holds something. */
export function isCompleteWarpAnswer(keys: string[], answer: WarpAnswer): boolean {
  return keys.every((key) => Boolean(answer[key]?.trim()));
}

export function cloneWarpAnswers(answers: WarpAnswersMap): WarpAnswersMap {
  const cloned: WarpAnswersMap = {};
  for (const [key, value] of Object.entries(answers)) {
    cloned[Number(key)] = { ...value };
  }
  return cloned;
}

export function countNonEmptyAnswers(answers: WarpAnswersMap): number {
  let count = 0;
  for (const entry of Object.values(answers)) {
    if (hasAnswer(entry)) {
      count += 1;
    }
  }
  return count;
}

export function createFrozenWarpSubmission(params: {
  sessionId: string;
  locale: Locale;
  answers: WarpAnswersMap;
  currentQuestionIndex?: number;
  currentInput?: WarpAnswer;
  explicitAnswers?: WarpAnswersMap;
}): FrozenWarpSubmission {
  let source = params.explicitAnswers;
  if (!source) {
    const current = params.currentInput ?? {};
    if (params.currentQuestionIndex !== undefined && hasAnswer(current)) {
      source = {
        ...params.answers,
        [params.currentQuestionIndex]: trimWarpAnswer(current),
      };
    } else {
      source = params.answers;
    }
  }
  const cloned = cloneWarpAnswers(source);
  return {
    sessionId: params.sessionId,
    locale: params.locale,
    answers: cloned,
    answeredCount: countNonEmptyAnswers(cloned),
  };
}

export function isAmbiguousWarpFinishError(err: unknown): boolean {
  if (err instanceof WarpFinishTimeoutError) {
    return true;
  }
  if (!(err instanceof ApiError)) {
    return true;
  }
  return err.status === 408 || err.status === 504;
}

/**
 * The API answered and refused. Any other failed pause or resume may still have
 * reached the server's clock.
 */
export function isRefusedWarpRequest(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408;
}

export async function withWarpFinishTimeout<T>(
  promise: Promise<T>,
  timeoutMs = WARP_FINISH_TIMEOUT_MS
): Promise<T> {
  let timerId: ReturnType<typeof globalThis.setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = globalThis.setTimeout(() => {
          reject(new WarpFinishTimeoutError());
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      globalThis.clearTimeout(timerId);
    }
  }
}
