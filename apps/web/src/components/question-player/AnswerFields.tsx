import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { InputPart, RenderedQuestion } from "@planetlogi/api-client";

const TONES = {
  dark: {
    label: "text-cyan-200",
    affix: "text-slate-300",
    input: "border border-indigo-400/35 bg-[#0B1026] text-white",
    option: "border border-indigo-400/35 bg-[#0B1026] text-slate-200 hover:border-indigo-300",
    selected: "border border-[#6366F1] bg-[#6366F1]/30 text-white",
    badge: "bg-indigo-500/25 text-white",
  },
  paper: {
    label: "text-slate-700",
    affix: "text-slate-700",
    input: "border-2 border-slate-300 bg-white text-slate-900 focus:border-indigo-600 focus:outline-none",
    option: "border-2 border-slate-300 bg-white text-slate-800 hover:border-indigo-400",
    selected: "border-2 border-indigo-600 bg-indigo-50 text-indigo-950",
    badge: "bg-slate-200 text-slate-900",
  },
} as const;

const SHORT_OPTION = 12;

type AnswerShape = Pick<RenderedQuestion, "inputType" | "parts" | "options">;

export function answerParts(question: AnswerShape): InputPart[] {
  return question.parts && question.parts.length > 0 ? question.parts : [{ key: "answer" }];
}

// Enter goes to the next box of the same question. From the last one it falls
// through to the form, if there is one. Enter that is still held down must not
// submit the question that follows as well.
function moveToNextField(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter") return;
  if (event.repeat) {
    event.preventDefault();
    return;
  }
  const fields = Array.from(
    event.currentTarget.closest("[data-answer-fields]")?.querySelectorAll("input") ?? []
  );
  const next = fields[fields.indexOf(event.currentTarget) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/**
 * Everything a child needs to answer one question: the options of a multiple
 * choice question, or one box per part with its label, prefix and suffix.
 * Answers are reported under the keys that the server grades.
 */
export function AnswerFields({
  question,
  idPrefix,
  values,
  onChange,
  labelFor,
  tone = "dark",
  registerField,
}: {
  question: AnswerShape;
  idPrefix: string;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  /** Accessible name of a box. */
  labelFor: (part: InputPart) => string;
  tone?: keyof typeof TONES;
  /** Called with "choice" for the first option of a multiple choice question. */
  registerField?: (key: string, el: HTMLInputElement | HTMLButtonElement | null) => void;
}) {
  const { t } = useTranslation("player");
  const style = TONES[tone];

  if (question.inputType === "mcq" && question.options) {
    const short = question.options.every((opt) => opt.label.length <= SHORT_OPTION);
    return (
      <div className={`grid w-full gap-2 ${short ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
        {question.options.map((opt, idx) => {
          const selected = values.choice === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={selected}
              ref={idx === 0 ? (el) => registerField?.("choice", el) : undefined}
              onClick={() => onChange("choice", opt.key)}
              // Enter that is still held down from the previous question is no answer.
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.repeat) e.preventDefault();
              }}
              className={`min-h-12 rounded-xl px-3 py-2 text-left text-base font-bold transition-colors cursor-pointer ${
                selected ? style.selected : style.option
              }`}
            >
              <span
                className={`mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${style.badge}`}
              >
                {opt.key}
              </span>
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  const parts = answerParts(question);
  const single = parts.length === 1;
  const textKeyboard =
    question.inputType === "short_text" || (question.inputType === "fraction" && single);
  return (
    <div data-answer-fields className="flex flex-wrap items-end gap-3">
      {/* Keyed by position: when the next question needs the same number of
          boxes, they stay in the page and a phone keeps its keyboard open. */}
      {parts.map((part, idx) => (
        <div key={idx} className="space-y-1">
          {part.label ? (
            <label
              htmlFor={`${idPrefix}-${part.key}`}
              className={`block text-xs font-bold uppercase ${style.label}`}
            >
              {part.label}
            </label>
          ) : null}
          <div className="flex items-center gap-2">
            {part.prefix ? (
              <span className={`text-base font-bold ${style.affix}`}>{part.prefix}</span>
            ) : null}
            <input
              id={`${idPrefix}-${part.key}`}
              type="text"
              autoComplete="off"
              inputMode={textKeyboard ? "text" : "decimal"}
              aria-label={labelFor(part)}
              ref={(el) => registerField?.(part.key, el)}
              value={values[part.key] ?? ""}
              onChange={(e) => onChange(part.key, e.target.value)}
              onKeyDown={moveToNextField}
              placeholder={question.inputType === "fraction" && single ? t("fractionPlaceholder") : "?"}
              className={`min-h-12 rounded-xl px-3 text-lg font-bold planetlogi-tabular ${
                single ? "w-40 sm:w-56" : "w-[5.5rem] sm:w-36"
              } ${style.input}`}
            />
            {part.suffix ? (
              <span className={`text-base font-semibold ${style.affix}`}>{part.suffix}</span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
