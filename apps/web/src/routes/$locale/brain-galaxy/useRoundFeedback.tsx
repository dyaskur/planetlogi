import { useCallback, useEffect, useRef, useState } from "react";

export type RoundFeedbackTone = "correct" | "wrong";

export interface RoundFeedback {
  tone: RoundFeedbackTone;
  text: string;
  shake?: boolean;
}

export const ROUND_FEEDBACK_MS = 500;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useRoundFeedback(durationMs = ROUND_FEEDBACK_MS) {
  const [feedback, setFeedback] = useState<RoundFeedback | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFeedback = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setFeedback(null);
  }, []);

  const showFeedback = useCallback(
    (next: RoundFeedback, onDone?: () => void) => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setFeedback(next);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setFeedback(null);
        onDone?.();
      }, durationMs);
    },
    [durationMs]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return {
    feedback,
    isShowing: feedback !== null,
    reducedMotion: prefersReducedMotion(),
    showFeedback,
    clearFeedback,
  };
}

export function RoundFeedbackBanner({
  feedback,
  reducedMotion,
}: {
  feedback: RoundFeedback | null;
  reducedMotion: boolean;
}) {
  if (!feedback) {
    return <div className="min-h-11" aria-hidden="true" />;
  }

  const isCorrect = feedback.tone === "correct";
  const shouldShake = Boolean(feedback.shake && !reducedMotion);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-extrabold ${
        isCorrect
          ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-100"
          : "border-rose-400/60 bg-rose-500/20 text-rose-100"
      } ${shouldShake ? "planetlogi-shake" : ""}`}
    >
      <span aria-hidden="true" className="text-base leading-none">
        {isCorrect ? "✓" : "✗"}
      </span>
      <span>{feedback.text}</span>
    </div>
  );
}
