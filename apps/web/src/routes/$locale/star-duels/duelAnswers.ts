import type { RenderedQuestion } from "@planetlogi/api-client";
import { answerParts } from "../../../components/question-player/AnswerFields";

/** Typed answers per question index, under the keys that the server grades. */
export type DuelAnswers = Record<number, Record<string, string>>;

const PREFIX = "pl_duel_";
// A duel stays open for seven days (activeDuelTTL in the API).
const MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000;

const storageKey = (account: string, duelId: string) => `${PREFIX}${account}_${duelId}`;

function isDuelAnswers(value: unknown): value is DuelAnswers {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every(
      (fields) =>
        typeof fields === "object" &&
        fields !== null &&
        Object.values(fields).every((field) => typeof field === "string")
    )
  );
}

function parse(raw: string | null): { savedAt: number; answers: DuelAnswers } | null {
  try {
    const { savedAt, answers } = JSON.parse(raw ?? "null") ?? {};
    return typeof savedAt === "number" && isDuelAnswers(answers) ? { savedAt, answers } : null;
  } catch {
    return null;
  }
}

/** The answers this account typed into this duel on this device, or none. */
export function loadDuelAnswers(account: string, duelId: string): DuelAnswers {
  try {
    return parse(window.localStorage.getItem(storageKey(account, duelId)))?.answers ?? {};
  } catch {
    return {};
  }
}

/** Keeps the answers on this device. Without storage they last as long as the page. */
export function saveDuelAnswers(account: string, duelId: string, answers: DuelAnswers) {
  try {
    const storage = window.localStorage;
    storage.setItem(storageKey(account, duelId), JSON.stringify({ savedAt: Date.now(), answers }));
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(PREFIX)) continue;
      const saved = parse(storage.getItem(key));
      if (!saved || Date.now() - saved.savedAt > MAX_AGE_MS) storage.removeItem(key);
    }
  } catch {
    // Storage can be blocked or full; playing goes on.
  }
}

export function clearDuelAnswers(account: string, duelId: string) {
  try {
    window.localStorage.removeItem(storageKey(account, duelId));
  } catch {
    // Nothing was stored.
  }
}

export function isAnswered(question: RenderedQuestion, values: Record<string, string> = {}): boolean {
  const keys =
    question.inputType === "mcq" && question.options
      ? ["choice"]
      : answerParts(question).map((part) => part.key);
  return keys.every((key) => Boolean(values[key]?.trim()));
}

/** Whether this device still holds unsent duel answers, for one account or for anyone. */
export function hasSavedDuelAnswers(account?: string): boolean {
  try {
    const storage = window.localStorage;
    return Object.keys(storage).some((key) => {
      if (!key.startsWith(account ? `${PREFIX}${account}_` : PREFIX)) return false;
      const saved = parse(storage.getItem(key));
      return (
        saved !== null &&
        Date.now() - saved.savedAt <= MAX_AGE_MS &&
        Object.values(saved.answers).some((fields) => Object.values(fields).some((v) => v.trim()))
      );
    });
  } catch {
    return false;
  }
}
