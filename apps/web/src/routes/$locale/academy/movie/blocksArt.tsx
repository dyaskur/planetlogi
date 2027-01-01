import { BigText } from "./props";

export const INK = "#0B1026";
/** Height of a measuring block. Its width is one unit, so it comes from the scene. */
export const BLOCK_H = 24;

/** One measuring block with its left edge on `x` and its middle on `y`. */
export function Block({ x, y, unit, text, tone = 0, opacity = 1 }: { x: number; y: number; unit: number; text?: string | number; tone?: number; opacity?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} opacity={opacity} data-testid="block">
      <rect x="0.8" y={-BLOCK_H / 2} width={unit - 1.6} height={BLOCK_H} rx="4" fill={tone % 2 === 0 ? "#FDE047" : "#FBBF24"} stroke="#92400E" strokeWidth="1.8" />
      <rect x="4" y={-BLOCK_H / 2 + 3} width={unit - 8} height="3.5" rx="1.7" fill="#FFFBEB" opacity="0.8" />
      {text === undefined ? null : (
        <text x={unit / 2} y="2" textAnchor="middle" dominantBaseline="central" fontSize="14.5" fontWeight="800" fill={INK}>
          {text}
        </text>
      )}
    </g>
  );
}

/** Red stripes over an empty part of the row. */
export function GapMark({ x, y, width }: { x: number; y: number; width: number }) {
  return (
    <g data-testid="gap" transform={`translate(${x} ${y})`} pointerEvents="none">
      <rect x="0" y={-BLOCK_H / 2 - 3} width={width} height={BLOCK_H + 6} rx="3" fill="#FB7185" fillOpacity="0.35" stroke="#FB7185" strokeWidth="2.5" strokeDasharray="4 3" />
      <BigText x={width / 2} y={-BLOCK_H / 2 - 13} size={17} color="#FECDD3">
        !
      </BigText>
    </g>
  );
}

/** Line for the blocks under a toy, with a flag where measuring starts. */
export function MeasureLine({ x, y, width }: { x: number; y: number; width: number }) {
  return (
    <g>
      <path d={`M${x} ${y + BLOCK_H / 2 + 3} H${x + width}`} stroke="#818CF8" strokeWidth="3" strokeLinecap="round" />
      <path d={`M${x} ${y - 46} V${y + BLOCK_H / 2 + 8}`} stroke="#34D399" strokeWidth="2.5" strokeDasharray="5 4" />
    </g>
  );
}

type Paint = { body: string; dark: string; panel: string };
export const ZIP: Paint = { body: "#FB923C", dark: "#C2410C", panel: "#38BDF8" };
export const ZAP: Paint = { body: "#2DD4BF", dark: "#0F766E", panel: "#A78BFA" };

