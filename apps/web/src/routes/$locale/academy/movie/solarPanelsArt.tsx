import type { ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { BigText } from "./props";

/** Y baseline of the Terra Pebble solar deck holding the rooftops and place-value mat. */
export const DECK_Y = 370;

/** Illuminated launchpad deck extending edge-to-edge on any aspect ratio. */
export function SolarDeck({ view }: { view: MovieView }) {
  return (
    <g>
      <rect x={view.x - 20} y={DECK_Y} width={view.w + 40} height={36} fill="#1E1B4B" opacity="0.94" />
      <rect x={view.x - 20} y={DECK_Y} width={view.w + 40} height={4} fill="#A78BFA" opacity="0.9" />
      <rect x={view.x - 20} y={DECK_Y + 32} width={view.w + 40} height={3} fill="#6366F1" opacity="0.7" />
    </g>
  );
}

/** Floating starlight board in the upper sky for teaching breakdowns, equations, and rules. */
export function SkyBoard({
  cx,
  y,
  w,
  h,
  alpha = 1,
  children,
}: {
  cx: number;
  y: number;
  w: number;
  h: number;
  alpha?: number;
  children: ReactNode;
}) {
  return (
    <g opacity={alpha}>
      <rect
        x={cx - w / 2}
        y={y}
        width={w}
        height={h}
        rx="16"
        fill="#0F172A"
        fillOpacity="0.94"
        stroke="#A78BFA"
        strokeWidth="2.5"
      />
      {children}
    </g>
  );
}

type Tone = "a" | "b";

const TONE = {
  a: { cell: "#38BDF8", cellDark: "#0284C7", stroke: "#FDE68A", badgeBg: "#0B1026", badgeFg: "#FDE68A" },
  b: { cell: "#34D399", cellDark: "#059669", stroke: "#E0F2FE", badgeBg: "#064E3B", badgeFg: "#D1FAE5" },
} as const;

/** Tall vertical 10-panel strip (place-value ten-rod) with 10 clear cells and a "10" badge. */
export function SolarTenStrip({
  x,
  y,
  tone = "a",
  w = 11,
  h = 66,
  showBadge = true,
  testId,
}: {
  x: number;
  y: number;
  tone?: Tone;
  w?: number;
  h?: number;
  showBadge?: boolean;
  testId?: string;
}) {
  const colors = TONE[tone];
  const cellH = (h - 4) / 10;
  return (
    <g transform={`translate(${x}, ${y})`} data-testid={testId}>
      <rect x={-w / 2} y={-h} width={w} height={h} rx={2.5} fill={colors.cellDark} stroke={colors.stroke} strokeWidth="1.4" />
      {Array.from({ length: 10 }, (_, i) => (
        <rect
          key={i}
          x={-w / 2 + 1.5}
          y={-h + 2 + i * cellH + 0.5}
          width={w - 3}
          height={Math.max(2, cellH - 1.4)}
          rx={0.8}
          fill={colors.cell}
        />
      ))}
      {/* Distinct diagonal glint on Roof B strips so colour is never the only signal */}
      {tone === "b" && (
        <line x1={-w / 2 + 2} y1={-h + 6} x2={w / 2 - 2} y2={-8} stroke="#ECFDF5" strokeWidth="1" opacity="0.65" />
      )}
      {showBadge && (
        <g transform={`translate(0, ${-h - 7})`}>
          <rect x="-8" y="-6" width="16" height="12" rx="4" fill={colors.badgeBg} stroke={colors.stroke} strokeWidth="1" />
          <text x="0" y="3.2" textAnchor="middle" fontSize="8" fontWeight="800" fill={colors.badgeFg}>
            10
          </text>
        </g>
      )}
    </g>
  );
}

/** Single square solar panel (place-value one-tile) with a distinct square shape and dot mark. */
export function SolarOneTile({
  x,
  y,
  tone = "a",
  size = 16,
  testId,
}: {
  x: number;
  y: number;
  tone?: Tone;
  size?: number;
  testId?: string;
}) {
  const colors = TONE[tone];
  const half = size / 2;
  return (
    <g transform={`translate(${x}, ${y})`} data-testid={testId}>
      <rect x={-half} y={-half} width={size} height={size} rx={3} fill={colors.cellDark} stroke={colors.stroke} strokeWidth="1.5" />
      <rect x={-half + 2} y={-half + 2} width={size - 4} height={size - 4} rx={1.5} fill={colors.cell} />
      <line x1={0} y1={-half + 2} x2={0} y2={half - 2} stroke={colors.cellDark} strokeWidth="1" opacity="0.65" />
      <line x1={-half + 2} y1={0} x2={half - 2} y2={0} stroke={colors.cellDark} strokeWidth="1" opacity="0.65" />
      {tone === "a" ? (
        <circle cx={0} cy={0} r={2} fill="#FEF9C3" />
      ) : (
        <polygon points="0,-2.6 2.6,0 0,2.6 -2.6,0" fill="#ECFDF5" />
      )}
    </g>
  );
}

/** One rocket-hangar rooftop displaying its total badge and tens/ones solar panels. */
export function SolarRooftop({
  cx,
  y = DECK_Y,
  label,
  total,
  tens,
  ones,
  tone,
  split = 0,
  tensCaption,
  onesCaption,
  testId,
}: {
  cx: number;
  y?: number;
  label: string;
  total: number;
  tens: number;
  ones: number;
  tone: Tone;
  /** 0 = grouped on roof, 1 = separated into distinct tens & ones zones with captions. */
  split?: number;
  tensCaption?: string;
  onesCaption?: string;
  testId?: string;
}) {
  const w = 112;
  const wallH = 122;
  const left = cx - w / 2;
  const top = y - wallH;
  const accent = tone === "a" ? "#FDE68A" : "#6EE7B7";
  const stripGap = tens > 4 ? 10 : 12.5;
  const stripW = tens > 4 ? 8 : 9;
  const tensBaseX = cx - 24 - split * 2;
  const onesBaseX = cx + 27 + split * 2.5;

  return (
    <g data-testid={testId}>
      {/* Ground shadow */}
      <ellipse cx={cx} cy={y + 3} rx={w / 2 + 4} ry={6} fill="#0B1026" opacity="0.45" />

      {/* Hangar building body */}
      <rect x={left} y={top + 18} width={w} height={wallH - 18} rx="10" fill="#1E1B4B" stroke={accent} strokeWidth="2.4" />
      {/* Sloped rooftop beam */}
      <path d={`M ${left - 4} ${top + 22} L ${cx} ${top} L ${left + w + 4} ${top + 22} Z`} fill="#312E81" stroke={accent} strokeWidth="2.2" strokeLinejoin="round" />

      {/* Roof header badge */}
      <g transform={`translate(${cx}, ${top - 12})`}>
        <rect x="-46" y="-12" width="92" height="22" rx="10" fill="#0F172A" stroke={accent} strokeWidth="2" />
        <text x="0" y="3.5" textAnchor="middle" fontSize="11" fontWeight="800" fill={accent}>
          {`${label}: ${total}`}
        </text>
      </g>

      {/* Split divider inside roof when breaking into tens & ones */}
      {split > 0.2 && (
        <line
          x1={cx + 5}
          y1={top + 28}
          x2={cx + 5}
          y2={y - 24}
          stroke="#818CF8"
          strokeWidth="1.8"
          strokeDasharray="4 3"
          opacity={split}
        />
      )}

      {/* Tens strips on left half of rooftop */}
      {Array.from({ length: tens }, (_, i) => {
        const dx = (i - (tens - 1) / 2) * Math.min(stripGap, 44 / Math.max(1, tens - 1));
        return (
          <SolarTenStrip
            key={`t-${i}`}
            x={tensBaseX + dx}
            y={y - 26}
            tone={tone}
            w={stripW}
            h={56}
            showBadge={i === Math.floor(tens / 2)}
          />
        );
      })}

      {/* Ones tiles on right half of rooftop (2-col grid) */}
      {Array.from({ length: ones }, (_, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        return (
          <SolarOneTile
            key={`o-${i}`}
            x={onesBaseX + (col - 0.5) * 16}
            y={y - 34 - row * 17}
            tone={tone}
            size={13.5}
          />
        );
      })}

      {/* Bottom tens/ones split labels */}
      {split > 0.2 && tensCaption && onesCaption && (
        <g opacity={split}>
          <text x={cx - 26} y={y - 8} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#FDE68A">
            {tensCaption}
          </text>
          <text x={cx + 30} y={y - 8} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#7DD3FC">
            {onesCaption}
          </text>
        </g>
      )}
    </g>
  );
}

/** Place-Value Mat with clearly labeled Tens (10) and Ones (1) columns, showing Roof A + stacked Roof B panels. */
export function PlaceValueMat({
  cx,
  y = DECK_Y,
  tensA,
  onesA,
  tensB,
  onesB,
  tensHeader,
  onesHeader,
  showTotals,
  mismatchColumn = null,
  guideColumn = null,
}: {
  cx: number;
  y?: number;
  tensA: number;
  onesA: number;
  tensB: number;
  onesB: number;
  tensHeader: string;
  onesHeader: string;
  showTotals: boolean;
  mismatchColumn?: "tens" | "ones" | null;
  guideColumn?: "tens" | "ones" | null;
}) {
  const w = 256;
  const h = 196;
  const left = cx - w / 2;
  const top = y - h - 4;
  const colW = w / 2;
  const tensCx = left + colW / 2;
  const onesCx = cx + colW / 2;
  const totalTens = tensA + tensB;
  const totalOnes = onesA + onesB;

  const stripStep = totalTens > 6 ? 13 : 15;
  const stripW = totalTens > 6 ? 10 : 11;

  return (
    <g data-testid="place-value-mat">
      {/* Ground shadow */}
      <ellipse cx={cx} cy={y + 3} rx={w / 2 + 4} ry={7} fill="#0B1026" opacity="0.5" />

      {/* Outer mat frame */}
      <rect x={left} y={top} width={w} height={h} rx="16" fill="#0F172A" stroke="#A78BFA" strokeWidth="3" />

      {/* Column highlight overlays (with icon/border cues, not colour alone) */}
      {mismatchColumn && (
        <g data-testid={`mismatch-${mismatchColumn}`}>
          <rect
            x={mismatchColumn === "tens" ? left + 5 : cx + 3}
            y={top + 5}
            width={colW - 8}
            height={h - 10}
            rx="12"
            fill="#EF4444"
            fillOpacity="0.2"
            stroke="#F87171"
            strokeWidth="2.5"
            strokeDasharray="6 4"
          />
          <g transform={`translate(${mismatchColumn === "tens" ? tensCx : onesCx}, ${top + 54})`}>
            <circle r="13" fill="#991B1B" stroke="#FCA5A5" strokeWidth="2" />
            <text x="0" y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FFFFFF">
              ✕
            </text>
          </g>
        </g>
      )}

      {guideColumn && (
        <g data-testid={`guide-${guideColumn}`}>
          <rect
            x={guideColumn === "tens" ? left + 5 : cx + 3}
            y={top + 5}
            width={colW - 8}
            height={h - 10}
            rx="12"
            fill="#FDE047"
            fillOpacity="0.1"
            stroke="#FDE047"
            strokeWidth="2.2"
          />
          <g transform={`translate(${guideColumn === "tens" ? tensCx : onesCx}, ${top + 54})`}>
            <circle r="13" fill="#713F12" stroke="#FDE047" strokeWidth="2" />
            <text x="0" y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FEF08A">
              ↓
            </text>
          </g>
        </g>
      )}

      {/* Center vertical divider */}
      <line x1={cx} y1={top + 8} x2={cx} y2={top + h - 8} stroke="#6366F1" strokeWidth="2.5" strokeDasharray="5 4" />

      {/* Tens column header (with mini vertical rod icon) */}
      <g transform={`translate(${tensCx}, ${top + 22})`}>
        <rect x="-54" y="-13" width="108" height="24" rx="10" fill="#312E81" stroke="#FDE68A" strokeWidth="1.8" />
        <rect x="-46" y="-8" width="5" height="14" rx="1.5" fill="#38BDF8" stroke="#FDE68A" strokeWidth="1" />
        <text x="5" y="4" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FDE68A">
          {tensHeader}
        </text>
      </g>

      {/* Ones column header (with mini square tile icon) */}
      <g transform={`translate(${onesCx}, ${top + 22})`}>
        <rect x="-54" y="-13" width="108" height="24" rx="10" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.8" />
        <rect x="-46" y="-5" width="9" height="9" rx="2" fill="#38BDF8" stroke="#FDE68A" strokeWidth="1" />
        <text x="5" y="4" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#7DD3FC">
          {onesHeader}
        </text>
      </g>

      {/* Stacked ten-strips in the Tens column */}
      {Array.from({ length: totalTens }, (_, i) => {
        const tone: Tone = i < tensA ? "a" : "b";
        const x = tensCx + (i - (totalTens - 1) / 2) * stripStep;
        return (
          <SolarTenStrip
            key={`mat-ten-${i}`}
            x={x}
            y={top + 148}
            tone={tone}
            w={stripW}
            h={72}
            showBadge={i === 0 || i === tensA}
            testId={`mat-ten-${i + 1}`}
          />
        );
      })}

      {/* Stacked one-tiles in the Ones column (5-frame: up to 5 bottom row, up to 4 top row) */}
      {Array.from({ length: totalOnes }, (_, i) => {
        const tone: Tone = i < onesA ? "a" : "b";
        const row = Math.floor(i / 5);
        const col = i % 5;
        const rowLen = row === 0 ? Math.min(5, totalOnes) : totalOnes - 5;
        const x = onesCx + (col - (rowLen - 1) / 2) * 21;
        const tileY = top + 132 - row * 24;
        return <SolarOneTile key={`mat-one-${i}`} x={x} y={tileY} tone={tone} size={17} testId={`mat-one-${i + 1}`} />;
      })}

      {/* Column footer bar */}
      <rect x={left + 10} y={top + h - 36} width={colW - 18} height="28" rx="9" fill="#1E1B4B" stroke="#FDE68A" strokeWidth="1.6" />
      <text x={tensCx} y={top + h - 17} textAnchor="middle" fontSize="15" fontWeight="800" fill="#FDE68A" data-testid="mat-tens-total">
        {showTotals ? `${totalTens} (${totalTens * 10})` : String(totalTens)}
      </text>

      <rect x={cx + 8} y={top + h - 36} width={colW - 18} height="28" rx="9" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.6" />
      <text x={onesCx} y={top + h - 17} textAnchor="middle" fontSize="15" fontWeight="800" fill="#7DD3FC" data-testid="mat-ones-total">
        {totalOnes}
      </text>
    </g>
  );
}

/** Waiting tray during Challenge 2 showing Roof 2's remaining strips & tiles, with the next active piece highlighted. */
export function RoofQueueTray({
  cx,
  y,
  remainingTens,
  remainingOnes,
  title,
  nextLabel,
}: {
  cx: number;
  y: number;
  remainingTens: number;
  remainingOnes: number;
  title: string;
  nextLabel: string;
}) {
  const activeKind: "tens" | "ones" | null = remainingTens > 0 ? "tens" : remainingOnes > 0 ? "ones" : null;
  const w = 252;
  const h = 114;
  return (
    <SkyBoard cx={cx} y={y} w={w} h={h}>
      <text x={cx} y={y + 20} textAnchor="middle" fontSize="12" fontWeight="800" fill="#FDE68A">
        {title}
      </text>

      {/* Active piece callout on the left of the tray */}
      {activeKind && (
        <g transform={`translate(${cx - 72}, ${y + 68})`} data-testid={`active-piece-${activeKind}`}>
          <rect x="-46" y="-38" width="92" height="76" rx="12" fill="#1E293B" stroke="#FDE047" strokeWidth="2.4" />
          {activeKind === "tens" ? (
            <SolarTenStrip x={0} y={24} tone="b" w={12} h={44} showBadge />
          ) : (
            <SolarOneTile x={0} y={-2} tone="b" size={22} />
          )}
          <text x="0" y="34" textAnchor="middle" fontSize="9" fontWeight="800" fill="#FDE68A">
            {nextLabel}
          </text>
        </g>
      )}

      {/* Remaining queue on the right side of the tray */}
      <g transform={`translate(${cx + 42}, ${y + 68})`}>
        {Array.from({ length: Math.max(0, remainingTens - (activeKind === "tens" ? 1 : 0)) }, (_, i) => (
          <SolarTenStrip key={`q-t-${i}`} x={-42 + i * 16} y={22} tone="b" w={10} h={42} showBadge={false} />
        ))}
        {Array.from({ length: Math.max(0, remainingOnes - (activeKind === "ones" ? 1 : 0)) }, (_, i) => (
          <SolarOneTile key={`q-o-${i}`} x={0 + (i % 3) * 20} y={-10 + Math.floor(i / 3) * 22} tone="b" size={15} />
        ))}
      </g>
    </SkyBoard>
  );
}

/** Vertical two-digit column addition card (Tens | Ones) on the SkyBoard. */
export function ColumnSumCard({
  cx,
  y,
  a,
  b,
  tensShort,
  onesShort,
  revealed,
  alpha = 1,
}: {
  cx: number;
  y: number;
  a: number;
  b: number;
  tensShort: string;
  onesShort: string;
  revealed: boolean;
  alpha?: number;
}) {
  const aT = Math.floor(a / 10);
  const aO = a % 10;
  const bT = Math.floor(b / 10);
  const bO = b % 10;
  const sumT = aT + bT;
  const sumO = aO + bO;

  return (
    <SkyBoard cx={cx} y={y} w={244} h={116} alpha={alpha}>
      {/* Left side: horizontal equation */}
      <BigText x={cx - 60} y={y + 58} size={17} color="#E0E7FF">
        {revealed ? `${a} + ${b} = ${a + b}` : `${a} + ${b} = ?`}
      </BigText>

      {/* Right side: aligned vertical place-value columns */}
      <g transform={`translate(${cx + 58}, ${y + 12})`}>
        <rect x="-46" y="0" width="92" height="92" rx="10" fill="#1E1B4B" stroke="#6366F1" strokeWidth="1.8" />
        <line x1="2" y1="6" x2="2" y2="86" stroke="#4F46E5" strokeWidth="1.4" strokeDasharray="3 3" />
        <text x="-18" y="16" textAnchor="middle" fontSize="10" fontWeight="800" fill="#FDE68A">
          {tensShort}
        </text>
        <text x="22" y="16" textAnchor="middle" fontSize="10" fontWeight="800" fill="#7DD3FC">
          {onesShort}
        </text>
        {/* Addend A */}
        <text x="-18" y="37" textAnchor="middle" fontSize="16" fontWeight="800" fill="#FDE68A">
          {aT}
        </text>
        <text x="22" y="37" textAnchor="middle" fontSize="16" fontWeight="800" fill="#7DD3FC">
          {aO}
        </text>
        {/* Plus sign and Addend B */}
        <text x="-35" y="57" textAnchor="middle" fontSize="14" fontWeight="800" fill="#C4B5FD">
          +
        </text>
        <text x="-18" y="57" textAnchor="middle" fontSize="16" fontWeight="800" fill="#6EE7B7">
          {bT}
        </text>
        <text x="22" y="57" textAnchor="middle" fontSize="16" fontWeight="800" fill="#6EE7B7">
          {bO}
        </text>
        {/* Sum bar */}
        <line x1="-38" y1="63" x2="36" y2="63" stroke="#A78BFA" strokeWidth="2" />
        <text x="-18" y="82" textAnchor="middle" fontSize="17" fontWeight="800" fill={revealed ? "#FDE68A" : "#C4B5FD"}>
          {revealed ? sumT : "?"}
        </text>
        <text x="22" y="82" textAnchor="middle" fontSize="17" fontWeight="800" fill={revealed ? "#7DD3FC" : "#C4B5FD"}>
          {revealed ? sumO : "?"}
        </text>
      </g>
    </SkyBoard>
  );
}

/** Visual comparison card explaining why tens strips and ones tiles must not be mixed. */
export function DontMixCard({
  cx,
  y,
  title,
  tenLabel,
  oneLabel,
  alpha = 1,
}: {
  cx: number;
  y: number;
  title: string;
  tenLabel: string;
  oneLabel: string;
  alpha?: number;
}) {
  return (
    <SkyBoard cx={cx} y={y} w={244} h={114} alpha={alpha}>
      <BigText x={cx} y={y + 22} size={13.5} color="#FCA5A5">
        {title}
      </BigText>
      <g transform={`translate(${cx - 56}, ${y + 94})`}>
        <SolarTenStrip x={0} y={0} tone="a" w={11} h={46} showBadge />
        <text x="0" y="13" textAnchor="middle" fontSize="10" fontWeight="800" fill="#FDE68A">
          {tenLabel}
        </text>
      </g>
      <BigText x={cx} y={y + 68} size={26} color="#F87171">
        ≠
      </BigText>
      <g transform={`translate(${cx + 56}, ${y + 72})`}>
        <SolarOneTile x={0} y={0} tone="b" size={20} />
        <text x="0" y="35" textAnchor="middle" fontSize="10" fontWeight="800" fill="#7DD3FC">
          {oneLabel}
        </text>
      </g>
    </SkyBoard>
  );
}
