import type { ReactNode } from "react";
import { BigText } from "./props";

const INK = "#0B1026";
const GOLD = "#FBBF24";
const CYAN = "#22D3EE";

/** Vertical centre of the stepping stones. */
export const STONE_Y = 352;
/** Horizontal centre for offset -1 (left), 0 (middle), +1 (right). */
export const stoneX = (offset: number) => 200 + offset * 102;

/** Moon-base path beneath the three main stepping stones, with smaller stones continuing on both sides. */
export function StonePath({ ridge = false }: { ridge?: boolean }) {
  return (
    <g>
      <path
        d="M-2600 342 H-200 Q80 326 200 338 T600 336 H3000 V900 H-2600 Z"
        fill={ridge ? "#241B63" : "#1D1652"}
        opacity="0.72"
      />
      <path
        d="M-600 354 H-20 Q100 346 200 354 T420 350 H1000"
        fill="none"
        stroke="#8B7BE8"
        strokeOpacity="0.45"
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray="16 14"
      />
      {/* Hints of stones continuing past the left and right edges. */}
      {[-2, 2].map((offset) => (
        <g key={offset} transform={`translate(${200 + offset * 102} ${STONE_Y})`} opacity="0.45">
          <ellipse cx="0" cy="24" rx="28" ry="8" fill={INK} opacity="0.5" />
          <rect x="-28" y="-18" width="56" height="40" rx="14" fill="#3B3185" stroke="#8B7BE8" strokeWidth="2.5" />
          <circle cx="0" cy="2" r="4" fill="#C4B5FD" />
        </g>
      ))}
    </g>
  );
}

/**
 * One stepping stone on the number track.
 * `revealed` shows the numeral; otherwise mist covers it with a question mark.
 */
export function SteppingStone({
  value,
  revealed,
  active = false,
  highlight = false,
  mistFade = 1,
  wall = 0,
}: {
  value: number;
  revealed: boolean;
  active?: boolean;
  highlight?: boolean;
  /** 1 = full mist, 0 = mist cleared. */
  mistFade?: number;
  wall?: number;
}) {
  const fill = active ? "#4C3BB3" : highlight ? "#312E81" : "#2D2570";
  const stroke = active ? GOLD : highlight ? CYAN : "#A5B4FC";
  return (
    <g>
      {/* Stone shadow */}
      <ellipse cx="0" cy="28" rx="44" ry="10" fill={INK} opacity="0.55" />
      {/* 3D stone base */}
      <rect x="-42" y="-16" width="84" height="44" rx="18" fill="#1E1854" stroke="#6D5BD0" strokeWidth="2.5" />
      {/* Stone top face */}
      <rect x="-42" y="-26" width="84" height="46" rx="18" fill={fill} stroke={stroke} strokeWidth={active || highlight ? 4 : 3} />
      <path d="M-28 -18 H28" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="4" strokeLinecap="round" />
      {revealed ? (
        <text
          data-testid="stone-value"
          y="7"
          textAnchor="middle"
          fontSize={value >= 10 ? 31 : 34}
          fontWeight="800"
          fill={active ? GOLD : "#FFFFFF"}
        >
          {value}
        </text>
      ) : null}
      {mistFade > 0.01 ? <MistCloud opacity={mistFade} wall={wall} /> : null}
    </g>
  );
}

/** Fluffy moon mist hiding a stone's number. */
export function MistCloud({ opacity, wall }: { opacity: number; wall: number }) {
  const drift = Math.sin(wall * 2.1) * 3;
  return (
    <g data-testid="mist" opacity={opacity} transform={`translate(${drift} 0)`}>
      <circle cx="-24" cy="2" r="20" fill="#CBD5E1" />
      <circle cx="0" cy="-6" r="24" fill="#E2E8F0" />
      <circle cx="24" cy="2" r="20" fill="#CBD5E1" />
      <rect x="-26" y="-4" width="52" height="26" rx="12" fill="#E2E8F0" />
      <path d="M-30 8 Q-12 2 6 8 T32 6" fill="none" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" opacity="0.65" />
      <text y="11" textAnchor="middle" fontSize="28" fontWeight="800" fill="#334155">
        ?
      </text>
    </g>
  );
}

/** Curved hop arc between two adjacent stones, showing −1 (left) or +1 (right). */
export function StepArc({
  direction,
  label,
  scale = 1,
}: {
  direction: "back" | "forward";
  label?: string;
  scale?: number;
}) {
  if (scale <= 0.01) return null;
  const isBack = direction === "back";
  const color = isBack ? "#FB923C" : "#34D399";
  const startX = stoneX(0) + (isBack ? -18 : 18);
  const endX = stoneX(isBack ? -1 : 1) + (isBack ? 18 : -18);
  const midX = (startX + endX) / 2;
  const y = STONE_Y + 34;
  const peakY = y + 24;
  const tipX = endX;
  const arrow = isBack
    ? `M${tipX + 9} ${y + 10} L${tipX} ${y + 2} L${tipX + 10} ${y - 5}`
    : `M${tipX - 9} ${y + 10} L${tipX} ${y + 2} L${tipX - 10} ${y - 5}`;

  return (
    <g opacity={scale}>
      <path
        d={`M${startX} ${y + 2} Q${midX} ${peakY} ${endX} ${y + 2}`}
        fill="none"
        stroke={INK}
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d={`M${startX} ${y + 2} Q${midX} ${peakY} ${endX} ${y + 2}`}
        fill="none"
        stroke={color}
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path d={arrow} fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d={arrow} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {label ? (
        <g transform={`translate(${midX} ${peakY + 8}) scale(${scale})`}>
          <rect x="-24" y="-14" width="48" height="26" rx="13" fill={INK} stroke={color} strokeWidth="2.5" />
          <text y="5" textAnchor="middle" fontSize="16" fontWeight="800" fill={color}>
            {label}
          </text>
        </g>
      ) : null}
    </g>
  );
}

