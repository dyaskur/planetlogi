import { useId, type ReactNode } from "react";

const INK = "#0B1026";

/** Ground line of the beacons. The jumps run along it. */
export const TRACK_Y = 392;
/** Height of the lamp above the ground line. */
const LAMP = 62;

/** Signal beacon on (x, TRACK_Y). Its lamp shows `label`. `glow` runs from 0 (dark) to 1 (lit). */
export function Beacon({ x, label, glow, asking = false }: { x: number; label: string | null; glow: number; asking?: boolean }) {
  const uid = useId().replace(/:/g, "");
  const lit = glow > 0.5;
  return (
    <g data-testid="beacon" data-lit={lit} transform={`translate(${x} ${TRACK_Y})`}>
      <defs>
        <radialGradient id={`${uid}halo`}>
          <stop offset="0.35" stopColor="#FDE68A" stopOpacity="0.75" />
          <stop offset="1" stopColor="#FDE68A" stopOpacity="0" />
        </radialGradient>
      </defs>
      {glow > 0 ? <circle cy={-LAMP} r="42" fill={`url(#${uid}halo)`} opacity={glow} /> : null}
      <path d="M-5 0 L-3.5 -40 H3.5 L5 0 Z" fill="#CBD5E1" stroke={INK} strokeWidth="1.5" />
      <rect x="-11" y="-6" width="22" height="8" rx="3" fill="#94A3B8" stroke={INK} strokeWidth="1.5" />
      <circle cy={-LAMP} r="22" fill={lit ? "#FDE047" : "#1E293B"} stroke={asking ? "#F472B6" : lit ? "#FFFFFF" : "#94A3B8"} strokeWidth="3.5" strokeDasharray={asking ? "6 5" : undefined} />
      {label ? (
        <text y={-LAMP + 8} textAnchor="middle" fontSize={label.length > 1 ? 23 : 25} fontWeight="800" fill={lit ? INK : "#F9A8D4"}>
          {label}
        </text>
      ) : null}
    </g>
  );
}

/** Curved jump from `from` to `to`, with a number where it lands. Jumps with enough room under them show their size. */
export function Jump({ from, to, y = TRACK_Y, size, land, state }: { from: number; to: number; y?: number; size: string; land?: string; state: "right" | "trying" | "open" }) {
  const color = state === "right" ? "#34D399" : "#FDE047";
  const mid = (from + to) / 2;
  const wide = to - from >= 36;
  const path = `M${from} ${y} Q${mid} ${y - (wide ? 46 : 34)} ${to} ${y}`;
  return (
    <g data-testid="jump" data-state={state}>
      <path d={path} fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <path d={path} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={state === "open" ? "5 6" : undefined} />
      {wide ? (
        <text x={mid} y={y - 4} textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF" stroke={INK} strokeWidth="3.5" paintOrder="stroke" strokeLinejoin="round">
          {size}
        </text>
      ) : null}
      {land ? (
        <g transform={`translate(${to} ${y + 23})`}>
          <rect x="-15" y="-12" width="30" height="24" rx="8" fill={color} stroke={INK} strokeWidth="2" />
          <text y="6" textAnchor="middle" fontSize="16" fontWeight="800" fill={INK}>
            {land}
          </text>
        </g>
      ) : null}
    </g>
  );
}

/** Ground line with one mark for every whole number. */
export function Track({ from, to, place }: { from: number; to: number; place: (value: number) => number }) {
  return (
    <g>
      <path d={`M${place(from)} ${TRACK_Y} H${place(to)}`} stroke="#C7D2FE" strokeWidth="4" strokeLinecap="round" />
      {Array.from({ length: to - from + 1 }, (_, i) => (
        <path key={i} d={`M${place(from + i)} ${TRACK_Y - 5} v10`} stroke="#C7D2FE" strokeWidth="2.5" strokeLinecap="round" />
      ))}
    </g>
  );
}

