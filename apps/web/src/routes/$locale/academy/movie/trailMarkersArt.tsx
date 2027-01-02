import type { ReactNode } from "react";
import { BigText } from "./props";

const INK = "#0B1026";
const GOLD = "#FBBF24";
const CYAN = "#22D3EE";
const BEFORE_COLOR = "#FB923C";
const AFTER_COLOR = "#34D399";

/** Vertical centre of the Star Trail marker sockets. */
export const TRAIL_Y = 338;

/** Horizontal centre of a marker on the 5-marker trail (offsets -2, -1, 0, +1, +2). */
export const trailX = (offset: number) => 200 + offset * 74;

/** Horizontal centre of a marker on the 3-marker launchpad trail (offsets -1, 0, +1). */
export const gateX = (offset: number) => 200 + offset * 88;

/** Star Trail path and horizontal number-line rail across Terra Pebble. */
export function StarTrailPath({ nearRocket = false }: { nearRocket?: boolean }) {
  return (
    <g>
      <path
        d="M-2600 326 H-200 Q80 314 200 324 T600 320 H3000 V900 H-2600 Z"
        fill={nearRocket ? "#231B62" : "#1C1550"}
        opacity="0.78"
      />
      {/* Glowing number-line rail connecting the marker sockets */}
      <line x1="-600" y1={TRAIL_Y + 24} x2="1000" y2={TRAIL_Y + 24} stroke="#4C3BB3" strokeWidth="14" strokeLinecap="round" />
      <line x1="-600" y1={TRAIL_Y + 24} x2="1000" y2={TRAIL_Y + 24} stroke="#A5B4FC" strokeOpacity="0.65" strokeWidth="4" strokeDasharray="12 10" strokeLinecap="round" />
      {/* Subtle direction chevrons along the rail showing numbers grow to the right */}
      {[-150, -70, 470, 550].map((x) => (
        <path
          key={x}
          d={`M${x - 5} ${TRAIL_Y + 19} L${x + 2} ${TRAIL_Y + 24} L${x - 5} ${TRAIL_Y + 29}`}
          fill="none"
          stroke="#C4B5FD"
          strokeOpacity="0.4"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}

/** One trail marker post standing on the number line, or an open hole waiting for its marker. */
export function MarkerPost({
  value,
  filled,
  standingBlank = false,
  side,
  anchor = false,
  highlight = false,
  outer = false,
  scale = 1,
  testId,
}: {
  value?: number;
  filled: boolean;
  /** Standing post with star emblem (no numeral) before the wind blows it away, so answers are never spoiled. */
  standingBlank?: boolean;
  /** Optional directional cue on empty/placed neighbor holes so colour is never the only signal. */
  side?: "before" | "after";
  anchor?: boolean;
  highlight?: boolean;
  outer?: boolean;
  scale?: number;
  testId?: string;
}) {
  const w = outer ? 52 : 62;
  const h = outer ? 44 : 50;
  const sideColor = side === "before" ? BEFORE_COLOR : side === "after" ? AFTER_COLOR : CYAN;
  const stroke = anchor ? GOLD : highlight ? sideColor : outer ? "#818CF8" : "#C4B5FD";
  const boardFill = anchor ? "#4C3BB3" : highlight ? "#312E81" : outer ? "#241E5C" : "#2D2570";

  return (
    <g data-testid={testId}>
      {/* Ground socket */}
      <ellipse cx="0" cy="24" rx={outer ? 22 : 27} ry={outer ? 7 : 8.5} fill={INK} opacity="0.72" />
      <ellipse
        cx="0"
        cy="23"
        rx={outer ? 18 : 22}
        ry={outer ? 5 : 6.5}
        fill={filled || standingBlank ? "#3B3185" : "#0F172A"}
        stroke={filled || standingBlank ? "#8B7BE8" : highlight ? sideColor : "#94A3B8"}
        strokeWidth="2.5"
      />

      {filled && value !== undefined ? (
        <g transform={`scale(${Math.max(0.01, scale)})`}>
          {/* Post pole */}
          <rect x="-5" y="-4" width="10" height="28" rx="4" fill="#94A3B8" stroke={INK} strokeWidth="2" />
          {/* Signboard */}
          <rect
            x={-w / 2}
            y={-h - 2}
            width={w}
            height={h}
            rx="14"
            fill={boardFill}
            stroke={stroke}
            strokeWidth={anchor || highlight ? 4 : 2.5}
          />
          <path d={`M${-w / 2 + 12} ${-h + 5} H${w / 2 - 12}`} stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="3.5" strokeLinecap="round" />
          {/* Small directional star/arrow topper */}
          {anchor ? (
            <circle cx="0" cy={-h - 4} r="6" fill={GOLD} stroke={INK} strokeWidth="2" />
          ) : side ? (
            <g transform={`translate(0 ${-h - 3})`}>
              <rect x="-14" y="-9" width="28" height="17" rx="8.5" fill={INK} stroke={sideColor} strokeWidth="2" />
              <text y="3.5" textAnchor="middle" fontSize="11.5" fontWeight="800" fill={sideColor}>
                {side === "before" ? "←" : "→"}
              </text>
            </g>
          ) : null}
          <text
            data-testid="marker-value"
            y={outer ? -14 : -15}
            textAnchor="middle"
            fontSize={outer ? 24 : value >= 10 ? 29 : 32}
            fontWeight="800"
            fill={anchor ? GOLD : "#FFFFFF"}
          >
            {value}
          </text>
        </g>
      ) : standingBlank ? (
        <g data-testid="blank-marker">
          <rect x="-5" y="-4" width="10" height="28" rx="4" fill="#94A3B8" stroke={INK} strokeWidth="2" />
          <rect x={-w / 2} y={-h - 2} width={w} height={h} rx="14" fill="#2D2570" stroke="#C4B5FD" strokeWidth="2.5" />
          <path d={`M${-w / 2 + 12} ${-h + 5} H${w / 2 - 12}`} stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="3.5" strokeLinecap="round" />
          <polygon points="0,-39 4,-30 14,-29 6,-22 8,-13 0,-18 -8,-13 -6,-22 -14,-29 -4,-30" fill="#FDE68A" opacity="0.85" />
        </g>
      ) : (
        /* Open hole with dashed signpost silhouette and directional arrow */
        <g data-testid="empty-hole">
          <rect
            x={-w / 2}
            y={-h - 2}
            width={w}
            height={h}
            rx="14"
            fill="#0F172A"
            fillOpacity="0.62"
            stroke={highlight ? sideColor : "#CBD5E1"}
            strokeWidth={highlight ? 3.5 : 2.5}
            strokeDasharray="6 5"
          />
          {side ? (
            <g transform={`translate(0 ${-h - 3})`}>
              <rect x="-16" y="-10" width="32" height="19" rx="9.5" fill={INK} stroke={sideColor} strokeWidth="2.5" />
              <text y="3.5" textAnchor="middle" fontSize="13" fontWeight="800" fill={sideColor}>
                {side === "before" ? "←" : "→"}
              </text>
            </g>
          ) : null}
          <text y="-16" textAnchor="middle" fontSize="28" fontWeight="800" fill={highlight ? sideColor : "#CBD5E1"}>
            ?
          </text>
        </g>
      )}
    </g>
  );
}

/** A loose wind-blown marker sign shown while flying or waiting to be placed. */
export function LooseMarker({
  value,
  x,
  y,
  rotate = 0,
  scale = 1,
  active = false,
  badge,
  testId,
}: {
  value: number;
  x: number;
  y: number;
  rotate?: number;
  scale?: number;
  active?: boolean;
  badge?: string;
  testId?: string;
}) {
  if (scale <= 0.01) return null;
  return (
    <g data-testid={testId} transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`}>
      {active ? <circle r="44" fill={GOLD} opacity="0.2" /> : null}
      <rect x="-32" y="-26" width="64" height="52" rx="15" fill={active ? "#4338CA" : "#312E81"} stroke={active ? GOLD : "#A5B4FC"} strokeWidth={active ? 4 : 2.5} />
      <path d="M-20 -18 H20" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="3.5" strokeLinecap="round" />
      <text y="10" textAnchor="middle" fontSize="30" fontWeight="800" fill={active ? GOLD : "#FFFFFF"}>
        {value}
      </text>
      {badge ? (
        <g transform="translate(0 -38)">
          <rect x={-(badge.length * 4 + 12)} y="-11" width={badge.length * 8 + 24} height="22" rx="11" fill={INK} stroke={GOLD} strokeWidth="2" />
          <text y="4" textAnchor="middle" fontSize="12" fontWeight="800" fill={GOLD}>
            {badge}
          </text>
        </g>
      ) : null}
    </g>
  );
}

/** Curving space-wind ribbons that sweep past the trail during the gust cue. */
export function WindGust({ progress, calm }: { progress: number; calm: boolean }) {
  if (progress <= 0 || progress >= 1) return null;
  const opacity = calm ? 0.55 : Math.sin(progress * Math.PI) * 0.85;
  const shift = calm ? 0 : (progress - 0.5) * 260;
  return (
    <g opacity={opacity} transform={`translate(${shift} 0)`}>
      <path d="M-20 278 Q90 250 185 276 T370 264" fill="none" stroke="#E0F2FE" strokeWidth="5" strokeLinecap="round" />
      <path d="M10 308 Q120 286 220 308 T410 294" fill="none" stroke="#7DD3FC" strokeWidth="4" strokeLinecap="round" />
      <path d="M40 338 Q150 320 250 336 T420 324" fill="none" stroke="#BAE6FD" strokeWidth="3.5" strokeLinecap="round" />
    </g>
  );
}

/** Curved hop arc beneath the Star Trail showing ← −1 (before) or +1 → (after). */
export function TrailHopArc({
  fromX,
  toX,
  direction,
  scale = 1,
}: {
  fromX: number;
  toX: number;
  direction: "before" | "after";
  scale?: number;
}) {
  if (scale <= 0.01) return null;
  const isBefore = direction === "before";
  const color = isBefore ? BEFORE_COLOR : AFTER_COLOR;
  const startX = fromX + (isBefore ? -14 : 14);
  const endX = toX + (isBefore ? 14 : -14);
  const midX = (startX + endX) / 2;
  const y = TRAIL_Y + 34;
  const peakY = y + 26;
  const arrow = isBefore
    ? `M${endX + 8} ${y + 9} L${endX} ${y + 2} L${endX + 9} ${y - 4}`
    : `M${endX - 8} ${y + 9} L${endX} ${y + 2} L${endX - 9} ${y - 4}`;

  return (
    <g opacity={scale}>
      <path d={`M${startX} ${y + 2} Q${midX} ${peakY} ${endX} ${y + 2}`} fill="none" stroke={INK} strokeWidth="7.5" strokeLinecap="round" />
      <path d={`M${startX} ${y + 2} Q${midX} ${peakY} ${endX} ${y + 2}`} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" />
      <path d={arrow} fill="none" stroke={INK} strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d={arrow} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <g transform={`translate(${midX} ${peakY + 10}) scale(${scale})`}>
        <rect x="-26" y="-12" width="52" height="24" rx="12" fill={INK} stroke={color} strokeWidth="2.5" />
        <text y="4.5" textAnchor="middle" fontSize="14" fontWeight="800" fill={color}>
          {isBefore ? "← −1" : "+1 →"}
        </text>
      </g>
    </g>
  );
}

/** Floating teaching board in the sky, centred at (200, 68). */
export function SkyBoard({ opacity, children }: { opacity: number; children: ReactNode }) {
  if (opacity <= 0.01) return null;
  return (
    <g transform={`translate(200 ${68 - (1 - opacity) * 14})`} opacity={opacity}>
      <rect x="-178" y="-48" width="356" height="96" rx="18" fill={INK} stroke={GOLD} strokeWidth="3.5" />
      {children}
    </g>
  );
}

/** Warm-up 3–4–5 number line on the SkyBoard: teaches looking back (before) and ahead (after) without spoiling any challenge. */
export function WarmupNumberLine({
  phase,
  beforeLabel,
  afterLabel,
}: {
  phase: "base" | "before" | "both";
  beforeLabel: string;
  afterLabel: string;
}) {
  const showBefore = phase === "before" || phase === "both";
  const showAfter = phase === "both";
  return (
    <g>
      {/* Number line rail */}
      <line x1="-142" y1="8" x2="142" y2="8" stroke="#6366F1" strokeWidth="5" strokeLinecap="round" />
      <path d="M134 1 L145 8 L134 15" fill="none" stroke="#A5B4FC" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />

      {[3, 4, 5].map((n, i) => {
        const x = (i - 1) * 98;
        const mid = n === 4;
        const litBefore = n === 3 && showBefore;
        const litAfter = n === 5 && showAfter;
        const lit = mid || litBefore || litAfter;
        const fill = mid ? GOLD : litBefore ? BEFORE_COLOR : litAfter ? AFTER_COLOR : "#312E81";
        return (
          <g key={n} transform={`translate(${x} 8)`}>
            <rect x="-25" y="-21" width="50" height="42" rx="12" fill={fill} stroke="#FFFFFF" strokeWidth={lit ? 3 : 2} />
            <text y="9" textAnchor="middle" fontSize="27" fontWeight="800" fill={lit ? INK : "#FFFFFF"}>
              {n}
            </text>
          </g>
        );
      })}

      {showBefore ? (
        <g>
          <path d="M-24 -15 Q-49 -34 -72 -15" fill="none" stroke={BEFORE_COLOR} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M-64 -21 L-74 -14 L-64 -9" fill="none" stroke={BEFORE_COLOR} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <BigText x={-78} y={-34} size={11.5} color={BEFORE_COLOR}>
            {beforeLabel}
          </BigText>
        </g>
      ) : null}

      {showAfter ? (
        <g>
          <path d="M24 -15 Q49 -34 72 -15" fill="none" stroke={AFTER_COLOR} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M64 -21 L74 -14 L64 -9" fill="none" stroke={AFTER_COLOR} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <BigText x={78} y={-34} size={11.5} color={AFTER_COLOR}>
            {afterLabel}
          </BigText>
        </g>
      ) : null}
    </g>
  );
}

/** Real-life examples on the SkyBoard: storybook pages (4, 5, 6) and a classroom ruler (11, 12, 13). */
export function RealLifeBoard({ bookLabel, rulerLabel }: { bookLabel: string; rulerLabel: string }) {
  return (
    <g>
      {/* Storybook pages on the left */}
      <g transform="translate(-88 4)">
        <rect x="-76" y="-26" width="152" height="54" rx="8" fill="#1E293B" stroke="#CBD5E1" strokeWidth="2" />
        <line x1="0" y1="-26" x2="0" y2="28" stroke="#94A3B8" strokeWidth="2" />
        {[4, 5, 6].map((page, i) => {
          const x = (i - 1) * 48;
          const mid = page === 5;
          return (
            <g key={page} transform={`translate(${x} 2)`}>
              <rect
                x="-19"
                y="-17"
                width="38"
                height="34"
                rx="6"
                fill={mid ? GOLD : page === 4 ? BEFORE_COLOR : AFTER_COLOR}
                stroke={INK}
                strokeWidth="2"
              />
              <text y="7" textAnchor="middle" fontSize="19" fontWeight="800" fill={INK}>
                {page}
              </text>
            </g>
          );
        })}
        <text y="-32" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FDE68A">
          {bookLabel}
        </text>
      </g>

      <path d="M0 -34 V34" stroke="#A5B4FC" strokeWidth="2" strokeDasharray="5 5" />

      {/* Classroom ruler on the right */}
      <g transform="translate(88 4)">
        <rect x="-74" y="-22" width="148" height="46" rx="7" fill="#FDE68A" stroke="#B45309" strokeWidth="2.5" />
        {/* Tick marks */}
        {Array.from({ length: 13 }, (_, i) => {
          const x = -60 + i * 10;
          const major = i % 4 === 2;
          return <line key={i} x1={x} y1="-22" x2={x} y2={major ? -6 : -13} stroke={INK} strokeWidth={major ? 2.5 : 1.5} />;
        })}
        {[11, 12, 13].map((cm, i) => {
          const x = (i - 1) * 40;
          const mid = cm === 12;
          return (
            <g key={cm} transform={`translate(${x} 11)`}>
              {mid ? <circle cy="-4" r="14" fill="#4F46E5" stroke={INK} strokeWidth="2" /> : null}
              <text y="2" textAnchor="middle" fontSize="16" fontWeight="800" fill={mid ? "#FFFFFF" : INK}>
                {cm}
              </text>
            </g>
          );
        })}
        <text y="-32" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FDE68A">
          {rulerLabel}
        </text>
      </g>
    </g>
  );
}
