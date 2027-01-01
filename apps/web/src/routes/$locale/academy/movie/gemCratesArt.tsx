import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";
import { SkyBoard } from "./starTrayArt";

/** Y baseline of the cargo bench holding the three gem crates. */
export const BENCH_Y = 366;

/** Each crate has a distinct geometric emblem as well as its own colour so colour is never the only signal. */
export type CrateStyle = {
  id: "ruby" | "sky" | "mint";
  fill: string;
  light: string;
  stroke: string;
  /** Centered emblem path in a -8..8 coordinate box. */
  emblem: string;
};

export const CRATE_STYLES: readonly [CrateStyle, CrateStyle, CrateStyle] = [
  {
    id: "ruby",
    fill: "#FB7185",
    light: "#FECDD3",
    stroke: "#9F1239",
    emblem: "M0 -7 L7 0 L0 7 L-7 0 Z", // Diamond
  },
  {
    id: "sky",
    fill: "#38BDF8",
    light: "#BAE6FD",
    stroke: "#075985",
    emblem: "M-4 -7 H4 L8 0 L4 7 H-4 L-8 0 Z", // Hexagon
  },
  {
    id: "mint",
    fill: "#34D399",
    light: "#A7F3D0",
    stroke: "#065F46",
    emblem: "M0 -7 L7 6 H-7 Z", // Triangle
  },
];

