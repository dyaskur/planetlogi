import type { ReactNode } from "react";
import { BigText, StarRock } from "./props";

export type Point = readonly [x: number, y: number];

/** Room for a finger around each thing to count. It is 45 px wide on a phone held sideways (300 px high). */
export const MARK_R = 33;
const INK = "#0B1026";
const GOLD = "#FBBF24";

/** Where the stars land. The order jumps around, so counting along a row is not the same as Ali's count. */
export const MUDDLE: readonly Point[] = [[150, 348], [214, 308], [284, 347], [182, 407], [86, 314], [250, 407], [342, 312], [112, 407]];
/** The same stars after the wind: much farther apart. */
export const SPREAD: readonly Point[] = [[104, 406], [160, 318], [268, 314], [212, 404], [36, 322], [318, 406], [366, 324], [38, 402]];
export const ORB_PLACES: readonly Point[] = [[60, 318], [126, 348], [196, 312], [262, 348], [332, 316], [92, 407], [160, 407], [228, 407], [296, 407], [362, 384]];

export function LaunchPad({ X }: { X: (x: number) => number }) {
  const rx = X(396) - 200;
  return (
    <g>
      <ellipse cx="200" cy="368" rx={rx} ry="76" fill="#1B1557" />
      <ellipse cx="200" cy="362" rx={rx} ry="76" fill="#3A2F96" stroke="#A5B4FC" strokeWidth="3" />
      <ellipse cx="200" cy="362" rx={rx - 14} ry="66" fill="none" stroke="#A5B4FC" strokeOpacity="0.45" strokeWidth="2.5" strokeDasharray="12 10" />
    </g>
  );
}

/** A ring and a number, for something that is counted. */
function Counted({ number }: { number: number }) {
  return (
    <g data-testid="number">
      <circle r="27" fill="none" stroke="#FFFFFF" strokeWidth="3" />
      <text y="9" textAnchor="middle" fontSize={number > 9 ? 23 : 26} fontWeight="800" fill={INK}>
        {number}
      </text>
    </g>
  );
}

/** One star rock. `dots` are left by Ali's glove, `number` by counting. */
export function Star({ tone, dots, number, picked = false }: { tone: number; dots: number; number: number; picked?: boolean }) {
  return (
    <g>
      {picked ? <circle r="29" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="8 5" /> : null}
      <StarRock x={0} y={0} r={24} spin={(tone * 37) % 50} tone={tone} />
      {/* Two dots sit at an angle, so they don't look like eyes. */}
      {(dots === 2 ? [-6, 6] : dots === 1 ? [0] : []).map((d) => (
        <circle key={d} data-testid="dot" cx={d} cy={1 + d} r="5.5" fill={INK} stroke="#FFFFFF" strokeWidth="1.5" />
      ))}
      {number > 0 ? <Counted number={number} /> : null}
    </g>
  );
}

export function Orb({ mark }: { mark: number | "tick" }) {
  return (
    <g>
      <circle r="21" fill="#22D3EE" stroke="#CFFAFE" strokeWidth="3" />
      <ellipse cx="-8" cy="-10" rx="6" ry="3.5" fill="#FFFFFF" opacity="0.7" transform="rotate(-35 -8 -10)" />
      {mark === 0 ? <path d="M3 -13 L-8 3 H-1 L-3 13 L8 -3 H1 Z" fill={INK} /> : null}
      {mark === "tick" ? (
        <g>
          <circle r="27" fill="none" stroke="#FFFFFF" strokeWidth="3" />
          <circle r="14.5" fill={INK} />
          <path d="M-7 0 L-2 6 L8 -6" fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : null}
      {typeof mark === "number" && mark > 0 ? <Counted number={mark} /> : null}
    </g>
  );
}

export function Apple({ number }: { number: number }) {
  return (
    <g>
      <path d="M0 -18 Q1 -25 6 -28" fill="none" stroke="#92400E" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M4 -21 Q12 -30 20 -23 Q13 -16 4 -21 Z" fill="#34D399" />
      <path d="M0 -15 C-10 -23 -25 -15 -23 2 C-21 17 -9 24 0 19 C9 24 21 17 23 2 C25 -15 10 -23 0 -15 Z" fill="#EF4444" stroke="#FECACA" strokeWidth="2" />
      <BigText x={0} y={2} size={27}>
        {number}
      </BigText>
    </g>
  );
}

/** What is on board, seen through the rocket's window. Drawn in the rocket's own coordinates. */
export function Landed({ stars, orbs, lit }: { stars: number; orbs: number; lit: number }) {
  return (
    <g>
      {lit > 0 ? (
        <g opacity={lit}>
          <rect x="-51" y="-172" width="102" height="120" rx="12" fill="#4F46E5" />
          {[-74, 74].map((x) => (
            <g key={x}>
              <circle cx={x} cy="-32" r="17" fill="#FDE68A" opacity="0.4" />
              <circle cx={x} cy="-32" r="8" fill="#FDE047" stroke="#FFFFFF" strokeWidth="2" />
            </g>
          ))}
        </g>
      ) : null}
      {Array.from({ length: stars }, (_, i) => (
        <StarRock key={i} x={-36 + (i % 4) * 24} y={-154 + Math.floor(i / 4) * 25} r={11} spin={i * 20} tone={i} />
      ))}
      {Array.from({ length: orbs }, (_, i) => (
        <circle key={i} cx={-38 + (i % 5) * 19} cy={-96 + Math.floor(i / 5) * 21} r="7.5" fill="#22D3EE" stroke="#CFFAFE" strokeWidth="2" />
      ))}
    </g>
  );
}

/** Three things with their numbers, and then the last number again as the total. */
export function CountBoard({ opacity, total, children }: { opacity: number; total: number; children: ReactNode }) {
  return (
    <g transform={`translate(200 ${58 - (1 - opacity) * 20})`} opacity={opacity}>
      <rect x="-160" y="-42" width="320" height="84" rx="18" fill={INK} stroke={GOLD} strokeWidth="3.5" />
      {children}
      {total > 0 ? (
        <g>
          <path d="M50 0 H78 M70 -8 L79 0 L70 8" fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <BigText x={118} y={1} size={54 * total} color={GOLD}>
            3
          </BigText>
        </g>
      ) : null}
    </g>
  );
}
