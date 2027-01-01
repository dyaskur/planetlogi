import type { ReactNode } from "react";
import { BigText } from "./props";

const INK = "#0B1026";
const GOLD = "#FBBF24";

/** Width of one place in the rack. It is 45 px on a phone held sideways (300 px high). */
export const SLOT = 66;
const LABEL = 62;
export const RACK_Y = 380;
/** Centre of each place in a rack with `n` places, and of the number next to them. */
export const slotX = (n: number, i: number) => 200 - (n * SLOT + LABEL) / 2 + (i + 0.5) * SLOT;
const labelX = (n: number) => 200 + (n * SLOT + LABEL) / 2 - LABEL / 2;

export function Pod() {
  return (
    <g>
      <rect x="-9" y="-40" width="18" height="10" rx="3" fill="#94A3B8" />
      <rect x="-18" y="-32" width="36" height="66" rx="14" fill="#34D399" stroke="#D1FAE5" strokeWidth="3" />
      <path d="M4 -16 L-9 4 H-1 L-4 20 L9 -2 H1 Z" fill={INK} />
      <path d="M-11 -18 V12" stroke="#FFFFFF" strokeOpacity="0.6" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

export const EmptyPlace = () => <rect x="-20" y="-38" width="40" height="76" rx="15" fill="#1E2A52" stroke="#94A3C8" strokeWidth="2.5" strokeDasharray="7 6" />;

/** The fuel rack with its number. `children` are the places. */
export function Rack({ n, label, children }: { n: number; label: string; children: ReactNode }) {
  const half = (n * SLOT + LABEL) / 2;
  return (
    <g>
      <rect x={200 - half - 3} y={RACK_Y - 54} width={2 * half + 6} height="108" rx="18" fill={INK} stroke="#A5B4FC" strokeWidth="3" />
      <g data-testid="rack-number">
        <circle cx={labelX(n)} cy={RACK_Y} r="23" fill="#312E81" stroke={GOLD} strokeWidth="3" />
        <text x={labelX(n)} y={RACK_Y + 10} textAnchor="middle" fontSize="29" fontWeight="800" fill={GOLD}>
          {label}
        </text>
      </g>
      {children}
    </g>
  );
}

/** A small rack for the answer buttons and the board, centred on (0, 0). Each place is 24 wide. */
export function MiniRack({ n, left }: { n: number; left: number }) {
  return (
    <g>
      <rect x={-n * 12 - 5} y="-25" width={n * 24 + 10} height="50" rx="9" fill={INK} stroke="#A5B4FC" strokeWidth="2.5" />
      {Array.from({ length: n }, (_, i) => (
        <g key={i} transform={`translate(${(i - (n - 1) / 2) * 24} 0) scale(.5)`}>
          {i < left ? <Pod /> : <EmptyPlace />}
        </g>
      ))}
    </g>
  );
}

/** Ali's rover with the box on its back. Its wheels stand on (0, 0). */
export function Rover() {
  return (
    <g>
      <rect x="-15" y="-37" width="27" height="17" rx="3" fill="#B45309" stroke="#FDE68A" strokeWidth="2" />
      <path d="M-22 -20 H14 L22 -12 V-6 H-22 Z" fill="#F4F7FF" stroke="#6366F1" strokeWidth="2.5" strokeLinejoin="round" />
      {[-13, 13].map((x) => (
        <circle key={x} cx={x} cy="-6" r="6.5" fill="#1E293B" stroke="#CBD5E1" strokeWidth="2.5" />
      ))}
    </g>
  );
}

/** A flag on a hill. It gets a tick when the rover is over the hill. */
export function HillFlag({ done }: { done: boolean }) {
  return (
    <g>
      <path d="M0 0 V-34" stroke="#F4F7FF" strokeWidth="3" strokeLinecap="round" />
      <path d="M1 -35 H25 V-17 H1 Z" fill={done ? "#34D399" : "#FB923C"} stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
      {done ? <path d="M7 -26 L11 -21.5 L19 -31" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </g>
  );
}

export const CRATE = { x: 165, y: 378, w: 306, h: 100 };
export const orbPlace = (n: number, i: number) => ({ x: CRATE.x + (i - (n - 1) / 2) * 41, y: CRATE.y + 6 });

/** The box. `shut` slides the door down over what is inside. */
export function Crate({ shut, sign, children }: { shut: number; sign: string; children?: ReactNode }) {
  const { x, y, w, h } = CRATE;
  const inner = h - 16;
  return (
    <g>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx="12" fill="#B45309" stroke="#FDE68A" strokeWidth="3" />
      <rect x={x - w / 2 + 8} y={y - inner / 2} width={w - 16} height={inner} rx="7" fill={INK} />
      {children}
      {shut > 0 ? <rect data-testid="door" x={x - w / 2 + 8} y={y - inner / 2} width={w - 16} height={inner * shut} rx="7" fill="#F59E0B" stroke="#FDE68A" strokeWidth="2.5" /> : null}
      {shut >= 1 && sign ? (
        <BigText x={x} y={y} size={50}>
          {sign}
        </BigText>
      ) : null}
    </g>
  );
}

/** A board over the scene, centred on (0, 0). */
export function Board({ opacity, children }: { opacity: number; children: ReactNode }) {
  return opacity > 0 ? (
    <g transform={`translate(200 ${62 - (1 - opacity) * 20})`} opacity={opacity}>
      <rect x="-175" y="-48" width="350" height="96" rx="18" fill={INK} stroke={GOLD} strokeWidth="3.5" />
      {children}
    </g>
  ) : null;
}

/** The numbers 0 to 5 in a row. `on` is the one Ali says. */
export function NumberRow({ on }: { on: number | null }) {
  return [0, 1, 2, 3, 4, 5].map((n) => (
    <g key={n} transform={`translate(${(n - 2.5) * 55} 0)`}>
      <rect x="-24" y="-26" width="48" height="52" rx="12" fill={n === on ? GOLD : "#312E81"} stroke={n === on ? "#FFFFFF" : "#A5B4FC"} strokeWidth={n === on ? 4 : 2} />
      <text y="11" textAnchor="middle" fontSize="31" fontWeight="800" fill={n === on ? INK : "#FFFFFF"}>
        {n}
      </text>
    </g>
  ));
}

/** An empty plate with a few crumbs, and a score of zero. */
export function RealZeros() {
  return (
    <g>
      <g transform="translate(-118 4)">
        <ellipse rx="42" ry="26" fill="#F4F7FF" stroke="#CBD5E1" strokeWidth="3" />
        <ellipse rx="27" ry="15" fill="#E2E8F0" />
        {[[-9, 3], [4, -4], [11, 5]].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="2.2" fill="#B45309" />
        ))}
      </g>
      <BigText x={-48} y={2} size={44} color={GOLD}>
        0
      </BigText>
      <path d="M0 -32 V32" stroke="#A5B4FC" strokeWidth="2" strokeDasharray="6 6" />
      <g transform="translate(88 0)">
        <rect x="-58" y="-32" width="116" height="64" rx="10" fill="#14532D" stroke="#F4F7FF" strokeWidth="3" />
        <path d="M-32 -15 l4.4 9 9.9 1.4 -7.2 7 1.7 9.8 -8.8 -4.6 -8.8 4.6 1.7 -9.8 -7.2 -7 9.9 -1.4 Z" fill={GOLD} />
        <BigText x={22} y={2} size={44} color={GOLD}>
          0
        </BigText>
      </g>
    </g>
  );
}
