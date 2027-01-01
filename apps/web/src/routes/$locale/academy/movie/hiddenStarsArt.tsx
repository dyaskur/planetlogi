import type { ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";

/** Y baseline of the Terra Pebble bench holding the Part-Whole Star Box. */
export const BOX_Y = 354;

/** Illuminated bench extending edge-to-edge on any aspect ratio. */
export function BoxBench({ view }: { view: MovieView }) {
  return (
    <g>
      <rect x={view.x - 20} y={BOX_Y} width={view.w + 40} height={36} fill="#1E1B4B" opacity="0.94" />
      <rect x={view.x - 20} y={BOX_Y} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.9" />
      <rect x={view.x - 20} y={BOX_Y + 32} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
    </g>
  );
}

const STAR_POINTS = "0,-11 3.1,-3.8 11,-3.1 4.9,2.2 6.8,10 0,5.8 -6.8,10 -4.9,2.2 -11,-3.1 -3.1,-3.8";

function StarCluster({
  count,
  cx,
  cy,
  fill,
  stroke,
  prefix,
}: {
  count: number;
  cx: number;
  cy: number;
  fill: string;
  stroke: string;
  prefix: string;
}) {
  const cols = count <= 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const rowCount = row === rows - 1 ? count - row * cols : cols;
        const dx = (col - (rowCount - 1) / 2) * 28;
        const dy = (row - (rows - 1) / 2) * 28;
        return (
          <g key={i} transform={`translate(${cx + dx}, ${cy + dy})`} data-testid={`${prefix}-${i + 1}`}>
            <polygon points={STAR_POINTS} fill={fill} stroke={stroke} strokeWidth="1.5" />
          </g>
        );
      })}
    </g>
  );
}

/** Part-Whole Star Box: left side shows visible stars, right side is covered by a sliding lid until revealed. */
export function PartWholeBox({
  x,
  y = BOX_Y,
  whole,
  shown,
  hidden,
  lidOpen,
  wholeLabel,
  highlightShown = false,
}: {
  x: number;
  y?: number;
  whole: number;
  shown: number;
  hidden: number;
  /** 0 = lid closed over hidden side, 1 = lid slid open revealing hidden stars. */
  lidOpen: number;
  wholeLabel: string;
  highlightShown?: boolean;
}) {
  const w = 236;
  const h = 104;
  const left = x - w / 2;
  const top = y - h - 6;
  const lidShift = lidOpen * 92;
  const lidAlpha = Math.max(0, 1 - lidOpen * 1.15);

  return (
    <g data-testid="part-whole-box">
      {/* Ground shadow */}
      <ellipse cx={x} cy={y + 3} rx={w / 2 + 4} ry={7} fill="#0B1026" opacity="0.5" />

      {/* Top "Whole" header pill */}
      <g transform={`translate(${x}, ${top - 16})`}>
        <rect x="-56" y="-13" width="112" height="24" rx="10" fill="#312E81" stroke="#FDE68A" strokeWidth="2" />
        <text x="0" y="4" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FDE68A">
          {`${wholeLabel}: ${whole}`}
        </text>
      </g>

      {/* Outer box frame */}
      <rect
        x={left}
        y={top}
        width={w}
        height={h}
        rx={16}
        fill="#0F172A"
        stroke={lidOpen > 0.8 ? "#34D399" : "#A78BFA"}
        strokeWidth="3.5"
      />

      {/* Center divider */}
      <line x1={x} y1={top + 8} x2={x} y2={top + h - 8} stroke="#6366F1" strokeWidth="2.5" strokeDasharray="5 4" />

      {/* Left compartment highlight if learner answered with the visible part */}
      {highlightShown && (
        <rect x={left + 5} y={top + 5} width={w / 2 - 9} height={h - 10} rx={12} fill="#F59E0B" opacity="0.22" />
      )}

      {/* Left compartment: visible gold stars */}
      <StarCluster
        count={shown}
        cx={x - w / 4}
        cy={top + h / 2}
        fill="#FACC15"
        stroke="#B45309"
        prefix="shown-star"
      />

      {/* Right compartment: hidden emerald stars (revealed as lid opens) */}
      {lidOpen > 0.05 && (
        <g opacity={Math.min(1, lidOpen * 1.4)} data-testid="hidden-stars-revealed">
          <StarCluster
            count={hidden}
            cx={x + w / 4}
            cy={top + h / 2}
            fill="#34D399"
            stroke="#065F46"
            prefix="hidden-star"
          />
        </g>
      )}

      {/* Sliding lid covering the right compartment */}
      {lidAlpha > 0.02 && (
        <g transform={`translate(${lidShift}, 0)`} opacity={lidAlpha} data-testid="box-lid">
          <rect
            x={x + 2}
            y={top + 4}
            width={w / 2 - 6}
            height={h - 8}
            rx={12}
            fill="#4338CA"
            stroke="#C4B5FD"
            strokeWidth="2.5"
          />
          <circle cx={x + w / 4} cy={top + h / 2} r="21" fill="#1E1B4B" stroke="#FDE68A" strokeWidth="2.5" />
          <BigText x={x + w / 4} y={top + h / 2 + 1} size={24} color="#FDE68A">
            ?
          </BigText>
        </g>
      )}
    </g>
  );
}

