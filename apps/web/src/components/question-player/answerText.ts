import type { RenderedQuestion } from "@planetlogi/api-client";
import { answerParts } from "./AnswerFields";

type AnswerShape = Pick<RenderedQuestion, "inputType" | "parts" | "options">;

const FRACTION_KEYS = ["whole", "numerator", "denominator"];
const WHOLE_NUMBER = /^-?\d+$/;

export function formatAnswerForLocale(value: string, locale: "en" | "id"): string {
  if (locale !== "id") return value;
  return value.replace(/\b(\d+)([.,])(\d+)\b/g, (match, whole: string, sep: string, frac: string) => {
    // "2.744" is two thousand; "0.125" and "1234.567" can only be decimals.
    if (sep === "." && frac.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) return match;
    const trimmed = frac.replace(/0+$/, "");
    return trimmed ? `${whole},${trimmed}` : whole;
  });
}

/**
 * An answer as a child reads it: "Tens: 3, Ones: 8", "5/8" or "B. 48". The
 * parts follow the boxes of the question, because the keys of the answer reach
 * the browser in alphabetical order. The keys themselves are never shown.
 * Returns "" when nothing was answered.
 */
export function answerText(
  question: AnswerShape | undefined,
  answers: Record<string, string> | undefined,
  {
    formatValue = (value) => value,
    unlabeledPart = "",
    separator = ", ",
  }: {
    formatValue?: (value: string) => string;
    /** Name for a part without a label, when the question has several parts. */
    unlabeledPart?: string;
    separator?: string;
  } = {}
): string {
  const filled = Object.entries(answers ?? {})
    .map(([key, value]) => [key, value.trim()] as const)
    .filter(([, value]) => value !== "");
  if (filled.length === 0) return "";
  const values = new Map(filled);

  const choice = values.get("choice");
  if (choice !== undefined && question?.options?.length) {
    const option = question.options.find((opt) => opt.key.toUpperCase() === choice.toUpperCase());
    return option ? `${option.key}. ${option.label}` : choice;
  }

  const parts = question ? answerParts(question) : [];
  if (!parts.some((part) => values.has(part.key))) {
    return filled.map(([, value]) => formatValue(value)).join(separator);
  }

  const numerator = values.get("numerator");
  const denominator = values.get("denominator");
  if (
    numerator !== undefined &&
    denominator !== undefined &&
    parts.every((part) => FRACTION_KEYS.includes(part.key) && WHOLE_NUMBER.test(values.get(part.key) ?? ""))
  ) {
    const whole = values.get("whole");
    return `${whole !== undefined ? `${whole} ` : ""}${numerator}/${denominator}`;
  }

  return parts
    .map((part) => {
      const value = values.get(part.key);
      const text =
        value === undefined
          ? "–"
          : [part.prefix?.trim(), formatValue(value), part.suffix?.trim()].filter(Boolean).join(" ");
      const label = parts.length > 1 ? part.label?.trim() || unlabeledPart : "";
      return label ? `${label}: ${text}` : text;
    })
    .join(separator);
}
