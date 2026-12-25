import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ClockScene } from "./ClockScene";
import { PlaceValueScene } from "./PlaceValueScene";
import { RectangleScene } from "./RectangleScene";
import {
  pickText,
  type BarModelStepVisual,
  type ConceptWalkthrough,
  type NumberLineStepVisual,
  type RatioUnitsStepVisual,
  type WalkthroughStep,
  type WalkthroughVisual,
} from "./conceptWalkthroughs";

const FALLBACK_AUTO_PLAY_MS = 4500;
const POST_SPEECH_PAUSE_MS = 750;

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffsetSec);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + startOffsetSec + 0.018);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    ctx.currentTime + startOffsetSec + durationSec
  );
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffsetSec);
  osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02);
}

function playStepSfx(kind: "step" | "reveal") {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    if (kind === "reveal") {
      playTone(ctx, 523.25, 0, 0.18, 0.08);
      playTone(ctx, 659.25, 0.09, 0.2, 0.08);
      playTone(ctx, 783.99, 0.18, 0.28, 0.09);
      window.setTimeout(() => void ctx.close().catch(() => {}), 700);
    } else {
      playTone(ctx, 440, 0, 0.11, 0.06);
      playTone(ctx, 587.33, 0.06, 0.14, 0.05);
      window.setTimeout(() => void ctx.close().catch(() => {}), 400);
    }
  } catch {
    // Ignore autoplay/audio-device errors silently.
  }
}

function NumberLineScene({ visual }: { visual: NumberLineStepVisual }) {
  const ticks = Array.from({ length: visual.max - visual.min + 1 }, (_, i) => visual.min + i);
  const startX = 36;
  const endX = 384;
  const span = endX - startX;
  const xFor = (n: number) => startX + ((n - visual.min) / (visual.max - visual.min)) * span;
  const targetValue = visual.start + 4;

  return (
    <svg viewBox="0 0 420 128" className="w-full" role="img" aria-label={visual.equation}>
      <line x1="20" y1="84" x2="400" y2="84" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
      {ticks.map((n) => {
        const x = xFor(n);
        const isStart = n === visual.start;
        const isEnd = visual.revealEnd && n === targetValue;
        return (
          <g key={n}>
            <line x1={x} y1="76" x2={x} y2="92" stroke="#64748B" strokeWidth="2" />
            <text
              x={x}
              y="112"
              textAnchor="middle"
              fontSize="13"
              fontWeight={isStart || isEnd ? "800" : "600"}
              fill={isEnd ? "#047857" : isStart ? "#4338CA" : "#334155"}
            >
              {n}
            </text>
          </g>
        );
      })}

      {[0, 1, 2, 3].map((hopIdx) => {
        const from = visual.start + hopIdx;
        const to = from + 1;
        const x1 = xFor(from);
        const x2 = xFor(to);
        const midX = (x1 + x2) / 2;
        const visible = hopIdx < visual.hopsShown;
        return (
          <g
            key={hopIdx}
            className="transition-all duration-500 ease-out motion-reduce:transition-none"
            style={{
              opacity: visible ? 1 : 0,
              transform: visible ? "translateY(0px)" : "translateY(10px)",
            }}
          >
            <path
              d={`M ${x1} 76 Q ${midX} 26 ${x2} 76`}
              fill="none"
              stroke={hopIdx === 3 ? "#10B981" : "#6366F1"}
              strokeWidth="3"
              strokeDasharray="6 4"
            />
            <text
              x={midX}
              y="34"
              textAnchor="middle"
              fontSize="11"
              fontWeight="800"
              fill={hopIdx === 3 ? "#047857" : "#4338CA"}
            >
              +1
            </text>
          </g>
        );
      })}

      <circle cx={xFor(visual.start)} cy="84" r="8" fill="#6366F1" stroke="#FFFFFF" strokeWidth="2.5" />
      <circle
        cx={xFor(targetValue)}
        cy="84"
        r={visual.revealEnd ? 9 : 0}
        fill="#10B981"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        className="transition-all duration-500 ease-out motion-reduce:transition-none"
      />
      {!visual.revealEnd && visual.hopsShown > 0 ? (
        <text x={xFor(targetValue)} y="64" textAnchor="middle" fontSize="16" fontWeight="800" fill="#6366F1">
          ?
        </text>
      ) : null}
    </svg>
  );
}

