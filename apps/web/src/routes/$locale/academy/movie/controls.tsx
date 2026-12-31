import { useEffect, useRef, type ReactNode } from "react";
import { Delete } from "lucide-react";

export const FOCUS = "cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24]";
export const KEY = `inline-flex min-h-12 min-w-11 items-center justify-center rounded-xl bg-[#4F46E5] text-xl font-extrabold text-white hover:bg-[#6366F1] ${FOCUS}`;

/** A row of number answers under the subtitles. Tried ones are crossed out. */
export function NumberAnswers({ options, unit, label, wrong, onAnswer }: {
  options: readonly number[];
  /** Small word after each number. */
  unit: string;
  /** What a screen reader says for a number. */
  label: (value: number) => string;
  wrong: number[];
  onAnswer: (value: number) => void;
}) {
  return (
    <div className="mx-auto flex max-w-xl justify-center gap-2 px-3 pb-3 short:pb-2 short-wide:flex-col">
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            aria-label={label(value)}
            onClick={() => onAnswer(value)}
            className={`inline-flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-2xl px-2 text-2xl font-extrabold short:min-h-12 ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300" : "bg-[#FDE68A] text-[#111827] hover:bg-white"}`}
          >
            <span className={off ? "line-through decoration-4" : ""}>{value}</span>
            <span className="text-sm">{unit}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Number keys for a typed answer. `icon` is on the button that tries it. */
export function Keypad({ typed, onType, onSubmit, submitLabel, deleteLabel, icon }: {
  typed: string;
  onType: (next: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  deleteLabel: string;
  icon: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ typed, onType });
  useEffect(() => {
    latest.current = { typed, onType };
  });
  // The number keys of a real keyboard work too, wherever the focus is inside the open movie.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // The player keeps these buttons mounted but hidden while the learner is back on the lesson page.
      if (!box.current || box.current.closest(".hidden")) return;
      if (event.target instanceof Element && event.target.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
      const now = latest.current;
      if (/^\d$/.test(event.key)) now.onType(now.typed + event.key);
      else if (event.key === "Backspace") now.onType(now.typed.slice(0, -1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div ref={box} className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
      <div className="grid grid-cols-6 gap-1.5 short-wide:gap-1">
        {["1", "2", "3", "4", "5", "delete", "6", "7", "8", "9", "0", "submit"].map((key) =>
          key === "delete" ? (
            <button key={key} type="button" className={KEY} aria-label={deleteLabel} onClick={() => onType(typed.slice(0, -1))}>
              <Delete className="h-6 w-6" aria-hidden="true" />
            </button>
          ) : key === "submit" ? (
            <button key={key} type="button" className={`inline-flex min-h-12 min-w-11 items-center justify-center rounded-xl bg-[#FBBF24] text-[#111827] hover:bg-[#FDE68A] ${FOCUS}`} aria-label={submitLabel} onClick={onSubmit}>
              {icon}
            </button>
          ) : (
            <button key={key} type="button" className={KEY} onClick={() => onType(typed + key)}>
              {key}
            </button>
          )
        )}
      </div>
    </div>
  );
}
