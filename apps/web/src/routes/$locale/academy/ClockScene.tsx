import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MINUTE_STEP, dialPoint, formatClock, shiftTime, turnMinuteHand } from "./clockMath";
import {
  CheckButton,
  SceneButton,
  SceneReadout,
  SceneStatus,
  SceneTarget,
  type SceneResult,
} from "./SceneControls";
import type { ClockStepVisual } from "./conceptWalkthroughs";

const NUMBERS = Array.from({ length: 12 }, (_, i) => i + 1);

function elapsedPath(fromMinute: number, elapsed: number) {
  const start = dialPoint(fromMinute * 6, 74);
  const end = dialPoint((fromMinute + elapsed) * 6, 74);
  return `M 120 120 L ${start.x} ${start.y} A 74 74 0 ${elapsed > 30 ? 1 : 0} 1 ${end.x} ${end.y} Z`;
}

export function ClockScene({
  visual,
  onSolved,
}: {
  visual: ClockStepVisual;
  onSolved: () => void;
}) {
  const { t } = useTranslation("academy");
  const [time, setTime] = useState(visual.startAt);
  const [result, setResult] = useState<SceneResult>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const canTurn = visual.mode !== "reveal" && result !== "correct";
  const minute = time % 60;
  const minuteTip = dialPoint(minute * 6, 84);
  const hourTip = dialPoint(time / 2, 46);
  const elapsed = visual.elapsedFrom === undefined ? 0 : time - visual.elapsedFrom;
  const target = visual.target;

  const turn = (update: (current: number) => number) => {
    if (!canTurn) return;
    setTime(update);
    setResult(null);
  };

  const onPointerMove = (e: PointerEvent<SVGCircleElement>) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!draggingRef.current || !box) return;
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    turn((current) => turnMinuteHand(current, dx, dy));
  };

  const onKeyDown = (e: KeyboardEvent<SVGCircleElement>) => {
    const forward = e.key === "ArrowRight" || e.key === "ArrowUp";
    const back = e.key === "ArrowLeft" || e.key === "ArrowDown";
    if (!forward && !back) return;
    // Left/Right would otherwise change the walkthrough step.
    e.preventDefault();
    e.stopPropagation();
    turn((current) => shiftTime(current, forward ? MINUTE_STEP : -MINUTE_STEP));
  };

  const check = () => {
    const correct = time === target;
    setResult(correct ? "correct" : "wrong");
    if (correct) onSolved();
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs font-bold text-slate-700">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-4 rounded-full bg-amber-600" aria-hidden="true" />
          {t("walkthrough.clock.hourHand")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-7 rounded-full bg-indigo-600" aria-hidden="true" />
          {t("walkthrough.clock.minuteHand")}
        </span>
      </div>

      {target !== undefined ? (
        <SceneTarget>{t("walkthrough.clock.target", { time: formatClock(target) })}</SceneTarget>
      ) : null}

      <svg
        ref={svgRef}
        viewBox="0 0 240 240"
        className="w-full max-w-[280px] select-none"
        // Browsers ignore touch-action on shapes inside an SVG, so it has to be here.
        style={{ touchAction: canTurn ? "none" : undefined }}
        role="group"
        aria-label={t("walkthrough.clock.dialLabel", { time: formatClock(time) })}
      >
        <circle cx="120" cy="120" r="102" fill="#F8FAFC" stroke="#4338CA" strokeWidth="4" />
        {visual.elapsedFrom !== undefined && elapsed > 0 && elapsed < 60 ? (
          <path data-testid="elapsed" d={elapsedPath(visual.elapsedFrom % 60, elapsed)} fill="#A7F3D0" />
        ) : null}
        {NUMBERS.map((n) => {
          const number = dialPoint(n * 30, 62);
          const label = dialPoint(n * 30, 111);
          const inner = dialPoint(n * 30, 92);
          const outer = dialPoint(n * 30, 99);
          const passed =
            visual.mode === "reveal" && visual.elapsedFrom !== undefined
              ? n * 5 - (visual.elapsedFrom % 60)
              : 0;
          const showPassed = passed > 0 && passed <= elapsed;
          return (
            <g key={n}>
              <line x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="#64748B" strokeWidth="2" />
              <text
                x={number.x}
                y={number.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="16"
                fontWeight="800"
                fill="#1E293B"
              >
                {n}
              </text>
              {showPassed ? (
                <g>
                  <circle cx={label.x} cy={label.y} r="9" fill="#047857" />
                  <text
                    x={label.x}
                    y={label.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="10"
                    fontWeight="800"
                    fill="#FFFFFF"
                  >
                    {passed}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}
        <line x1="120" y1="120" x2={hourTip.x} y2={hourTip.y} stroke="#D97706" strokeWidth="8" strokeLinecap="round" />
        <line x1="120" y1="120" x2={minuteTip.x} y2={minuteTip.y} stroke="#4F46E5" strokeWidth="5" strokeLinecap="round" />
        <circle cx="120" cy="120" r="6" fill="#1E293B" />
        {canTurn ? (
          <>
            <circle cx={minuteTip.x} cy={minuteTip.y} r="11" fill="#4F46E5" stroke="#FFFFFF" strokeWidth="3" />
            {/* Larger invisible grab area. */}
            <circle
              cx={minuteTip.x}
              cy={minuteTip.y}
              r="24"
              fill="transparent"
              tabIndex={0}
              role="slider"
              aria-label={t("walkthrough.clock.minuteHandControl")}
              aria-valuemin={0}
              aria-valuemax={55}
              aria-valuenow={minute}
              aria-valuetext={formatClock(time)}
              className="cursor-grab outline-none focus-visible:stroke-cyan-600 focus-visible:stroke-[3] active:cursor-grabbing"
              onKeyDown={onKeyDown}
              onPointerDown={(e) => {
                draggingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={onPointerMove}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
            />
          </>
        ) : null}
      </svg>

      {visual.mode === "explore" ? <SceneReadout>{formatClock(time)}</SceneReadout> : null}

      {canTurn ? (
        <div className="flex flex-wrap justify-center gap-2">
          <SceneButton onClick={() => turn((current) => shiftTime(current, -MINUTE_STEP))}>
            <Minus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.clock.back5")}
          </SceneButton>
          <SceneButton onClick={() => turn((current) => shiftTime(current, MINUTE_STEP))}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("walkthrough.clock.forward5")}
          </SceneButton>
          {visual.mode === "challenge" ? <CheckButton onClick={check} /> : null}
        </div>
      ) : null}

      {target !== undefined ? (
        <SceneStatus result={result}>
          {result === "correct"
            ? t("walkthrough.clock.correct", { time: formatClock(time) })
            : result === "wrong"
              ? t("walkthrough.clock.tryAgain", { time: formatClock(time), target: formatClock(target) })
              : null}
        </SceneStatus>
      ) : null}
    </div>
  );
}