function BarModelScene({ visual }: { visual: BarModelStepVisual }) {
  const total = visual.firstValue + visual.extraValue;
  const firstPct = Math.round((visual.firstValue / total) * 100);
  const extraPct = 100 - firstPct;

  return (
    <div className="space-y-4 py-2 px-1">
      <div className="flex items-center gap-3">
        <span className="w-14 text-sm font-extrabold text-slate-700">{visual.firstLabel}</span>
        <div className="flex-1">
          <div
            className="flex h-11 items-center justify-center rounded-xl border-2 border-indigo-500 bg-indigo-100 text-sm font-extrabold text-indigo-900 transition-all duration-500 ease-out motion-reduce:transition-none"
            style={{ width: `${firstPct}%` }}
          >
            {visual.firstValue}
          </div>
        </div>
      </div>

      <div
        className="flex items-center gap-3 transition-all duration-500 ease-out motion-reduce:transition-none"
        style={{
          opacity: visual.showSecondBar ? 1 : 0.15,
          transform: visual.showSecondBar ? "translateY(0px)" : "translateY(6px)",
        }}
      >
        <span className="w-14 text-sm font-extrabold text-slate-700">{visual.secondLabel}</span>
        <div className="flex flex-1 overflow-hidden rounded-xl">
          <div
            className="flex h-11 items-center justify-center rounded-l-xl border-2 border-cyan-500 bg-cyan-100 text-sm font-extrabold text-cyan-900 transition-all duration-500 ease-out motion-reduce:transition-none"
            style={{ width: visual.showSecondBar ? `${firstPct}%` : "0%" }}
          >
            {visual.showSecondBar ? visual.firstValue : ""}
          </div>
          <div
            className="flex h-11 items-center justify-center rounded-r-xl border-2 border-l-0 border-amber-500 bg-amber-100 text-sm font-extrabold text-amber-900 transition-all duration-500 ease-out motion-reduce:transition-none"
            style={{ width: visual.showDifference ? `${extraPct}%` : "0%" }}
          >
            {visual.showDifference ? `+${visual.extraValue}` : ""}
          </div>
        </div>
      </div>

      {visual.showSecondBar ? (
        <div className="flex items-center gap-3">
          <span className="w-14" aria-hidden="true" />
          <div
            className={`flex-1 rounded-lg border border-dashed px-3 py-1.5 text-center text-sm font-extrabold transition-all duration-500 motion-reduce:transition-none ${
              visual.revealTotal
                ? "border-emerald-500 bg-emerald-50 text-emerald-800"
                : "border-indigo-400 bg-indigo-50 text-indigo-800"
            }`}
          >
            {visual.revealTotal ? `${visual.secondLabel} = ${total}` : `${visual.secondLabel} = ?`}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RatioUnitsScene({ visual, locale }: { visual: RatioUnitsStepVisual; locale: Locale }) {
  const unitValue = visual.totalValue / (visual.leftUnits + visual.rightUnits);
  const leftLabel = locale === "id" ? "Biru" : visual.leftLabel;
  const rightLabel = locale === "id" ? "Emas" : visual.rightLabel;

  return (
    <div className="space-y-3 py-2 px-1">
      <div className="flex items-center gap-3">
        <span className="w-14 text-sm font-extrabold text-slate-700">{leftLabel}</span>
        <div className="flex flex-1 gap-1.5">
          {Array.from({ length: visual.leftUnits }).map((_, i) => (
            <div
              key={i}
              className={`flex h-11 w-14 items-center justify-center rounded-xl border-2 text-sm font-extrabold transition-all duration-500 motion-reduce:transition-none ${
                visual.highlightRight
                  ? "border-slate-300 bg-slate-100 text-slate-500"
                  : "border-indigo-500 bg-indigo-100 text-indigo-900"
              }`}
            >
              {visual.showUnitValue ? unitValue : "1u"}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-14 text-sm font-extrabold text-slate-700">{rightLabel}</span>
        <div className="flex flex-1 gap-1.5">
          {Array.from({ length: visual.rightUnits }).map((_, i) => (
            <div
              key={i}
              className={`flex h-11 w-14 items-center justify-center rounded-xl border-2 text-sm font-extrabold transition-all duration-500 motion-reduce:transition-none ${
                visual.highlightRight
                  ? "scale-105 border-emerald-500 bg-emerald-100 text-emerald-900 shadow-sm"
                  : "border-amber-500 bg-amber-100 text-amber-900"
              }`}
            >
              {visual.showUnitValue ? unitValue : "1u"}
            </div>
          ))}
        </div>
      </div>

      <div className="pt-1 text-center text-sm font-extrabold">
        {visual.highlightRight ? (
          <span className="inline-block rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-1 text-emerald-800">
            {rightLabel} = {visual.rightUnits} × {unitValue} = {visual.rightUnits * unitValue}
          </span>
        ) : visual.showTotalBrace ? (
          <span className="inline-block rounded-lg border border-dashed border-indigo-400 bg-indigo-50 px-3 py-1 text-indigo-800">
            {visual.leftUnits + visual.rightUnits} unit = {visual.totalValue}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function WalkthroughScene({
  visual,
  locale,
  onSolved,
}: {
  visual: WalkthroughVisual;
  locale: Locale;
  onSolved: () => void;
}) {
  if (visual.kind === "clock") return <ClockScene visual={visual} onSolved={onSolved} />;
  if (visual.kind === "place_value") return <PlaceValueScene visual={visual} onSolved={onSolved} />;
  if (visual.kind === "rectangle") return <RectangleScene visual={visual} onSolved={onSolved} />;
  if (visual.kind === "number_line") return <NumberLineScene visual={visual} />;
  if (visual.kind === "bar_model") return <BarModelScene visual={visual} />;
  return <RatioUnitsScene visual={visual} locale={locale} />;
}

export function ConceptWalkthroughPlayer({
  walkthrough,
  locale,
  title,
}: {
  walkthrough: ConceptWalkthrough;
  locale: Locale;
  title: string;
}) {
  const { t } = useTranslation("academy");
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [ttsNotice, setTtsNotice] = useState(false);

  const playGenRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startStepRef = useRef<(idx: number, autoAdvance: boolean) => void>(() => {});

  const total = walkthrough.steps.length;
  const step = walkthrough.steps[stepIdx] ?? walkthrough.steps[0]!;
  const isLast = stepIdx >= total - 1;
  const rawEquation = step.visual.equation;
  const equation =
    typeof rawEquation === "object" ? pickText(rawEquation, locale) : rawEquation;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopMediaOnly = useCallback(() => {
    playGenRef.current += 1;
    clearTimer();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [clearTimer]);

  const stopAll = useCallback(() => {
    stopMediaOnly();
    setIsPlaying(false);
    setIsSpeaking(false);
  }, [stopMediaOnly]);

  const speakStep = useCallback(
    (targetStep: WalkthroughStep, gen: number, onFinished: () => void) => {
      if (!soundEnabled) {
        onFinished();
        return;
      }

      const audioSrc = targetStep.audioUrl?.[locale];
      if (audioSrc && typeof Audio !== "undefined") {
        const audio = new Audio(audioSrc);
        audioRef.current = audio;
        setIsSpeaking(true);
        const done = () => {
          if (playGenRef.current !== gen) return;
          audioRef.current = null;
          setIsSpeaking(false);
          onFinished();
        };
        audio.onended = done;
        audio.onerror = () => {
          if (playGenRef.current !== gen) return;
          audioRef.current = null;
          setIsSpeaking(false);
          onFinished();
        };
        audio.play().catch(() => {
          if (playGenRef.current !== gen) return;
          audioRef.current = null;
          setIsSpeaking(false);
          onFinished();
        });
        return;
      }

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        setTtsNotice(false);
        const utterance = new SpeechSynthesisUtterance(
          `${pickText(targetStep.title, locale)}. ${pickText(targetStep.caption, locale)}`
        );
        utterance.lang = locale === "id" ? "id-ID" : "en-US";
        utterance.rate = 0.92;
        const done = () => {
          if (playGenRef.current !== gen) return;
          setIsSpeaking(false);
          onFinished();
        };
        utterance.onend = done;
        utterance.onerror = done;
        window.speechSynthesis.cancel();
        setIsSpeaking(true);
        window.speechSynthesis.speak(utterance);
        return;
      }

      setTtsNotice(true);
      onFinished();
    },
    [locale, soundEnabled]
  );

  const playStep = useCallback(
    (idx: number, autoAdvance: boolean) => {
      const clamped = Math.max(0, Math.min(total - 1, idx));
      const targetStep = walkthrough.steps[clamped] ?? walkthrough.steps[0]!;
      const reachedEnd = clamped >= total - 1;

      stopMediaOnly();
      const gen = playGenRef.current;
      setStepIdx(clamped);
      setIsPlaying(autoAdvance);

      if (soundEnabled) {
        playStepSfx(reachedEnd ? "reveal" : "step");
      }

      if (!autoAdvance) {
        setIsSpeaking(false);
        return;
      }

      speakStep(targetStep, gen, () => {
        if (playGenRef.current !== gen) return;
        // A challenge step waits for the learner instead of moving on by itself.
        const waitsForLearner =
          "mode" in targetStep.visual &&
          (targetStep.visual.mode === "challenge" || targetStep.visual.mode === "bundle");
        if (reachedEnd || waitsForLearner) {
          setIsPlaying(false);
          return;
        }
        const delay = soundEnabled ? POST_SPEECH_PAUSE_MS : FALLBACK_AUTO_PLAY_MS;
        timerRef.current = window.setTimeout(() => {
          if (playGenRef.current !== gen) return;
          startStepRef.current(clamped + 1, true);
        }, delay);
      });
    },
    [soundEnabled, speakStep, stopMediaOnly, total, walkthrough.steps]
  );

  useEffect(() => {
    startStepRef.current = playStep;
  }, [playStep]);

  useEffect(() => {
    return () => {
      stopMediaOnly();
    };
  }, [stopMediaOnly, locale, walkthrough.lessonCode]);

  const toggleSpeech = () => {
    if (isSpeaking) {
      stopMediaOnly();
      setIsSpeaking(false);
      setIsPlaying(false);
      return;
    }
    if (!soundEnabled) setSoundEnabled(true);
    const hasAudio = Boolean(step.audioUrl?.[locale]) && typeof Audio !== "undefined";
    const hasTts = typeof window !== "undefined" && "speechSynthesis" in window;
    if (!hasAudio && !hasTts) {
      setTtsNotice(true);
      return;
    }
    stopMediaOnly();
    const gen = playGenRef.current;
    setIsPlaying(false);
    speakStep(step, gen, () => {});
  };

  const toggleAutoPlay = () => {
    if (isPlaying) {
      stopAll();
      return;
    }
    playStep(isLast ? 0 : stepIdx, true);
  };

  const toggleSound = () => {
    if (soundEnabled) {
      stopMediaOnly();
      setIsSpeaking(false);
      setSoundEnabled(false);
    } else {
      setSoundEnabled(true);
    }
  };

  return (
    <div
      className="space-y-3 rounded-2xl border border-indigo-200 bg-[#FAFBFD] p-4 text-[#111827]"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && !isLast) {
          playStep(stepIdx + 1, false);
        } else if (e.key === "ArrowLeft" && stepIdx > 0) {
          playStep(stepIdx - 1, false);
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-indigo-800">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {t("walkthrough.badge")}
          </span>
          <p className="mt-1 text-sm font-extrabold text-slate-900">{title}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-slate-700 cursor-pointer hover:border-indigo-400"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            )}
            {soundEnabled ? t("walkthrough.sfxOn") : t("walkthrough.sfxOff")}
          </button>
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
            {t("walkthrough.stepProgress", { current: stepIdx + 1, total })}
          </span>
        </div>
      </div>

      <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold leading-relaxed text-slate-700">
        {pickText(walkthrough.problem, locale)}
      </p>

      {/* Calm animated visual stage */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <WalkthroughScene
          key={"mode" in step.visual ? stepIdx : step.visual.kind}
          visual={step.visual}
          locale={locale}
          onSolved={() => {
            if (soundEnabled) playStepSfx("reveal");
          }}
        />
        {equation ? (
          <div className="text-center">
            <span className="inline-block rounded-lg bg-[#131B3A] px-3 py-1 font-mono text-sm font-extrabold text-[#FBBF24]">
              {equation}
            </span>
          </div>
        ) : null}
      </div>

      {/* Step narration caption */}
      <div className="rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2.5" aria-live="polite">
        <p className="text-sm font-extrabold text-cyan-950">{pickText(step.title, locale)}</p>
        <p className="mt-0.5 text-xs font-medium leading-relaxed text-cyan-900">
          {pickText(step.caption, locale)}
        </p>
      </div>

      {/* Step selector pills */}
      <div className="flex flex-wrap items-center justify-center gap-2" role="tablist" aria-label={title}>
        {walkthrough.steps.map((item, idx) => (
          <button
            key={item.title.en}
            type="button"
            role="tab"
            aria-selected={idx === stepIdx}
            onClick={() => playStep(idx, false)}
            className={`min-h-11 min-w-11 rounded-xl border px-3 text-xs font-extrabold cursor-pointer transition-colors ${
              idx === stepIdx
                ? "border-indigo-600 bg-indigo-600 text-white"
                : idx < stepIdx
                  ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                  : "border-slate-300 bg-white text-slate-700 hover:border-indigo-400"
            }`}
          >
            {idx + 1}
          </button>
        ))}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => playStep(stepIdx - 1, false)}
            disabled={stepIdx === 0}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.prev")}
          </button>

          <button
            type="button"
            onClick={() => playStep(isLast ? 0 : stepIdx + 1, false)}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-indigo-600 px-3.5 text-xs font-extrabold text-white cursor-pointer hover:bg-indigo-700"
          >
            {isLast ? (
              <>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t("walkthrough.replay")}
              </>
            ) : (
              <>
                {t("walkthrough.next")}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={toggleAutoPlay}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-900 cursor-pointer hover:bg-indigo-100"
          >
            {isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                {t("walkthrough.pause")}
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                {t("walkthrough.play")}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleSpeech}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 cursor-pointer hover:border-indigo-400"
          >
            {isSpeaking ? (
              <>
                <VolumeX className="h-4 w-4" aria-hidden="true" />
                {t("walkthrough.stopAudio")}
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                {t("walkthrough.readAloud")}
              </>
            )}
          </button>
        </div>
      </div>

      {ttsNotice ? (
        <p className="text-[11px] font-medium text-amber-800">{t("walkthrough.ttsUnavailable")}</p>
      ) : null}
    </div>
  );
}