/** Toy satellite from `0` to `width`, with its middle on y = 0. Both of its ends are flat, so they are easy to measure from. */
export function ToySatellite({ width, paint, name, happy = false, blink = 1 }: { width: number; paint: Paint; name: string; happy?: boolean; blink?: number }) {
  const mid = width / 2;
  const panel = Math.min(46, width * 0.24);
  return (
    <g>
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${mid + side * (width * 0.27)} 0)`}>
          <rect x={-panel / 2} y="-25" width={panel} height="50" rx="4" fill={paint.panel} stroke={INK} strokeWidth="2" />
          <path d={`M${-panel / 2} -12.5 H${panel / 2} M${-panel / 2} 12.5 H${panel / 2} M0 -25 V25`} stroke={INK} strokeWidth="1.5" opacity="0.55" />
        </g>
      ))}
      <rect x="6" y="-13" width={width - 12} height="26" rx="8" fill={paint.body} stroke={paint.dark} strokeWidth="2.5" />
      <rect x="0.8" y="-16" width="9" height="32" rx="2" fill={paint.dark} />
      <rect x={width - 9.8} y="-16" width="9" height="32" rx="2" fill={paint.dark} />
      <path d={`M${mid} -13 V-27`} stroke="#E2E8F0" strokeWidth="2.5" />
      <circle cx={mid} cy="-29" r="4" fill="#FDE047" />
      <rect x={mid - 27} y="-16" width="54" height="32" rx="11" fill={INK} stroke="#E2E8F0" strokeWidth="2" />
      <g fill="none" stroke="#67E8F9" strokeWidth="3.2" strokeLinecap="round" transform={`translate(${mid} -5) scale(1 ${blink})`}>
        {happy ? <path d="M-13 2 q4 -6 8 0 M5 2 q4 -6 8 0" /> : <path d="M-9 -2 V2 M9 -2 V2" />}
      </g>
      <text x={mid} y="10" textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">
        {name}
      </text>
    </g>
  );
}

/** Toy rocket lying on its side, from the end of its engine on `0` to its tip on `width`. */
export function ToyRocket({ width, color, dark }: { width: number; color: string; dark: string }) {
  return (
    <g>
      <path d="M16 -8 L6 -24 H30 L38 -8 Z M16 8 L6 24 H30 L38 8 Z" fill={dark} />
      <path d={`M10 -14 H${width - 34} Q${width - 10} -12 ${width - 1} 0 Q${width - 10} 12 ${width - 34} 14 H10 Z`} fill={color} stroke={dark} strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="0.8" y="-10" width="11" height="20" rx="2" fill="#64748B" />
      {Array.from({ length: Math.max(1, Math.floor((width - 70) / 32)) }, (_, i) => (
        <circle key={i} cx={42 + i * 32} cy="0" r="6.5" fill={INK} stroke="#E2E8F0" strokeWidth="2.5" />
      ))}
    </g>
  );
}

/** Small lifter that holds the next block under the row. */
export function Lifter({ x, y, ground }: { x: number; y: number; ground: number }) {
  return (
    <g data-testid="lifter">
      <rect x={x - 5} y={y + BLOCK_H / 2 + 6} width="10" height={Math.max(0, ground - y - BLOCK_H / 2 - 8)} fill="#94A3B8" />
      <rect x={x - 13} y={y + BLOCK_H / 2 + 1} width="26" height="7" rx="3" fill="#E2E8F0" />
      <rect x={x - 22} y={ground - 8} width="44" height="15" rx="6" fill="#6366F1" stroke="#C7D2FE" strokeWidth="2" />
      {[-12, 12].map((side) => (
        <circle key={side} cx={x + side} cy={ground + 8} r="6" fill={INK} stroke="#C7D2FE" strokeWidth="2.5" />
      ))}
    </g>
  );
}

/** Ruler with numbered centimetres, from `0` to `cm * unit`. */
export function Ruler({ cm, unit, label }: { cm: number; unit: number; label: string }) {
  return (
    <g>
      <rect x="-8" y="-24" width={cm * unit + 16} height="48" rx="6" fill="#FDE68A" stroke="#B45309" strokeWidth="2.5" />
      {Array.from({ length: cm + 1 }, (_, i) => (
        <g key={i}>
          <path d={`M${i * unit} -23 V-8`} stroke="#78350F" strokeWidth="2.5" />
          <text x={i * unit} y="4" textAnchor="middle" fontSize="13" fontWeight="800" fill="#78350F">
            {i}
          </text>
        </g>
      ))}
      <text x={(cm * unit) / 2} y="19" textAnchor="middle" fontSize="12" fontWeight="800" fill="#B45309">
        {label}
      </text>
    </g>
  );
}

/** Bracket under the part that sticks out. */
export function ExtraBracket({ x, y, width, text, k = 1 }: { x: number; y: number; width: number; text: string; k?: number }) {
  return (
    <g data-testid="extra" opacity={k}>
      <path d={`M${x + 2} ${y} V${y + 8} H${x + width - 2} V${y}`} fill="none" stroke="#F472B6" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x + width / 2} cy={y + 22} r="14" fill={INK} stroke="#F472B6" strokeWidth="3" />
      <text x={x + width / 2} y={y + 23} textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight="800" fill="#FFFFFF">
        {text}
      </text>
    </g>
  );
}
