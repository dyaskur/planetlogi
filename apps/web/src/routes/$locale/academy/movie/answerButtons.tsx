import { ArrowDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MovieView } from "./MoviePlayer";

export const FOCUS = "cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]";

/**
 * Shows where to tap. It is the first thing in the box with the buttons, in challenges that are answered with them.
 * It also shows when taps on the picture only help, for example to tick off what was counted.
 * `buttons` is for buttons that build the answer step by step.
 */
export function TapHere({ buttons = false }: { buttons?: boolean }) {
  const { t } = useTranslation("academy");
  const arrow = <ArrowDown className="h-5 w-5 shrink-0 stroke-[3] motion-safe:animate-bounce" aria-hidden="true" />;
  return (
    <p className="col-span-full flex w-full items-center justify-center gap-2 text-sm font-extrabold text-[var(--pl-gold-text,#FBBF24)]">
      {arrow}
      {t(buttons ? "movie.tapButtons" : "movie.tapHere")}
      {arrow}
    </p>
  );
}

/** Catches taps on the picture while the answer is on the buttons, so Ali can say where to tap. */
export function PictureTap({ view, onTap }: { view: MovieView; onTap: () => void }) {
  return <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="transparent" data-testid="picture-tap" aria-hidden="true" onClick={onTap} />;
}

/** Big number buttons. Tried ones are crossed out. */
export function NumberButtons({ options, wrong, onAnswer, label = String }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void; label?: (value: number) => string }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1 ${options.length > 5 ? "grid-cols-5" : "grid-cols-3"}`}>
      <TapHere />
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onAnswer(value)}
            className={`min-h-12 min-w-12 rounded-2xl text-2xl font-extrabold ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4" : "bg-[#FDE68A] text-[#111827] hover:bg-white"}`}
          >
            {label(value)}
          </button>
        );
      })}
    </div>
  );
}
