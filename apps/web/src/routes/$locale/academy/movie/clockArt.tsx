import type { ReactNode } from "react";
import { onDial, type Hand } from "./clockMath";
import { noise } from "./props";

export const HAND_COLORS: Record<Hand, string> = { short: "#DB2777", long: "#4338CA" };
/** Length of each hand, as a part of the dial radius. */
export const HAND_LENGTH: Record<Hand, number> = { short: 0.43, long: 0.64 };

/** Where the tip of a hand is. `place` counts the numbers on the dial, so 6.5 is halfway from 6 to 7. */
export const handTip = (hand: Hand, place: number, r: number) => onDial(place * 5, r * HAND_LENGTH[hand]);

/**
 * Round clock with its centre on (0, 0). Both hands are placed by number, so a scene can also show a broken clock
 * whose hands do not fit together. Without `short`, the short hand is not drawn at all.
 */
export function ClockFace({
  r,
  short,
  long,
  frame = "#F59E0B",
  face = 1,
  pulse,
  lit = [],
  label,
  behind,
  between,
}: {
  r: number;
  short?: number;
  long: number;
  frame?: string;
  /** How solid the dial is. Less than 1 shows what is `behind` it. */
  face?: number;
  /** Makes one hand bigger, from 0 to 1. */
  pulse?: { hand: Hand; k: number };
  /** Numbers to point out. */
  lit?: readonly number[];
  label: string;
  behind?: ReactNode;
  /** Drawn over the short hand and under the long hand. */
  between?: ReactNode;
}) {
  const grow = (hand: Hand) => 1 + (pulse?.hand === hand ? 0.16 * pulse.k : 0);
  const hand = (which: Hand, place: number, width: number) => {
    const k = grow(which);
    const tip = handTip(which, place, r * k);
    return <line data-testid={`${which}-hand`} data-place={Number(place.toFixed(2))} x1="0" y1="0" x2={tip.x} y2={tip.y} stroke={HAND_COLORS[which]} strokeWidth={width * r * k} strokeLinecap="round" />;
  };
  return (
    <g role="img" aria-label={label}>
      <circle r={r * 1.09} fill={frame} />
      <circle r={r} fill="#DDE6F7" />
      {behind}
      <circle r={r} fill="#FFFDF5" opacity={face} />
      {Array.from({ length: 12 }, (_, i) => {
        const a = onDial(i * 5, r * 0.97);
        const b = onDial(i * 5, r * 0.89);
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#334155" strokeWidth={r * 0.028} />;
      })}
      {Array.from({ length: 12 }, (_, i) => {
        const n = i + 1;
        const p = onDial(n * 5, r * 0.76);
        const on = lit.includes(n);
        return (
          <g key={n}>
            {on ? <circle cx={p.x} cy={p.y} r={r * 0.15} fill="#FDE047" stroke="#B45309" strokeWidth={r * 0.02} /> : null}
            <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={r * (on ? 0.21 : 0.19)} fontWeight="800" fill="#1E293B">
              {n}
            </text>
          </g>
        );
      })}
      {short === undefined ? null : hand("short", short, 0.095)}
      {between}
      {hand("long", long, 0.06)}
      <circle r={r * 0.075} fill="#1E293B" />
    </g>
  );
}

/** Cloud that covers the short hand, wherever it is from one number to the next. `k` is how much has come out. */
export function SteamPuff({ from, r, k, wall, calm }: { from: number; r: number; k: number; wall: number; calm: boolean }) {
  if (k <= 0) return null;
  const puffs = [0.02, 0.22, 0.38, 0.5].flatMap((part, row) =>
    [-0.35, 0.2, 0.5, 0.8, 1.35].map((over, col) => ({ key: `${row}-${col}`, ...onDial((from + over) * 5, r * part), size: r * (0.13 + 0.05 * noise(row * 5 + col, 2)) }))
  );
  return (
    <g data-testid="steam" opacity={k} pointerEvents="none">
      {puffs.map(({ key, x, y, size }, i) => (
        <circle key={key} cx={x} cy={y + (calm ? 0 : Math.sin(wall * 2 + i) * 1.2)} r={size} fill={i % 3 === 0 ? "#CBD5E1" : "#E2E8F0"} />
      ))}
    </g>
  );
}

