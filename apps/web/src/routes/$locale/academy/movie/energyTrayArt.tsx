import { BigText, SceneButton } from "./props";
import { SkyBoard, TRAY_Y } from "./starTrayArt";

export { SkyBoard, StarTray, TRAY_Y, TrayBench } from "./starTrayArt";

const BOLT_PATH = "M1.5,-8.5 L-5,1 L0,1 L-1.5,8.5 L5,-1 L0,-1 Z";

/** Distinct rounded capsule energy cell with a lightning-bolt core (shape + icon + color). */
export function EnergyCell({ x, y, scale = 1, testId }: { x: number; y: number; scale?: number; testId?: string }) {
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`} data-testid={testId}>
      <rect x="-15" y="-15" width="30" height="30" rx="9" fill="#065F46" stroke="#34D399" strokeWidth="2.4" />
      <rect x="-11" y="-11" width="22" height="22" rx="6" fill="#10B981" opacity="0.28" />
      <path d={BOLT_PATH} fill="#A7F3D0" stroke="#064E3B" strokeWidth="1" strokeLinejoin="round" />
    </g>
  );
}

/** Hover-rail above the 10-slot tray holding the rolling / remaining energy cells outside the tray. */
export function OutsideCellDock({
  x,
  y = 146,
  count,
  label,
  rollProgress = 1,
  interactive = false,
  moveLabel,
  onMoveCell,
}: {
  x: number;
  y?: number;
  count: number;
  label: string;
  rollProgress?: number;
  interactive?: boolean;
  moveLabel?: string;
  onMoveCell?: () => void;
}) {
  const w = 236;
  const h = 58;
  const left = x - w / 2;
  const slideX = (1 - rollProgress) * 140;
  const spacing = count > 6 ? 30 : 34;
  const startX = x - ((Math.max(1, count) - 1) * spacing) / 2;

  const content = (
    <g data-testid="outside-dock">
      {/* Hover rail */}
      <rect
        x={left}
        y={y}
        width={w}
        height={h}
        rx="14"
        fill="#0F172A"
        fillOpacity="0.88"
        stroke={interactive ? "#34D399" : "#6366F1"}
        strokeWidth={interactive ? "2.6" : "2"}
        strokeDasharray={interactive ? undefined : "6 4"}
      />

      {/* Non-color numeric badge in top-right corner */}
      <rect x={left + w - 94} y={y - 12} width="90" height="22" rx="11" fill="#065F46" stroke="#6EE7B7" strokeWidth="1.8" />
      <text x={left + w - 49} y={y + 3} textAnchor="middle" fontSize="11" fontWeight="800" fill="#ECFDF5">
        {label}
      </text>

      {/* Outside cells */}
      <g transform={`translate(${slideX}, 0)`} opacity={Math.min(1, rollProgress * 1.4)}>
        {Array.from({ length: count }, (_, idx) => (
          <EnergyCell key={idx} x={startX + idx * spacing} y={y + 32} scale={count > 6 ? 0.86 : 0.94} testId={`outside-cell-${idx + 1}`} />
        ))}
      </g>
    </g>
  );

  if (interactive && count > 0 && onMoveCell && moveLabel) {
    return (
      <SceneButton label={moveLabel} onPress={onMoveCell}>
        {/* Expanded transparent hit area (>= 82 SVG units tall -> >= 55 CSS px even at 640x300 landscape) */}
        <rect x={left - 4} y={y - 14} width={w + 8} height={h + 24} rx="16" fill="transparent" />
        {content}
      </SceneButton>
    );
  }
  return content;
}

/** High-contrast status pill on the bench below the 10-slot tray (non-color indicator of tray fill). */
export function TrayStatusPill({ x, full, text }: { x: number; full: boolean; text: string }) {
  const w = 136;
  const y = TRAY_Y + 6;
  return (
    <g data-testid="tray-status-pill">
      <rect
        x={x - w / 2}
        y={y}
        width={w}
        height="24"
        rx="12"
        fill={full ? "#FACC15" : "#312E81"}
        stroke={full ? "#FEF08A" : "#A78BFA"}
        strokeWidth="2"
      />
      <text x={x} y={y + 16} textAnchor="middle" fontSize="12.5" fontWeight="800" fill={full ? "#0B1026" : "#E0E7FF"}>
        {text}
      </text>
    </g>
  );
}

/**
 * Make-10 Split Diagram on a floating SkyBoard.
 * Never reveals unknown parts: pass "?" for splitIn, splitOut, or total until earned.
 */
export function MakeTenSplitCard({
  x,
  y = 18,
  a,
  b,
  splitIn,
  splitOut,
  total,
  showSplit = true,
  alpha = 1,
}: {
  x: number;
  y?: number;
  a: number;
  b: number;
  splitIn: number | "?";
  splitOut: number | "?";
  total: number | "?";
  showSplit?: boolean;
  alpha?: number;
}) {
  const w = 236;
  const h = 116;
  const left = x - w / 2;
  const aX = left + 56;
  const bX = left + 132;
  const eqY = y + 32;
  const branchY = y + 74;
  const inX = bX - 30;
  const outX = bX + 34;

  const caption =
    total !== "?" && splitOut !== "?"
      ? `10 + ${splitOut} = ${total}`
      : splitOut !== "?"
        ? `10 + ${splitOut} = ?`
        : splitIn !== "?"
          ? `${a} + ${splitIn} = 10`
          : showSplit
            ? `${a} + ? = 10`
            : `${a} + ${b} = ?`;

  return (
    <SkyBoard x={left} y={y} w={w} h={h} alpha={alpha}>
      {/* Top equation row */}
      <text x={aX} y={eqY} textAnchor="middle" fontSize="22" fontWeight="800" fill="#FACC15">
        {a}
      </text>
      <text x={(aX + bX) / 2} y={eqY} textAnchor="middle" fontSize="20" fontWeight="800" fill="#E0E7FF">
        +
      </text>
      <text x={bX} y={eqY} textAnchor="middle" fontSize="22" fontWeight="800" fill="#6EE7B7">
        {b}
      </text>
      <text x={bX + 34} y={eqY} textAnchor="middle" fontSize="20" fontWeight="800" fill="#E0E7FF">
        =
      </text>
      <text x={bX + 68} y={eqY} textAnchor="middle" fontSize="22" fontWeight="800" fill={total === "?" ? "#FDE68A" : "#34D399"}>
        {total}
      </text>

      {/* Split branches underneath b */}
      {showSplit && (
        <g data-testid="split-branches">
          <line x1={bX - 4} y1={eqY + 6} x2={inX} y2={branchY - 14} stroke="#A78BFA" strokeWidth="2.6" />
          <line x1={bX + 4} y1={eqY + 6} x2={outX} y2={branchY - 14} stroke="#A78BFA" strokeWidth="2.6" />

          {/* Make-10 loop linking a and splitIn */}
          <path
            d={`M ${aX} ${eqY + 8} Q ${(aX + inX) / 2} ${branchY + 12} ${inX - 15} ${branchY}`}
            fill="none"
            stroke="#FACC15"
            strokeWidth="2.2"
            strokeDasharray="4 3"
          />

          {/* Part that fills 10 */}
          <circle
            cx={inX}
            cy={branchY}
            r="15"
            fill={splitIn === "?" ? "#312E81" : "#34D399"}
            stroke={splitIn === "?" ? "#FDE68A" : "#A7F3D0"}
            strokeWidth="2"
          />
          <text
            x={inX}
            y={branchY + 5}
            textAnchor="middle"
            fontSize="14.5"
            fontWeight="800"
            fill={splitIn === "?" ? "#FDE68A" : "#0B1026"}
          >
            {splitIn}
          </text>

          {/* Part that stays outside */}
          <circle
            cx={outX}
            cy={branchY}
            r="15"
            fill={splitOut === "?" ? "#312E81" : "#38BDF8"}
            stroke={splitOut === "?" ? "#FDE68A" : "#BAE6FD"}
            strokeWidth="2"
          />
          <text
            x={outX}
            y={branchY + 5}
            textAnchor="middle"
            fontSize="14.5"
            fontWeight="800"
            fill={splitOut === "?" ? "#FDE68A" : "#0B1026"}
          >
            {splitOut}
          </text>
        </g>
      )}

      {/* Bottom caption */}
      <BigText x={x} y={y + 103} size={13} color="#E0E7FF">
        {caption}
      </BigText>
    </SkyBoard>
  );
}

/** Brief "1, 2, 3, 4...?" bubbles over the first 4 tray slots during the "don't count from 1" scene. */
export function SlowCountOverlay({ x, e, calm }: { x: number; e: number; calm: boolean }) {
  if (e < 0) return null;
  const left = x - 118;
  const top = TRAY_Y - 118;
  const shownCount = calm ? 4 : Math.min(4, Math.max(0, Math.floor((e - 0.5) / 0.65) + 1));
  const crossed = calm || e >= 3.2;
  if (shownCount === 0) return null;
  return (
    <g data-testid="slow-count-overlay">
      {Array.from({ length: shownCount }, (_, idx) => {
        const sx = left + 28 + idx * 45;
        const sy = top + 30;
        return (
          <g key={idx} transform={`translate(${sx}, ${sy - 26})`}>
            <circle r="11" fill="#1E293B" stroke={crossed ? "#F87171" : "#FDE68A"} strokeWidth="2" />
            <text y="4" textAnchor="middle" fontSize="12" fontWeight="800" fill={crossed ? "#FCA5A5" : "#FEF08A"}>
              {idx + 1}
            </text>
            {crossed && <line x1="-7" y1="-7" x2="7" y2="7" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />}
          </g>
        );
      })}
    </g>
  );
}