/** Floating starlight board in the upper sky. */
export function SkyBoard({
  x,
  y,
  w,
  h,
  alpha = 1,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha?: number;
  children: ReactNode;
}) {
  return (
    <g opacity={alpha}>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="18"
        fill="#0F172A"
        fillOpacity="0.92"
        stroke="#A78BFA"
        strokeWidth="2.5"
      />
      {children}
    </g>
  );
}

/** Part-Whole Bar Model card on the SkyBoard showing Whole at top, Shown + Hidden bars below, and subtraction equation. */
export function PartWholeBarCard({
  x,
  y,
  whole,
  shown,
  hidden,
  revealed,
  alpha = 1,
}: {
  x: number;
  y: number;
  whole: number;
  shown: number;
  hidden: number;
  revealed: boolean;
  alpha?: number;
}) {
  const barW = 196;
  const barX = x + 16;
  const barY = y + 46;
  const barH = 34;
  const splitW = Math.max(38, Math.min(barW - 38, Math.round((shown / whole) * barW)));

  return (
    <SkyBoard x={x} y={y} w={228} h={114} alpha={alpha}>
      {/* Whole bracket */}
      <path
        d={`M ${barX} ${barY - 6} L ${barX} ${barY - 12} L ${barX + barW} ${barY - 12} L ${barX + barW} ${barY - 6}`}
        fill="none"
        stroke="#FDE68A"
        strokeWidth="2"
      />
      <BigText x={barX + barW / 2} y={y + 20} size={15} color="#FDE68A">
        {whole}
      </BigText>

      {/* Shown part bar */}
      <rect x={barX} y={barY} width={splitW - 2} height={barH} rx="8" fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <text x={barX + (splitW - 2) / 2} y={barY + 23} textAnchor="middle" fontSize="16" fontWeight="800" fill="#0B1026">
        {shown}
      </text>

      {/* Hidden part bar */}
      <rect
        x={barX + splitW + 2}
        y={barY}
        width={barW - splitW - 2}
        height={barH}
        rx="8"
        fill={revealed ? "#34D399" : "#312E81"}
        stroke={revealed ? "#A7F3D0" : "#C4B5FD"}
        strokeWidth="2"
        strokeDasharray={revealed ? undefined : "4 3"}
      />
      <text
        x={barX + splitW + 2 + (barW - splitW - 2) / 2}
        y={barY + 23}
        textAnchor="middle"
        fontSize="16"
        fontWeight="800"
        fill={revealed ? "#0B1026" : "#FDE68A"}
      >
        {revealed ? hidden : "?"}
      </text>

      {/* Equation caption */}
      <text x={x + 114} y={y + 102} textAnchor="middle" fontSize="14" fontWeight="800" fill="#E0E7FF">
        {revealed ? `${whole} − ${shown} = ${hidden}` : `${whole} − ${shown} = ?`}
      </text>
    </SkyBoard>
  );
}