function Gear({ x, y, r, teeth, turn, color }: { x: number; y: number; r: number; teeth: number; turn: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      {Array.from({ length: teeth }, (_, i) => (
        <rect key={i} x={-r * 0.1} y={-r * 1.16} width={r * 0.2} height={r * 0.3} rx={r * 0.04} fill={color} transform={`rotate(${(i * 360) / teeth})`} />
      ))}
      <circle r={r} fill={color} />
      <circle r={r * 0.62} fill="#DDE6F7" />
      <path d={`M${-r * 0.7} 0 H${r * 0.7} M0 ${-r * 0.7} V${r * 0.7}`} stroke={color} strokeWidth={r * 0.18} />
      <circle r={r * 0.2} fill={color} />
    </g>
  );
}

/** Wheels behind the dial. `turn` is how far the big one has turned, in degrees. */
export function ClockGears({ r, turn }: { r: number; turn: number }) {
  return (
    <g data-testid="gears">
      <Gear x={-r * 0.24} y={r * 0.12} r={r * 0.44} teeth={16} turn={turn} color="#FBBF24" />
      <Gear x={r * 0.42} y={-r * 0.24} r={r * 0.26} teeth={10} turn={-turn * 1.6 + 9} color="#22D3EE" />
      <Gear x={r * 0.4} y={r * 0.48} r={r * 0.24} teeth={8} turn={-turn * 2} color="#F472B6" />
    </g>
  );
}

/** Stand for a big clock, from under the dial down to `ground`. */
export function ClockTower({ y, ground }: { y: number; ground: number }) {
  return (
    <g>
      <ellipse cx="0" cy={ground + 17} rx="62" ry="10" fill="#0B1026" opacity="0.35" />
      <path d={`M-30 ${y} H30 L40 ${ground + 8} H-40 Z`} fill="#4338CA" stroke="#818CF8" strokeWidth="2.5" />
      <rect x="-50" y={ground + 4} width="100" height="14" rx="6" fill="#6366F1" />
    </g>
  );
}

/** Springs that jump out of a broken clock. */
export function LooseSprings({ r, k, wall, calm }: { r: number; k: number; wall: number; calm: boolean }) {
  if (k <= 0) return null;
  const shake = calm ? 0 : Math.sin(wall * 9) * 4;
  return (
    <g fill="none" stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
      {[50, 8].map((minute, i) => {
        const p = onDial(minute, r * 1.06);
        return <path key={minute} d="M0 0 l8 -7 -15 -5 15 -5 -15 -5 15 -5 -8 -6" transform={`translate(${p.x} ${p.y}) rotate(${minute * 6 + (i === 0 ? shake : -shake)}) scale(${k})`} />;
      })}
    </g>
  );
}

/** The station on the moon: a dome that carries its own clock. (0, 0) is the middle of the dial. */
export function MoonStation({ ground, r }: { ground: number; r: number }) {
  const wide = r * 1.28;
  return (
    <g>
      <ellipse cx="0" cy={ground + 12} rx={wide + 14} ry="12" fill="#0B1026" opacity="0.35" />
      <path d={`M${-wide} ${ground + 10} V0 A${wide} ${wide} 0 0 1 ${wide} 0 V${ground + 10} Z`} fill="#CBD5E1" stroke="#F8FAFC" strokeWidth="3" />
      <path d={`M${-wide} ${ground - 8} H${wide} V${ground + 10} H${-wide} Z`} fill="#64748B" />
      {[-0.95, 0.95].map((side) => (
        <circle key={side} cx={side * r} cy={ground - 32} r="9" fill="#FDE68A" stroke="#475569" strokeWidth="3" />
      ))}
      <path d={`M0 ${-wide} V${-wide - 20}`} stroke="#F8FAFC" strokeWidth="4" />
      <circle cx="0" cy={-wide - 23} r="6" fill="#F472B6" />
    </g>
  );
}
