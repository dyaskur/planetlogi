import type { ReactNode } from "react";
import { BigText } from "./props";

const INK = "#0B1026";
const GOLD = "#FBBF24";
const CYAN = "#22D3EE";

/** Vertical centre of the stepping stones. */
export const STONE_Y = 352;
/** Horizontal centre for offset -1 (left), 0 (middle), +1 (right). */
export const stoneX = (offset: number) => 200 + offset * 102;

/** The river, with its two banks, and smaller stones that go on to both sides. */
export function River({ wall }: { wall: number }) {
  const flow = (wall * 14) % 60;
  return (
    <g>
      <path d="M-2600 306 H-200 Q80 296 200 304 T600 302 H3000 V900 H-2600 Z" fill="#D9C48F" />
      <path d="M-2600 316 H-200 Q80 306 200 314 T600 312 H3000 V900 H-2600 Z" fill="#2B8FC4" />
      <path d="M-2600 372 H-200 Q80 364 200 372 T600 368 H3000 V900 H-2600 Z" fill="#1F76A8" opacity="0.6" />
      {[328, 348, 382, 402, 424].map((y, i) => (
        <path key={y} d={`M${-720 + (i % 2) * 30 + flow} ${y} ${"q15 -7 30 0 t30 0 ".repeat(32)}`} fill="none" stroke="#BAE6FD" strokeOpacity={i < 2 ? 0.55 : 0.35} strokeWidth="3" strokeLinecap="round" strokeDasharray="34 26" />
      ))}
      {/* Hints of stones continuing past the left and right edges. */}
      {[-2, 2].map((offset) => (
        <g key={offset} transform={`translate(${stoneX(offset)} ${STONE_Y})`} opacity="0.75">
          <ellipse cx="0" cy="22" rx="36" ry="8" fill="#BAE6FD" opacity="0.5" />
          <rect x="-28" y="-18" width="56" height="40" rx="16" fill="#64748B" stroke="#94A3B8" strokeWidth="2.5" />
        </g>
      ))}
    </g>
  );
}

/** Ali's tent on the other side, standing on (0, 0). `open` lights the lamp inside. */
export function CampTent({ open }: { open: boolean }) {
  return (
    <g>
      <ellipse cx="0" cy="2" rx="62" ry="8" fill="#1F5F40" opacity="0.45" />
      <path d="M0 -76 L60 0 H-60 Z" fill="#F97316" stroke="#9A3412" strokeWidth="3" strokeLinejoin="round" />
      <path d="M0 -76 L22 0 H-22 Z" fill={open ? "#FDE68A" : "#7C2D12"} stroke="#9A3412" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M0 -76 V-92 M0 -92 L18 -86 L0 -80" fill="#FBBF24" stroke="#9A3412" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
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
  const fill = active ? "#334155" : highlight ? "#3F4F66" : "#526077";
  const stroke = active ? GOLD : highlight ? CYAN : "#CBD5E1";
  return (
    <g>
      {/* Water around the stone */}
      <ellipse cx="0" cy="26" rx="52" ry="11" fill="#BAE6FD" opacity="0.6" />
      {/* 3D stone base */}
      <rect x="-42" y="-16" width="84" height="44" rx="18" fill="#334155" stroke="#64748B" strokeWidth="2.5" />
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

/** Fluffy morning mist hiding a stone's number. */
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
