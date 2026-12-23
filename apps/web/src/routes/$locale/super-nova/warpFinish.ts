import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";

export type WarpAnswersMap = Record<number, Record<string, string>>;

export interface FrozenWarpSubmission {
  sessionId: string;
  locale: Locale;
  answers: WarpAnswersMap;
  answeredCount: number;
}

export const WARP_FINISH_TIMEOUT_MS = 15_000;

export class WarpFinishTimeoutError extends Error {
  constructor(message = "Super Warp finish request timed out") {
    super(message);
    this.name = "WarpFinishTimeoutError";
  }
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
    if ((entry.answer ?? "").trim().length > 0) {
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
  currentInput?: string;
  explicitAnswers?: WarpAnswersMap;
}): FrozenWarpSubmission {
  let source = params.explicitAnswers;
  if (!source) {
    const trimmed = (params.currentInput ?? "").trim();
    if (params.currentQuestionIndex !== undefined && trimmed.length > 0) {
      source = {
        ...params.answers,
        [params.currentQuestionIndex]: { answer: trimmed },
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