/** Supply ship on its legs at (0, 0), about 120 tall. `door` opens from 0 to 1. */
export function SupplyShip({ door, flame, wall }: { door: number; flame: number; wall: number }) {
  return (
    <g>
      {flame > 0 ? (
        <g opacity={flame}>
          {[-30, 30].map((x) => (
            <path key={x} d={`M${x - 9} -16 Q${x} ${18 + Math.sin(wall * 30 + x) * 6} ${x + 9} -16 Z`} fill="#FDBA74" />
          ))}
        </g>
      ) : null}
      <path d="M-44 -18 L-58 0 M44 -18 L58 0 M-66 0 H-50 M50 0 H66" stroke="#94A3B8" strokeWidth="6" strokeLinecap="round" />
      <path d="M-68 -38 Q-66 -84 -30 -104 Q0 -118 30 -104 Q66 -84 68 -38 Q68 -14 44 -14 H-44 Q-68 -14 -68 -38 Z" fill="#E2E8F0" stroke="#475569" strokeWidth="3.5" />
      <path d="M-67 -50 H67" stroke="#22D3EE" strokeWidth="8" />
      <rect x="-19" y="-66" width="38" height="52" rx="8" fill={door > 0 ? "#FDE68A" : "#1E293B"} />
      <g data-testid="ship-door" data-open={door > 0.5}>
        <rect x={-19 - 17 * door} y="-66" width="19" height="52" rx="6" fill="#64748B" stroke="#334155" strokeWidth="2" />
        <rect x={17 * door} y="-66" width="19" height="52" rx="6" fill="#64748B" stroke="#334155" strokeWidth="2" />
      </g>
      {[-38, 38].map((x) => (
        <circle key={x} cx={x} cy="-76" r="9" fill="#BAE6FD" stroke="#475569" strokeWidth="2.5" />
      ))}
      <circle cy="-90" r="10" fill="#BAE6FD" stroke="#475569" strokeWidth="2.5" />
    </g>
  );
}

/** One key of the door code. */
export function CodeTile({ x, y, text, kind }: { x: number; y: number; text: string; kind: "given" | "missing" | "found" }) {
  return (
    <g data-testid="code-tile" transform={`translate(${x} ${y})`}>
      <rect x="-27" y="-29" width="54" height="58" rx="12" fill={kind === "given" ? "#F8FAFC" : kind === "found" ? "#34D399" : INK} stroke={kind === "missing" ? "#F472B6" : "#818CF8"} strokeWidth="3.5" strokeDasharray={kind === "missing" ? "7 5" : undefined} />
      <text y="10.5" textAnchor="middle" fontSize="30" fontWeight="800" fill={kind === "missing" ? "#F9A8D4" : INK}>
        {text}
      </text>
    </g>
  );
}

/** Dark card at the top of the stage. */
export function PatternBoard({ opacity, children }: { opacity: number; children: ReactNode }) {
  return (
    <g transform="translate(200 62)" opacity={opacity}>
      <rect x="-184" y="-54" width="368" height="108" rx="18" fill={INK} fillOpacity="0.95" stroke="#818CF8" strokeWidth="3" />
      {children}
    </g>
  );
}

/** Houses on one side of a street. Their numbers go up by two. */
export function HouseRow({ k }: { k: (i: number) => number }) {
  return [1, 3, 5, 7].map((number, i) => (
    <g key={number} transform={`translate(${i * 84 - 126} 34)`}>
      <path d="M-25 0 V-36 L0 -58 L25 -36 V0 Z" fill={["#F472B6", "#38BDF8", "#A3E635", "#FB923C"][i]} stroke="#FFFFFF" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="-15" y="-35" width="30" height="24" rx="6" fill="#FFFFFF" />
      <text y="-16.5" textAnchor="middle" fontSize="20" fontWeight="800" fill={INK}>
        {number}
      </text>
      {i > 0 ? (
        <text x="-42" y="-24" textAnchor="middle" fontSize="17" fontWeight="800" fill="#FDE047" opacity={k(i)}>
          +2
        </text>
      ) : null}
    </g>
  ));
}
