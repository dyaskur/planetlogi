export const FOCUS = "cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]";

/** Big number buttons. Tried ones are crossed out. */
export function NumberButtons({ options, wrong, onAnswer }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1 ${options.length > 5 ? "grid-cols-5" : "grid-cols-3"}`}>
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
            {value}
          </button>
        );
      })}
    </div>
  );
}