/** A teaching board floating in the upper sky, centred at (200, 66). */
export function SkyBoard({ opacity, children }: { opacity: number; children: ReactNode }) {
  if (opacity <= 0.01) return null;
  return (
    <g transform={`translate(200 ${66 - (1 - opacity) * 16})`} opacity={opacity}>
      <rect x="-176" y="-46" width="352" height="92" rx="18" fill={INK} stroke={GOLD} strokeWidth="3.5" />
      {children}
    </g>
  );
}

/** Warm-up 1–2–3 stone model on the sky board: teaches direction without spoiling the main stone. */
export function WarmupModel({ phase }: { phase: "base" | "back" | "forward" | "both" }) {
  const showBack = phase === "back" || phase === "both";
  const showForward = phase === "forward" || phase === "both";
  return (
    <g>
      {[1, 2, 3].map((n, i) => {
        const x = (i - 1) * 98;
        const active = n === 2;
        const lit = (n === 1 && showBack) || (n === 3 && showForward);
        return (
          <g key={n} transform={`translate(${x} 8)`}>
            <rect
              x="-26"
              y="-22"
              width="52"
              height="44"
              rx="12"
              fill={active ? GOLD : lit ? (n === 1 ? "#FB923C" : "#34D399") : "#312E81"}
              stroke="#FFFFFF"
              strokeWidth={active || lit ? 3 : 2}
            />
            <text y="10" textAnchor="middle" fontSize="28" fontWeight="800" fill={active || lit ? INK : "#FFFFFF"}>
              {n}
            </text>
          </g>
        );
      })}
      {showBack ? (
        <g>
          <path d="M-24 -16 Q-49 -36 -72 -16" fill="none" stroke="#FB923C" strokeWidth="4" strokeLinecap="round" />
          <path d="M-64 -22 L-74 -15 L-64 -10" fill="none" stroke="#FB923C" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <BigText x={-49} y={-32} size={18} color="#FB923C">
            −1
          </BigText>
        </g>
      ) : null}
      {showForward ? (
        <g>
          <path d="M24 -16 Q49 -36 72 -16" fill="none" stroke="#34D399" strokeWidth="4" strokeLinecap="round" />
          <path d="M64 -22 L74 -15 L64 -10" fill="none" stroke="#34D399" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <BigText x={49} y={-32} size={18} color="#34D399">
            +1
          </BigText>
        </g>
      ) : null}
    </g>
  );
}

/** Real-life examples of 1 less & 1 more: calendar days (14, 15, 16) and house numbers (6, 7, 8). */
export function RealNeighbors() {
  return (
    <g>
      {/* Calendar strip on the left */}
      <g transform="translate(-88 2)">
        <rect x="-74" y="-32" width="148" height="64" rx="10" fill="#1E293B" stroke="#CBD5E1" strokeWidth="2.5" />
        <rect x="-74" y="-32" width="148" height="18" rx="10" fill="#EF4444" />
        <rect x="-74" y="-20" width="148" height="6" fill="#EF4444" />
        {[14, 15, 16].map((day, i) => (
          <g key={day} transform={`translate(${(i - 1) * 46} 10)`}>
            <rect
              x="-19"
              y="-17"
              width="38"
              height="34"
              rx="7"
              fill={day === 15 ? GOLD : "#334155"}
              stroke={day === 15 ? "#FFFFFF" : "#64748B"}
              strokeWidth="2"
            />
            <text y="7" textAnchor="middle" fontSize="19" fontWeight="800" fill={day === 15 ? INK : "#FFFFFF"}>
              {day}
            </text>
          </g>
        ))}
      </g>

      <path d="M0 -32 V32" stroke="#A5B4FC" strokeWidth="2" strokeDasharray="6 6" />

      {/* Row of three houses on the right */}
      <g transform="translate(88 6)">
        {[6, 7, 8].map((num, i) => {
          const x = (i - 1) * 48;
          const mid = num === 7;
          return (
            <g key={num} transform={`translate(${x} 0)`}>
              <path d="M-20 -6 L0 -26 L20 -6 Z" fill={mid ? "#F97316" : "#6366F1"} stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />
              <rect x="-17" y="-6" width="34" height="32" rx="4" fill={mid ? GOLD : "#E2E8F0"} stroke={INK} strokeWidth="2" />
              <text y="16" textAnchor="middle" fontSize="19" fontWeight="800" fill={INK}>
                {num}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
}
