import type { ReactNode } from "react";
import { INK_COLOR } from "./coinMath";

const METAL: Record<number, { face: string; rim: string; r: number; dots: number }> = {
  10: { face: "#FCD34D", rim: "#B45309", r: 23, dots: 12 },
  5: { face: "#CBD5E1", rim: "#475569", r: 20, dots: 8 },
  1: { face: "#FDBA74", rim: "#9A3412", r: 17, dots: 5 },
};
const OTHER = METAL[10]!;

/** Orbit coin with its value on it, centred on (0, 0). Coins that are worth more are bigger and have more dots on the rim. */
export function Coin({ value, r, text = String(value) }: { value: number; r?: number; text?: string }) {
  const metal = METAL[value] ?? OTHER;
  const size = r ?? metal.r;
  return (
    <g data-testid="coin" data-value={value}>
      <circle r={size} fill={metal.rim} />
      <circle r={size * 0.9} fill={metal.face} />
      {Array.from({ length: metal.dots }, (_, i) => {
        const angle = (i * 2 * Math.PI) / metal.dots;
        return <circle key={i} cx={Math.sin(angle) * size * 0.78} cy={-Math.cos(angle) * size * 0.78} r={size * 0.055} fill={metal.rim} />;
      })}
      <text y={size * 0.04} textAnchor="middle" dominantBaseline="central" fontSize={size * (text.length > 3 ? 0.58 : text.length > 2 ? 0.7 : 0.95)} fontWeight="800" fill={INK_COLOR}>
        {text}
      </text>
    </g>
  );
}

/** Coins next to each other for a button. */
export function CoinIcons({ value, count, dim = false }: { value: number; count: number; dim?: boolean }) {
  const r = 9;
  const perRow = count > 4 ? Math.ceil(count / 2) : count;
  const rows = Math.ceil(count / perRow);
  return (
    <svg viewBox={`0 0 ${perRow * 20} ${rows * 20}`} className={`h-auto max-w-full ${dim ? "opacity-50" : ""}`} style={{ width: perRow * 24 }} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${10 + (i % perRow) * 20} ${10 + Math.floor(i / perRow) * 20})`}>
          <Coin value={value} r={r} />
        </g>
      ))}
    </svg>
  );
}

/** Flat tray, centred on (0, 0). */
export function Tray({ w, h, children }: { w: number; h: number; children?: ReactNode }) {
  return (
    <g>
      <rect x={-w / 2} y={-h / 2 + 5} width={w} height={h} rx="16" fill={INK_COLOR} opacity="0.4" />
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="16" fill="#312E81" stroke="#A5B4FC" strokeWidth="3" />
      {children}
    </g>
  );
}

/** Muffin with a moon on top, standing on (0, 0), about 62 tall. */
export function MoonMuffin() {
  return (
    <g>
      <path d="M-22 -30 L-16 0 H16 L22 -30 Z" fill="#F472B6" stroke="#9D174D" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-9 -29 L-6 -1 M0 -29 V-1 M9 -29 L6 -1" stroke="#9D174D" strokeWidth="2" opacity="0.55" />
      <path d="M-28 -28 C-32 -46 -14 -58 0 -56 C14 -58 32 -46 28 -28 Q14 -22 0 -27 Q-14 -22 -28 -28 Z" fill="#92400E" stroke="#451A03" strokeWidth="2.5" />
      <path d="M5 -66 A12 12 0 1 0 12 -47 A9.5 9.5 0 0 1 5 -66 Z" fill="#FDE68A" stroke="#B45309" strokeWidth="2" strokeLinejoin="round" />
      {[[-17, -38], [-7, -33], [17, -37], [9, -32]].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="2.2" fill="#67E8F9" />
      ))}
    </g>
  );
}

/** Glass of juice with a straw, standing on (0, 0), about 62 tall. */
export function CometJuice() {
  return (
    <g>
      <path d="M6 -42 L14 -66 H24" fill="none" stroke="#F472B6" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M-18 -44 L-13 0 H13 L18 -44 Z" fill="#E0F2FE" fillOpacity="0.5" stroke="#F8FAFC" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-16.5 -32 L-12 -2 H12 L16.5 -32 Z" fill="#FB923C" />
      <circle cx="-4" cy="-18" r="3" fill="#FED7AA" />
      <circle cx="5" cy="-10" r="2.4" fill="#FED7AA" />
    </g>
  );
}

/** The robot behind the counter. Its feet are never seen, so (0, 0) is where the counter hides it. */
export function CafeRobot({ happy, wall, calm }: { happy: boolean; wall: number; calm: boolean }) {
  const bob = calm ? 0 : Math.sin(wall * 2) * 2;
  const blink = !calm && wall % 3.4 < 0.12 ? 0.15 : 1;
  return (
    <g transform={`translate(0 ${bob})`}>
      <path d="M0 -104 V-120" stroke="#E2E8F0" strokeWidth="3" />
      <circle cx="0" cy="-123" r="5" fill={happy ? "#34D399" : "#FBBF24"} />
      <rect x="-27" y="-46" width="54" height="60" rx="14" fill="#94A3B8" stroke="#475569" strokeWidth="2.5" />
      <path d="M-18 -46 L0 -34 L18 -46 Z" fill="#F472B6" />
      <rect x="-36" y="-104" width="72" height="56" rx="20" fill="#E2E8F0" stroke="#64748B" strokeWidth="2.5" />
      <rect x="-27" y="-94" width="54" height="36" rx="14" fill={INK_COLOR} />
      <g fill="none" stroke="#67E8F9" strokeWidth="4" strokeLinecap="round" transform={`translate(0 -78) scale(1 ${blink})`}>
        {happy ? <path d="M-15 2 q5 -8 10 0 M5 2 q5 -8 10 0" /> : <path d="M-10 -3 V3 M10 -3 V3" />}
      </g>
      <path d="M-6 -66 q6 4 12 0" fill="none" stroke="#67E8F9" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

/** Striped roof with the name of the cafe. */
export function CafeRoof({ x, w, name }: { x: number; w: number; name: string }) {
  const stripes = 8;
  const step = w / stripes;
  return (
    <g>
      <path d={`M${x + 8} 50 V300 M${x + w - 8} 50 V300`} stroke="#6366F1" strokeWidth="8" />
      <rect x={x} y="18" width={w} height="26" rx="8" fill={INK_COLOR} stroke="#FBBF24" strokeWidth="2.5" />
      <text x={x + w / 2} y="32" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#FDE68A">
        {name}
      </text>
      {Array.from({ length: stripes }, (_, i) => (
        <path key={i} d={`M${x + i * step} 46 H${x + (i + 1) * step} V62 a${step / 2} ${step / 2.6} 0 0 1 ${-step} 0 Z`} fill={i % 2 === 0 ? "#F472B6" : "#FDF2F8"} />
      ))}
    </g>
  );
}

/** Paper price tag that hangs from its top edge on (0, 0). */
export function PriceTag({ text }: { text: string }) {
  const w = text.length * 9.6 + 24;
  return (
    <g>
      <rect x={-w / 2} y="0" width={w} height="28" rx="8" fill="#FDE047" stroke="#B45309" strokeWidth="2.5" />
      <text y="15" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill={INK_COLOR}>
        {text}
      </text>
    </g>
  );
}
