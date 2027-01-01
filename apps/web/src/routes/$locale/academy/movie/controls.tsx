import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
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

/**
 * Ignores an Enter key that is still held down, until it is pressed again. The right answer takes the number keys away,
 * and without this the held key would go on to press the button that has the focus, such as pause.
 */
function ignoreHeldEnter() {
  const stop = () => {
    document.removeEventListener("keydown", onDown, true);
    document.removeEventListener("keyup", onUp, true);
  };
  const onDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    if (event.repeat) event.preventDefault();
    else stop();
  };
  const onUp = (event: KeyboardEvent) => {
    if (event.key === "Enter") stop();
  };
  document.addEventListener("keydown", onDown, true);
  document.addEventListener("keyup", onUp, true);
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
  const latest = useRef({ typed, onType, onSubmit });
  useEffect(() => {
    latest.current = { typed, onType, onSubmit };
  });
  /** Where the focus was when the learner last typed with the number keys or a tap. Empty once the focus moves. */
  const typedAt = useRef<Element | null>(null);
  const tap = (event: MouseEvent, next: string) => {
    // A click made with the keyboard has no detail. Enter must keep pressing that button.
    typedAt.current = event.detail > 0 ? document.activeElement : null;
    onType(next);
  };
  // The number keys, Backspace and Enter of a real keyboard work too, wherever the focus is inside the open movie.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // The player keeps these buttons mounted but hidden while the learner is back on the lesson page.
      if (!box.current || box.current.closest(".hidden")) return;
      if (event.target instanceof Element && event.target.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
      const now = latest.current;
      if (event.key === "Enter") {
        // After typing, Enter tries the answer, even when the focus is still on the play button or on a tapped number.
        // Once the learner moves to another button, Enter presses that button as usual.
        const focus = document.activeElement;
        if (focus !== typedAt.current && focus?.closest("button, a, [role=button], [role=slider]")) return;
        event.preventDefault();
        if (event.repeat) return;
        ignoreHeldEnter();
        now.onSubmit();
        return;
      }
      if (/^\d$/.test(event.key)) now.onType(now.typed + event.key);
      else if (event.key === "Backspace") now.onType(now.typed.slice(0, -1));
      else return;
      typedAt.current = document.activeElement;
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target !== typedAt.current) typedAt.current = null;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  return (
    <div ref={box} className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
      <div className="grid grid-cols-6 gap-1.5 short-wide:gap-1">
        {["1", "2", "3", "4", "5", "delete", "6", "7", "8", "9", "0", "submit"].map((key) =>
          key === "delete" ? (
            <button key={key} type="button" className={KEY} aria-label={deleteLabel} onClick={(event) => tap(event, typed.slice(0, -1))}>
              <Delete className="h-6 w-6" aria-hidden="true" />
            </button>
          ) : key === "submit" ? (
            <button key={key} type="button" className={`inline-flex min-h-12 min-w-11 items-center justify-center rounded-xl bg-[#FBBF24] text-[#111827] hover:bg-[#FDE68A] ${FOCUS}`} aria-label={submitLabel} onClick={onSubmit}>
              {icon}
            </button>
          ) : (
            <button key={key} type="button" className={KEY} onClick={(event) => tap(event, typed + key)}>
              {key}
            </button>
          )
        )}
      </div>
    </div>
  );
}