/** Small SVG shape emblem used inside HTML choice buttons alongside numbers. */
export function CrateEmblemIcon({ style }: { style: CrateStyle }) {
  return (
    <svg viewBox="-10 -10 20 20" className="h-3.5 w-3.5 shrink-0 md:h-4 md:w-4 short-wide:h-3 short-wide:w-3" aria-hidden="true">
      <path d={style.emblem} fill={style.fill} stroke="#0B1026" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/** Illuminated cargo bench extending edge-to-edge on any aspect ratio. */
export function CrateBench({ view }: { view: MovieView }) {
  return (
    <g>
      <rect x={view.x - 20} y={BENCH_Y} width={view.w + 40} height={34} fill="#1E1B4B" opacity="0.94" />
      <rect x={view.x - 20} y={BENCH_Y} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.9" />
      <rect x={view.x - 20} y={BENCH_Y + 30} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
    </g>
  );
}

/** Single place-value unit gem cube centered at (x, y). */
export function GemCube({
  x,
  y,
  size = 11,
  style,
}: {
  x: number;
  y: number;
  size?: number;
  style: CrateStyle;
}) {
  const half = size / 2;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x={-half}
        y={-half}
        width={size}
        height={size}
        rx={2.5}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth="1.4"
      />
      <rect x={-half + 2} y={-half + 2} width={size * 0.42} height={size * 0.34} rx={1} fill={style.light} opacity="0.75" />
    </g>
  );
}

/**
 * Space cargo crate holding 0..9 place-value gem cubes in a tidy 2x5 subitizing grid.
 * Shows numeral badge on top, geometric emblem in corner, and status highlights.
 */
export function GemCrate({
  x,
  y = BENCH_Y,
  index,
  count,
  remaining = count,
  packed = false,
  highlight = "none",
  badgeText,
}: {
  x: number;
  y?: number;
  index: 0 | 1 | 2;
  /** Original number printed on the crate. */
  count: number;
  /** Cubes currently still inside the crate (0..count). */
  remaining?: number;
  /** True once this crate's gems have been bundled into the 10-block. */
  packed?: boolean;
  /** Visual state: none | next (highlighted remaining crate) | warn (forgotten / wrong) | active (ready to unpack). */
  highlight?: "none" | "next" | "warn" | "active";
  /** Optional short label beneath the crate (e.g. "Packed into 10!" or "Still to add"). */
  badgeText?: string;
}) {
  const style = CRATE_STYLES[index];
  const w = 82;
  const h = 76;
  const left = x - w / 2;
  const top = y - h - 4;
  const border =
    highlight === "warn"
      ? "#F87171"
      : highlight === "next" || highlight === "active"
        ? "#FACC15"
        : packed
          ? "#475569"
          : style.fill;

  return (
    <g data-testid={`gem-crate-${index}`} data-packed={packed ? "true" : "false"} data-remaining={remaining}>
      {/* Ground shadow */}
      <ellipse cx={x} cy={y + 2} rx={w / 2 + 2} ry={5.5} fill="#0B1026" opacity="0.45" />

      {/* Outer halo for attention states */}
      {highlight !== "none" && (
        <rect
          x={left - 5}
          y={top - 5}
          width={w + 10}
          height={h + 10}
          rx={15}
          fill={highlight === "warn" ? "#EF4444" : "#FACC15"}
          opacity="0.22"
        />
      )}

      {/* Top numeral tag */}
      <g transform={`translate(${x}, ${top - 15})`}>
        <rect
          x="-22"
          y="-13"
          width="44"
          height="26"
          rx="10"
          fill={packed ? "#1E293B" : "#0F172A"}
          stroke={border}
          strokeWidth="2.5"
        />
        <text
          x="0"
          y="6"
          textAnchor="middle"
          fontSize="18"
          fontWeight="800"
          fill={packed ? "#94A3B8" : "#FFFFFF"}
        >
          {count}
        </text>
      </g>

      {/* Crate body */}
      <g opacity={packed ? 0.52 : 1}>
        <rect x={left} y={top} width={w} height={h} rx={12} fill="#1E1B4B" stroke={border} strokeWidth="3" />
        {/* Inner recessed gem tray */}
        <rect x={left + 6} y={top + 20} width={w - 12} height={h - 26} rx={7} fill="#0F172A" stroke="#312E81" strokeWidth="1.5" />

        {/* Shape emblem in top-left of crate frame */}
        <g transform={`translate(${left + 15}, ${top + 11})`}>
          <path d={style.emblem} fill={style.fill} stroke="#FFFFFF" strokeWidth="1.3" strokeLinejoin="round" />
        </g>

        {/* Remaining counter pill in top-right when partially unpacked */}
        {!packed && remaining < count && (
          <text x={left + w - 11} y={top + 14} textAnchor="end" fontSize="11" fontWeight="800" fill="#FDE68A">
            {remaining}
          </text>
        )}

        {/* Gem cubes in a 2x5 grid (top row up to 5, bottom row up to 4) */}
        {packed ? (
          <text x={x} y={top + 52} textAnchor="middle" fontSize="22" fontWeight="800" fill="#86EFAC">
            ✓
          </text>
        ) : (
          Array.from({ length: remaining }, (_, i) => {
            const col = i % 5;
            const row = Math.floor(i / 5);
            const gx = left + 15 + col * 13;
            const gy = top + 34 + row * 19;
            return <GemCube key={i} x={gx} y={gy} size={10.5} style={style} />;
          })
        )}
      </g>

      {/* Warning exclamation badge if child forgot this crate */}
      {highlight === "warn" && (
        <g transform={`translate(${left + w - 2}, ${top - 2})`} data-testid={`crate-warn-${index}`}>
          <circle r="11" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2" />
          <text y="4.5" textAnchor="middle" fontSize="14" fontWeight="900" fill="#FFFFFF">
            !
          </text>
        </g>
      )}

      {/* Optional compact label on bench below crate */}
      {badgeText && (
        <text
          x={x}
          y={y + 21}
          textAnchor="middle"
          fontSize="10"
          fontWeight="800"
          fill={highlight === "warn" ? "#FCA5A5" : packed ? "#86EFAC" : "#FDE68A"}
        >
          {badgeText}
        </text>
      )}
    </g>
  );
}

/**
 * Place-Value Blocks Dock:
 * Left column = 1 Ten-Block (2x5 ten-frame built from partA cubes of styleA + partB cubes of styleB = 10).
 * Right column = Ones tray holding `onesAdded` unit cubes of `onesStyle` (0..9).
 * Shows live equation (`10 + ones = total`) without ever revealing an unsolved answer ahead of time.
 */
export function PlaceValueDock({
  x,
  y,
  partA,
  styleA,
  partB,
  styleB,
  onesAdded,
  onesStyle,
  tensLabel,
  onesLabel,
  showTotal = false,
  alpha = 1,
}: {
  x: number;
  y: number;
  partA: number;
  styleA: CrateStyle;
  partB: number;
  styleB: CrateStyle;
  onesAdded: number;
  onesStyle: CrateStyle;
  tensLabel: string;
  onesLabel: string;
  showTotal?: boolean;
  alpha?: number;
}) {
  const w = 266;
  const h = 152;
  const total = 10 + onesAdded;

  return (
    <SkyBoard x={x} y={y} w={w} h={h} alpha={alpha}>
      {/* Column headers */}
      <text x={x + 68} y={y + 22} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FDE68A">
        {`${tensLabel} (10)`}
      </text>
      <text x={x + 198} y={y + 22} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#7DD3FC">
        {`${onesLabel} (1)`}
      </text>

      {/* Center divider */}
      <line x1={x + 133} y1={y + 14} x2={x + 133} y2={y + 106} stroke="#4338CA" strokeWidth="2" strokeDasharray="4 3" />

      {/* Left: Bundled 10-block (2 rows x 5 cols = 10 unit cubes locked inside a golden ten-frame) */}
      <g data-testid="ten-block" transform={`translate(${x + 14}, ${y + 32})`}>
        <rect x="0" y="0" width="108" height="50" rx="10" fill="#1E1B4B" stroke="#FACC15" strokeWidth="2.8" />
        {Array.from({ length: 10 }, (_, idx) => {
          const col = idx % 5;
          const row = Math.floor(idx / 5);
          const style = idx < partA ? styleA : styleB;
          return <GemCube key={idx} x={14 + col * 20} y={14 + row * 22} size={15} style={style} />;
        })}
        <text x="54" y="68" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FACC15">
          {`${partA} + ${partB} = 10`}
        </text>
      </g>

      {/* Right: Ones column (unit cubes added from the third crate) */}
      <g data-testid="ones-tray" transform={`translate(${x + 144}, ${y + 32})`}>
        <rect
          x="0"
          y="0"
          width="108"
          height="50"
          rx="10"
          fill="#0F172A"
          stroke={onesAdded > 0 ? "#38BDF8" : "#475569"}
          strokeWidth="2.2"
          strokeDasharray={onesAdded > 0 ? undefined : "5 4"}
        />
        {Array.from({ length: Math.min(9, onesAdded) }, (_, idx) => {
          const col = idx % 5;
          const row = Math.floor(idx / 5);
          return (
            <g key={idx} data-testid={`ones-cube-${idx + 1}`}>
              <GemCube x={14 + col * 20} y={14 + row * 22} size={15} style={onesStyle} />
            </g>
          );
        })}
        <text x="54" y="68" textAnchor="middle" fontSize="14" fontWeight="800" fill={onesAdded > 0 ? "#7DD3FC" : "#94A3B8"}>
          {`+ ${onesAdded}`}
        </text>
      </g>

      {/* Bottom place-value equation bar */}
      <rect x={x + 16} y={y + 112} width={w - 32} height="29" rx="10" fill="#1E1B4B" stroke={showTotal ? "#34D399" : "#6366F1"} strokeWidth="2" />
      <BigText x={x + w / 2} y={y + 127} size={16.5} color={showTotal ? "#86EFAC" : "#FDE68A"}>
        {`10 + ${onesAdded} = ${total}`}
      </BigText>
    </SkyBoard>
  );
}

/**
 * Goal SkyBoard shown before the child finds the make-10 pair (never reveals the answer).
 * Optionally shows a tried wrong pair (e.g. "6 + 7 = 13 ≠ 10") so the child sees why it did not make 10.
 */
export function MakeTenGoalCard({
  x,
  y,
  title,
  tried,
  alpha = 1,
}: {
  x: number;
  y: number;
  title: string;
  tried?: { a: number; b: number; sum: number };
  alpha?: number;
}) {
  const w = 252;
  const h = 112;
  const cx = x + w / 2;
  return (
    <SkyBoard x={x} y={y} w={w} h={h} alpha={alpha}>
      <BigText x={cx} y={y + 26} size={13} color="#FDE68A">
        {title}
      </BigText>

      {/* Empty 10-block silhouette (2x5 outline) */}
      <g transform={`translate(${cx - 55}, ${y + 42})`}>
        <rect x="0" y="0" width="110" height="32" rx="7" fill="#1E1B4B" stroke="#818CF8" strokeWidth="2" strokeDasharray="4 3" />
        {Array.from({ length: 10 }, (_, idx) => {
          const col = idx % 5;
          const row = Math.floor(idx / 5);
          return <rect key={idx} x={7 + col * 20} y={5 + row * 12} width="14" height="9" rx="2" fill="#312E81" stroke="#6366F1" strokeWidth="1" />;
        })}
      </g>

      {tried ? (
        <text x={cx} y={y + 96} textAnchor="middle" fontSize="14.5" fontWeight="800" fill="#FCA5A5">
          {`${tried.a} + ${tried.b} = ${tried.sum} ≠ 10`}
        </text>
      ) : (
        <text x={cx} y={y + 96} textAnchor="middle" fontSize="15" fontWeight="800" fill="#E0E7FF">
          {"? + ? = 10"}
        </text>
      )}
    </SkyBoard>
  );
}
