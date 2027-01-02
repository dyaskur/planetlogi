import type { ReactNode } from "react";
import { BigText } from "./props";
import { clamp01 } from "./timeline";

export const INK = "#0B1026";
export const GOLD = "#FBBF24";
export const TRACK_Y = 392;
export const CART_Y = 276;

/** Four distinct crystal shapes & colours so colour is never the only signal, all at equal visual size. */
export type CrystalStyle = {
  id: string;
  fill: string;
  light: string;
  stroke: string;
  /** SVG path centred at (0, 0), roughly 36x38 so all four crystals have equal size. */
  shape: string;
  facet: string;
};

export const CRYSTAL_STYLES: readonly [CrystalStyle, CrystalStyle, CrystalStyle, CrystalStyle] = [
  {
    id: "diamond",
    fill: "#F472B6",
    light: "#FBCFE8",
    stroke: "#FDF2F8",
    shape: "M0 -21 L18 0 L0 21 L-18 0 Z",
    facet: "M0 -13 L9 0 L0 13 L-9 0 Z",
  },
  {
    id: "hex",
    fill: "#38BDF8",
    light: "#BAE6FD",
    stroke: "#F0F9FF",
    shape: "M-11 -19 H11 L20 0 L11 19 H-11 L-20 0 Z",
    facet: "M-6 -11 H6 L11 0 L6 11 H-6 L-11 0 Z",
  },
  {
    id: "shield",
    fill: "#34D399",
    light: "#A7F3D0",
    stroke: "#ECFDF5",
    shape: "M-16 -18 H16 V2 L0 21 L-16 2 Z",
    facet: "M-9 -11 H9 V0 L0 11 L-9 0 Z",
  },
  {
    id: "oct",
    fill: "#C084FC",
    light: "#E9D5FF",
    stroke: "#FAF5FF",
    shape: "M-9 -20 H9 L20 -9 V9 L9 20 H-9 L-20 9 V-9 Z",
    facet: "M-5 -11 H5 L11 -5 V5 L5 11 H-5 L-11 5 V-5 Z",
  },
];

/** Converts a number 0..20 to stage x (before X() spread). */
export const trackX = (n: number) => 28 + (n / 20) * 344;

/** Single star crystal with a bold numeral tag. Same visual scale for every number. */
export function StarCrystal({
  value,
  style,
  x,
  y,
  scale = 1,
  highlight = false,
  dim = false,
  badge,
}: {
  value: number;
  style: CrystalStyle;
  x: number;
  y: number;
  scale?: number;
  highlight?: boolean;
  dim?: boolean;
  badge?: "greatest" | "smallest";
}) {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={dim ? 0.35 : 1}>
      {highlight ? <circle r="27" fill={GOLD} opacity="0.35" /> : null}
      <path
        d={style.shape}
        fill={style.fill}
        stroke={highlight ? GOLD : style.stroke}
        strokeWidth={highlight ? 3.5 : 2.2}
        strokeLinejoin="round"
      />
      <path d={style.facet} fill={style.light} opacity="0.45" />
      <rect x="-15" y="-11" width="30" height="22" rx="7" fill={INK} stroke={highlight ? GOLD : "#FFFFFF"} strokeWidth="1.8" />
      <text y="6.5" textAnchor="middle" fontSize="16" fontWeight="800" fill="#FFFFFF">
        {value}
      </text>
      {badge === "greatest" ? (
        <g transform="translate(0 -27)">
          <polygon points="0,-7 2.5,-2 8,-2 3.5,1.5 5,7 0,3.8 -5,7 -3.5,1.5 -8,-2 -2.5,-2" fill={GOLD} stroke={INK} strokeWidth="1.2" />
        </g>
      ) : badge === "smallest" ? (
        <g transform="translate(0 -26)">
          <circle r="5" fill="#67E8F9" stroke={INK} strokeWidth="1.5" />
        </g>
      ) : null}
    </g>
  );
}

/** Mini crystal shape icon for accessible HTML choice buttons (colour + shape). */
export function CrystalMiniIcon({ style }: { style: CrystalStyle }) {
  return (
    <svg viewBox="-23 -23 46 46" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path d={style.shape} fill={style.fill} stroke="#0B1026" strokeWidth="3" strokeLinejoin="round" />
      <path d={style.facet} fill={style.light} opacity="0.65" />
    </svg>
  );
}

