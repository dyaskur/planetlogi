import { describe, expect, it } from "vitest";
import { answerText, formatAnswerForLocale } from "./answerText";

const inId = { formatValue: (value: string) => formatAnswerForLocale(value, "id") };

// The keys of an answer reach the browser in alphabetical order, whatever the
// order of the boxes is. Every template with several boxes has this shape.
const MULTI_PART: [string, { key: string; label: string; suffix?: string }[], Record<string, string>, string][] = [
  ["place value", [{ key: "tens", label: "Puluhan" }, { key: "ones", label: "Satuan" }], { ones: "8", tens: "3" }, "Puluhan: 3, Satuan: 8"],
  [
    "three places",
    [{ key: "hundreds", label: "Ratusan" }, { key: "tens", label: "Puluhan" }, { key: "ones", label: "Satuan" }],
    { hundreds: "4", ones: "2", tens: "7" },
    "Ratusan: 4, Puluhan: 7, Satuan: 2",
  ],
  ["length", [{ key: "m", label: "m" }, { key: "cm", label: "cm" }], { cm: "35", m: "2" }, "m: 2, cm: 35"],
  ["mass", [{ key: "kg", label: "kg" }, { key: "g", label: "g" }], { g: "150", kg: "2" }, "kg: 2, g: 150"],
  ["improper to mixed", [{ key: "whole", label: "Bulat" }, { key: "numerator", label: "Pembilang" }], { numerator: "5", whole: "2" }, "Bulat: 2, Pembilang: 5"],
  [
    "units",
    [{ key: "area", label: "Luas", suffix: "cm²" }, { key: "perimeter", label: "Keliling", suffix: "cm" }],
    { area: "24", perimeter: "20" },
    "Luas: 24 cm², Keliling: 20 cm",
  ],
];

const fraction = {
  inputType: "fraction" as const,
  parts: [{ key: "numerator", label: "Numerator" }, { key: "denominator", label: "Denominator" }],
};

describe("answerText", () => {
  it.each(MULTI_PART)("names the parts in the order of the boxes: %s", (_name, parts, answers, expected) => {
    expect(Object.keys(answers)).toEqual(Object.keys(answers).sort());
    expect(answerText({ inputType: "multi_numeric", parts }, answers, inId)).toBe(expected);
  });

  it("writes fractions and mixed numbers as fractions", () => {
    expect(answerText(fraction, { denominator: "8", numerator: "5" })).toBe("5/8");
    expect(
      answerText(
        { inputType: "fraction", parts: [{ key: "whole", label: "Whole" }, ...fraction.parts] },
        { denominator: "8", numerator: "5", whole: "2" }
      )
    ).toBe("2 5/8");
  });

  it("falls back to labels when a fraction box holds something else", () => {
    expect(answerText(fraction, { denominator: "8", numerator: "1/2" })).toBe("Numerator: 1/2, Denominator: 8");
    expect(answerText(fraction, { denominator: "8", numerator: " " })).toBe("Numerator: –, Denominator: 8");
  });

  it("shows the letter and the text of an option", () => {
    const question = { inputType: "mcq" as const, options: [{ key: "A", label: "12" }, { key: "B", label: "48" }] };
    expect(answerText(question, { choice: "B" })).toBe("B. 48");
    expect(answerText(question, { choice: "b" })).toBe("B. 48");
    expect(answerText(question, { choice: "Z" })).toBe("Z");
  });

  it("adds the unit to a single answer and formats it for the locale", () => {
    const question = { inputType: "single_numeric" as const, parts: [{ key: "answer", suffix: "cm" }] };
    expect(answerText(question, { answer: "3.50" }, inId)).toBe("3,5 cm");
    expect(answerText({ inputType: "single_numeric" }, { answer: "7" })).toBe("7");
  });

  it("never shows a key, also without labels or for unknown parts", () => {
    const unlabeled = { inputType: "multi_numeric" as const, parts: [{ key: "less" }, { key: "more" }] };
    expect(answerText(unlabeled, { less: "6", more: "8" })).toBe("6, 8");
    expect(answerText(unlabeled, { less: "6", more: "8" }, { unlabeledPart: "Answer" })).toBe("Answer: 6, Answer: 8");
    expect(answerText({ inputType: "single_numeric" }, { denominator: "8", numerator: "5" })).toBe("8, 5");
  });

  it("is empty when nothing was answered", () => {
    expect(answerText(fraction, undefined)).toBe("");
    expect(answerText(fraction, { numerator: " " })).toBe("");
  });
});
