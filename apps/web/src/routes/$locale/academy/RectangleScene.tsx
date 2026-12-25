import { useRef, useState, type PointerEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CheckButton,
  SceneButton,
  SceneReadout,
  SceneStatus,
  SceneTarget,
  type SceneResult,
} from "./SceneControls";
import type { RectangleStepVisual } from "./conceptWalkthroughs";

const CELL = 32;
const LEFT = 44;
const TOP = 12;
const MAX_LENGTH = 8;
const MAX_WIDTH = 6;
const VIEW_WIDTH = LEFT + MAX_LENGTH * CELL + 28;
const VIEW_HEIGHT = TOP + MAX_WIDTH * CELL + 32;

function clamp(value: number, max: number) {
  return Math.min(max, Math.max(1, value));
}

export function RectangleScene({
  visual,
  onSolved,
}: {
  visual: RectangleStepVisual;
  onSolved: () => void;
}) {
  const { t } = useTranslation("academy");
  const [size, setSize] = useState({ length: visual.length, width: visual.width });
  const [result, setResult] = useState<SceneResult>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const { length, width } = size;
  const target = visual.target;
  const canResize =
    (visual.mode === "explore" || visual.mode === "challenge") && result !== "correct";
  const showSides = visual.mode !== "challenge" || result === "correct";
  const right = LEFT + length * CELL;
  const bottom = TOP + width * CELL;

  const resize = (nextLength: number, nextWidth: number) => {
    if (!canResize) return;
    setSize({ length: clamp(nextLength, MAX_LENGTH), width: clamp(nextWidth, MAX_WIDTH) });
    setResult(null);
  };

  const onPointerMove = (e: PointerEvent<SVGCircleElement>) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!draggingRef.current || !box?.width) return;
    const scale = VIEW_WIDTH / box.width;
    resize(
      Math.round(((e.clientX - box.left) * scale - LEFT) / CELL),
      Math.round(((e.clientY - box.top) * scale - TOP) / CELL)
    );
  };

  const check = () => {
    const correct = length === target?.length && width === target?.width;
    setResult(correct ? "correct" : "wrong");
    if (correct) onSolved();
  };

  return (
    <div className="flex flex-col items-center gap-3">
      {target ? <SceneTarget>{t("walkthrough.rectangle.target", target)}</SceneTarget> : null}

      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        className="w-full max-w-md select-none"
        // Browsers ignore touch-action on shapes inside an SVG, so it has to be here.
        style={{ touchAction: canResize ? "none" : undefined }}
        role="group"
        aria-label={t("walkthrough.rectangle.picture", { length, width })}
      >
        {Array.from({ length: MAX_LENGTH * MAX_WIDTH }, (_, i) => {
          const column = i % MAX_LENGTH;
          const row = Math.floor(i / MAX_LENGTH);
          const inside = column < length && row < width;
          return (
            <rect
              key={i}
              data-testid={inside ? "tile" : undefined}
              x={LEFT + column * CELL}
              y={TOP + row * CELL}
              width={CELL}
              height={CELL}
              fill={inside ? (visual.mode === "perimeter" ? "#F8FAFC" : "#A5F3FC") : "#FFFFFF"}
              stroke={inside ? "#0E7490" : "#E2E8F0"}
            />
          );
        })}
        {visual.mode === "area"
          ? Array.from({ length: length * width }, (_, i) => (
              <text
                key={i}
                x={LEFT + (i % length) * CELL + CELL / 2}
                y={TOP + Math.floor(i / length) * CELL + CELL / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="13"
                fontWeight="800"
                fill="#164E63"
              >
                {i + 1}
              </text>
            ))
          : null}
        <rect
          x={LEFT}
          y={TOP}
          width={length * CELL}
          height={width * CELL}
          fill="none"
          stroke={visual.mode === "perimeter" ? "#D97706" : "#0E7490"}
          strokeWidth={visual.mode === "perimeter" ? 7 : 3}
        />
        {showSides ? (
          <g fontSize="14" fontWeight="800" fill="#1E293B">
            <text x={LEFT + (length * CELL) / 2} y={bottom + 20} textAnchor="middle">
              {length} cm
            </text>
            <text x={LEFT - 8} y={TOP + (width * CELL) / 2} textAnchor="end" dominantBaseline="central">
              {width} cm
            </text>
          </g>
        ) : null}
        {canResize ? (
          <>
            <circle cx={right} cy={bottom} r="11" fill="#4F46E5" stroke="#FFFFFF" strokeWidth="3" />
            {/* Larger invisible grab area. Keyboard users resize with the buttons below. */}
            <circle
              data-testid="corner"
              cx={right}
              cy={bottom}
              r="33"
              fill="transparent"
              className="cursor-nwse-resize"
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

      {visual.mode === "explore" ? (
        <div className="flex flex-wrap justify-center gap-2">
          <SceneReadout>
            {t("walkthrough.rectangle.areaReadout", { value: length * width })}
          </SceneReadout>
          <SceneReadout>
            {t("walkthrough.rectangle.perimeterReadout", { value: 2 * (length + width) })}
          </SceneReadout>
        </div>
      ) : null}

      {canResize ? (
        <>
          <div className="grid w-full max-w-md grid-cols-2 gap-2">
            <SceneButton onClick={() => resize(length + 1, width)} disabled={length >= MAX_LENGTH}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("walkthrough.rectangle.longer")}
            </SceneButton>
            <SceneButton onClick={() => resize(length, width + 1)} disabled={width >= MAX_WIDTH}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("walkthrough.rectangle.wider")}
            </SceneButton>
            <SceneButton onClick={() => resize(length - 1, width)} disabled={length <= 1}>
              <Minus className="h-4 w-4" aria-hidden="true" />
              {t("walkthrough.rectangle.shorter")}
            </SceneButton>
            <SceneButton onClick={() => resize(length, width - 1)} disabled={width <= 1}>
              <Minus className="h-4 w-4" aria-hidden="true" />
              {t("walkthrough.rectangle.narrower")}
            </SceneButton>
          </div>
          {target ? <CheckButton onClick={check} /> : null}
        </>
      ) : null}

      {target ? (
        <SceneStatus result={result}>
          {result ? t(`walkthrough.rectangle.${result === "correct" ? "correct" : "tryAgain"}`, { length, width }) : null}
        </SceneStatus>
      ) : null}
    </div>
  );
}