/** Floating info card in the sky. */
export function SkyBoard({
  x,
  y,
  w,
  h,
  alpha,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
  children: ReactNode;
}) {
  if (alpha <= 0.01) return null;
  return (
    <g opacity={clamp01(alpha)}>
      <rect x={x} y={y} width={w} height={h} rx="14" fill="#131B3E" fillOpacity="0.95" stroke="#818CF8" strokeWidth="2.5" />
      {children}
    </g>
  );
}

/** Four-slot crystal cart rolling on Terra Pebble. Slots load left-to-right from Greatest to Smallest. */
export function CrystalCart({
  x,
  y,
  loaded,
  stylesByValue,
  balanced,
  dim = false,
  orderLabel,
  slotLabel,
  greatestTag,
  smallestTag,
}: {
  x: number;
  y: number;
  loaded: readonly number[];
  stylesByValue: ReadonlyMap<number, CrystalStyle>;
  balanced: boolean;
  dim?: boolean;
  orderLabel: string;
  slotLabel: (num: number) => string;
  greatestTag: string;
  smallestTag: string;
}) {
  const slotXs = [-81, -27, 27, 81];
  return (
    <g data-testid="crystal-cart" transform={`translate(${x} ${y})`} opacity={dim ? 0.35 : 1}>
      {/* Soft ground shadow */}
      <ellipse cx="0" cy="10" rx="116" ry="8" fill={INK} opacity="0.4" />
      {/* Balanced glow */}
      {balanced ? <rect x="-118" y="-66" width="236" height="62" rx="16" fill={GOLD} opacity="0.22" /> : null}
      {/* Cart body */}
      <path
        d="M-112 -42 H112 L104 -4 Q102 4 92 4 H-92 Q-102 4 -104 -4 Z"
        fill="#312E81"
        stroke={balanced ? GOLD : "#A5B4FC"}
        strokeWidth={balanced ? 3.5 : 2.5}
        strokeLinejoin="round"
      />
      {/* Top rim bar */}
      <rect x="-116" y="-48" width="232" height="10" rx="5" fill="#6366F1" stroke="#E0E7FF" strokeWidth="1.5" />
      {/* Greatest -> Smallest guide bar on cart front */}
      <text x="-96" y="-10" textAnchor="start" fontSize="9.5" fontWeight="800" fill={GOLD}>
        {greatestTag}
      </text>
      <text x="0" y="-10" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#E0E7FF">
        {orderLabel}
      </text>
      <text x="96" y="-10" textAnchor="end" fontSize="9.5" fontWeight="800" fill="#67E8F9">
        {smallestTag}
      </text>
      {/* Wheels */}
      {[-74, 74].map((wx) => (
        <g key={wx} transform={`translate(${wx} 6)`}>
          <circle r="12" fill="#1E293B" stroke="#94A3B8" strokeWidth="3" />
          <circle r="4.5" fill={GOLD} />
        </g>
      ))}
      {/* Four crystal slots */}
      {slotXs.map((sx, idx) => {
        const val = loaded[idx];
        const style = val !== undefined ? stylesByValue.get(val) : undefined;
        return (
          <g key={idx} data-testid={`cart-slot-${idx}`} transform={`translate(${sx} -60)`}>
            <rect
              x="-23"
              y="-21"
              width="46"
              height="42"
              rx="10"
              fill={val !== undefined ? "#1E1B4B" : "#0F172A"}
              fillOpacity="0.85"
              stroke={val !== undefined ? GOLD : "#6366F1"}
              strokeWidth="2"
              strokeDasharray={val !== undefined ? undefined : "5 4"}
            />
            {val !== undefined && style ? (
              <StarCrystal
                value={val}
                style={style}
                x={0}
                y={0}
                scale={0.86}
                highlight={balanced}
                badge={idx === 0 ? "greatest" : idx === 3 ? "smallest" : undefined}
              />
            ) : (
              <g>
                <text y="-3" textAnchor="middle" fontSize="11" fontWeight="800" fill="#94A3B8">
                  {slotLabel(idx + 1)}
                </text>
                <text y="13" textAnchor="middle" fontSize="15" fontWeight="800" fill="#CBD5E1">
                  ?
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Shelf holding waiting crystals before they are loaded into the cart. */
export function CrystalShelf({
  x,
  y,
  items,
  stylesByValue,
  hiddenValues,
  highlightValue,
}: {
  x: number;
  y: number;
  items: readonly number[];
  stylesByValue: ReadonlyMap<number, CrystalStyle>;
  hiddenValues: readonly number[];
  highlightValue?: number;
}) {
  const offsets = [-84, -28, 28, 84];
  return (
    <g data-testid="crystal-shelf" transform={`translate(${x} ${y})`}>
      <rect x="-116" y="18" width="232" height="10" rx="5" fill="#4338CA" stroke="#A5B4FC" strokeWidth="1.8" />
      {items.map((val, i) => {
        const style = stylesByValue.get(val)!;
        const gone = hiddenValues.includes(val);
        return (
          <g key={val} data-testid={`shelf-crystal-${val}`}>
            {gone ? (
              <circle cx={offsets[i]} cy="0" r="10" fill="#312E81" stroke="#6366F1" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.55" />
            ) : (
              <StarCrystal
                value={val}
                style={style}
                x={offsets[i]!}
                y={0}
                scale={0.95}
                highlight={highlightValue === val}
              />
            )}
          </g>
        );
      })}
    </g>
  );
}

export type TrackPin = {
  value: number;
  style: CrystalStyle;
  loaded?: boolean;
  muted?: boolean;
  highlight?: boolean;
  badge?: "greatest" | "smallest";
};

/** 0-to-20 Number Track with a glowing 10-gate dividing 1-digit numbers (left) from 2-digit numbers (right). */
export function NumberTrack20({
  X,
  opacity,
  showTenZones,
  cursor,
  pins,
  smallLabel,
  greatLabel,
  beforeTenLabel,
  pastTenLabel,
}: {
  X: (x: number) => number;
  opacity: number;
  showTenZones: boolean;
  /** Animated pointer 0..20 while introducing the track. */
  cursor?: number;
  pins: readonly TrackPin[];
  smallLabel: string;
  greatLabel: string;
  beforeTenLabel: string;
  pastTenLabel: string;
}) {
  if (opacity <= 0.01) return null;
  const px = (n: number) => X(trackX(n));
  const leftEdge = X(8);
  const rightEdge = X(392);
  const tenX = px(10);

  return (
    <g data-testid="number-track" opacity={clamp01(opacity)}>
      {/* Panel backdrop */}
      <rect x={leftEdge} y="300" width={rightEdge - leftEdge} height="134" rx="18" fill={INK} stroke="#818CF8" strokeWidth="2.5" />

      {/* Highlighted before-10 vs past-10 zones — labels sit cleanly above pin badges */}
      {showTenZones ? (
        <g>
          <rect x={px(0) - 4} y="304" width={tenX - px(0)} height="104" rx="10" fill="#38BDF8" opacity="0.1" />
          <rect x={tenX + 4} y="304" width={px(20) - tenX} height="104" rx="10" fill={GOLD} opacity="0.12" />
          <text x={(px(0) + tenX) / 2} y="316" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#7DD3FC">
            {beforeTenLabel}
          </text>
          <text x={(tenX + px(20)) / 2} y="316" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#FDE68A">
            {pastTenLabel}
          </text>
        </g>
      ) : null}

      {/* Glowing 10 gate */}
      <line x1={tenX} x2={tenX} y1="308" y2="402" stroke={GOLD} strokeWidth="2.5" strokeDasharray="5 4" opacity={showTenZones ? 0.95 : 0.55} />

      {/* Main track bar */}
      <line x1={px(0)} x2={px(20)} y1={TRACK_Y} y2={TRACK_Y} stroke="#94A3B8" strokeWidth="5" strokeLinecap="round" />

      {/* Tick marks 0..20 */}
      {Array.from({ length: 21 }, (_, n) => {
        const major = n % 5 === 0;
        const isTen = n === 10;
        const tx = px(n);
        return (
          <g key={n}>
            <line
              x1={tx}
              x2={tx}
              y1={TRACK_Y - (isTen ? 10 : major ? 7 : 4)}
              y2={TRACK_Y + (isTen ? 10 : major ? 7 : 4)}
              stroke={isTen ? GOLD : major ? "#E2E8F0" : "#64748B"}
              strokeWidth={isTen ? 3 : major ? 2.2 : 1.5}
              strokeLinecap="round"
            />
            {major ? (
              <text
                x={tx}
                y={TRACK_Y + 21}
                textAnchor="middle"
                fontSize={isTen ? 14.5 : 12.5}
                fontWeight="800"
                fill={isTen ? GOLD : "#E2E8F0"}
              >
                {n}
              </text>
            ) : null}
          </g>
        );
      })}

      {/* Direction labels with arrows (never colour alone) */}
      <text x={leftEdge + 12} y="427" textAnchor="start" fontSize="10.5" fontWeight="800" fill="#7DD3FC">
        {`← ${smallLabel}`}
      </text>
      <text x={rightEdge - 12} y="427" textAnchor="end" fontSize="10.5" fontWeight="800" fill={GOLD}>
        {`${greatLabel} →`}
      </text>

      {/* Animated intro cursor */}
      {cursor !== undefined ? (
        <g transform={`translate(${px(cursor)} ${TRACK_Y - 22})`}>
          <circle r="13" fill={GOLD} stroke="#FFFFFF" strokeWidth="2.5" />
          <text y="5" textAnchor="middle" fontSize="13" fontWeight="800" fill={INK}>
            {Math.round(cursor)}
          </text>
        </g>
      ) : null}

      {/* Crystal pins placed on the track (py=358, scale=0.78 -> badge top ~331, clear of zone label at y=316) */}
      {pins.map((pin) => {
        const tx = px(pin.value);
        const py = 358;
        return (
          <g key={pin.value} data-testid={`track-pin-${pin.value}`}>
            <line
              x1={tx}
              x2={tx}
              y1={py + 15}
              y2={TRACK_Y - 2}
              stroke={pin.loaded ? "#64748B" : pin.highlight ? GOLD : pin.style.fill}
              strokeWidth={pin.highlight ? 3 : 2}
              strokeDasharray={pin.muted ? "3 3" : undefined}
              opacity={pin.loaded ? 0.35 : 0.9}
            />
            <circle cx={tx} cy={TRACK_Y} r="4.5" fill={pin.loaded ? "#34D399" : pin.highlight ? GOLD : pin.style.fill} stroke={INK} strokeWidth="1.5" />
            <StarCrystal
              value={pin.value}
              style={pin.style}
              x={tx}
              y={py}
              scale={0.78}
              highlight={pin.highlight}
              dim={pin.loaded || pin.muted}
              badge={pin.badge}
            />
          </g>
        );
      })}
    </g>
  );
}

/** SkyBoard showing 0–9 (0 tens) vs 11–20 (1 ten or more) cleanly. */
export function TenCompareBoard({
  x,
  y,
  alpha,
  title,
  leftHead,
  leftSub,
  rightHead,
  rightSub,
}: {
  x: number;
  y: number;
  alpha: number;
  title: string;
  leftHead: string;
  leftSub: string;
  rightHead: string;
  rightSub: string;
}) {
  return (
    <SkyBoard x={x} y={y} w={256} h={98} alpha={alpha}>
      <BigText x={x + 128} y={y + 21} size={13} color="#FDE68A">
        {title}
      </BigText>
      <rect x={x + 8} y={y + 34} width="116" height="54" rx="10" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.8" />
      <text x={x + 66} y={y + 54} textAnchor="middle" fontSize="13" fontWeight="800" fill="#7DD3FC">
        {leftHead}
      </text>
      <text x={x + 66} y={y + 74} textAnchor="middle" fontSize="9.6" fontWeight="700" fill="#CBD5E1">
        {leftSub}
      </text>
      <rect x={x + 132} y={y + 34} width="116" height="54" rx="10" fill="#0F172A" stroke={GOLD} strokeWidth="1.8" />
      <text x={x + 190} y={y + 54} textAnchor="middle" fontSize="13" fontWeight="800" fill={GOLD}>
        {rightHead}
      </text>
      <text x={x + 190} y={y + 74} textAnchor="middle" fontSize="9.6" fontWeight="700" fill="#FEF3C7">
        {rightSub}
      </text>
    </SkyBoard>
  );
}
