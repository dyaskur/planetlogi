import type { ReactNode } from "react";
import { BigText } from "./props";
import { Counted } from "./starCountArt";

export type Point = readonly [x: number, y: number];

/** Room for a finger around each thing to count. It is 45 px wide on a phone held sideways (300 px high). */
export const MARK_R = 33;
const INK = "#0B1026";
const GOLD = "#FBBF24";
const BARK = "#7C5436";
const TRUNK_X = 262;

/** A branch goes in a straight line from the trunk to its end. */
type Limb = { from: Point; to: Point };
const LIMBS: readonly Limb[] = [
  { from: [TRUNK_X, 190], to: [136, 164] },
  { from: [TRUNK_X, 184], to: [396, 158] },
  { from: [TRUNK_X, 272], to: [136, 250] },
  { from: [TRUNK_X, 266], to: [396, 240] },
];
/** How far the middle of a bird is above its feet. */
const PERCH = 25;
/** A bird that sits on a branch at `x`. */
const on = (limb: number, x: number): Point => {
  const { from, to } = LIMBS[limb]!;
  return [x, Math.round(from[1] + ((x - from[0]) / (to[0] - from[0])) * (to[1] - from[1]) - PERCH)];
};

/** Where the birds land in the tree. The order jumps around, so counting along a branch is not the same as Ali's count. */
export const CROWD: readonly Point[] = [on(2, 226), on(1, 296), on(3, 298), on(0, 228), on(2, 158), on(1, 364), on(3, 366), on(0, 160)];
/** The same birds after the wind: much farther apart. */
export const SPREAD: readonly Point[] = [[52, 394], on(0, 160), on(1, 364), [300, 396], [186, 396], on(3, 366), [128, 334], on(2, 190)];
export const BERRY_PLACES: readonly Point[] = [[60, 330], [126, 348], [192, 324], [262, 348], [330, 345], [92, 407], [160, 407], [228, 407], [296, 407], [366, 407]];

/** Where bird `i` rests in the leaves. */
export const leafSpot = (i: number, X: (x: number) => number) => ({ x: X(TRUNK_X) - 78 + (i % 4) * 52, y: i < 4 ? 82 : 42 });
/** The middle of the tray that hangs under a branch. */
export const TRAY = { x: 332, y: 292 };

/** The big tree with its four branches. `resting` birds look out of the leaves. */
export function BirdTree({ X, resting, wall }: { X: (x: number) => number; resting: readonly number[]; wall: number }) {
  const sway = Math.sin(wall * 0.9) * 2;
  return (
    <g>
      <ellipse cx={X(TRUNK_X)} cy="316" rx="70" ry="10" fill="#1F5F40" opacity="0.45" />
      <path d={`M${X(TRUNK_X) - 20} 60 L${X(TRUNK_X) - 24} 280 Q${X(TRUNK_X) - 30} 306 ${X(TRUNK_X) - 58} 318 Q${X(TRUNK_X)} 306 ${X(TRUNK_X) + 58} 318 Q${X(TRUNK_X) + 30} 306 ${X(TRUNK_X) + 24} 280 L${X(TRUNK_X) + 20} 60 Z`} fill={BARK} stroke="#5B3A22" strokeWidth="2.5" strokeLinejoin="round" />
      {LIMBS.map(({ from, to }) => (
        <g key={to.join()}>
          <path d={`M${X(from[0])} ${from[1] + 9} L${X(to[0])} ${to[1] + 3}`} stroke="#5B3A22" strokeWidth="13" strokeLinecap="round" />
          <path d={`M${X(from[0])} ${from[1] + 8} L${X(to[0])} ${to[1] + 2}`} stroke={BARK} strokeWidth="9" strokeLinecap="round" />
          {[-14, 0, 14].map((dx) => (
            <ellipse key={dx} cx={X(to[0]) + dx * 0.6} cy={to[1] + 2 - Math.abs(dx) * 0.5} rx="11" ry="6" fill="#3F9A4F" stroke="#2A7039" strokeWidth="1.5" transform={`rotate(${dx * 3} ${X(to[0]) + dx * 0.6} ${to[1]})`} />
          ))}
        </g>
      ))}
      <g transform={`translate(${sway} 0)`}>
        {[[-96, 66, 46], [96, 62, 48], [-54, 28, 52], [50, 24, 54], [0, 74, 54], [0, 4, 50]].map(([dx, y, r], i) => (
          <circle key={i} cx={X(TRUNK_X) + dx!} cy={y} r={r} fill={i % 2 ? "#3F9A4F" : "#358545"} />
        ))}
        {resting.map((tone) => (
          <g key={tone} transform={`translate(${leafSpot(tone, X).x} ${leafSpot(tone, X).y}) scale(.6)`}>
            <Bird tone={tone} seeds={0} number={0} />
            <ellipse cx="0" cy="24" rx="30" ry="13" fill="#4CAF5E" />
          </g>
        ))}
      </g>
    </g>
  );
}

/** A tray for food, hanging from a branch. `text` is on its sign. */
export function FoodTray({ berries, text }: { berries: number; text: string }) {
  return (
    <g>
      <path d="M-38 0 L-30 -42 M38 0 L30 -50" stroke="#D6B98C" strokeWidth="3" strokeLinecap="round" />
      {Array.from({ length: berries }, (_, i) => (
        <circle key={i} data-testid="tray-berry" cx={-28 + (i % 5) * 14} cy={-7 - Math.floor(i / 5) * 12} r="7" fill="#FB7185" stroke="#FFE4E6" strokeWidth="1.5" />
      ))}
      <rect x="-44" y="-2" width="88" height="12" rx="4" fill="#B98352" stroke="#5B3A22" strokeWidth="2.5" />
      <rect x="-23" y="6" width="46" height="25" rx="6" fill={INK} stroke={GOLD} strokeWidth="2.5" />
      <text y="24.5" textAnchor="middle" fontSize={text.length > 2 ? 15 : 18} fontWeight="800" fill={GOLD}>
        {text}
      </text>
    </g>
  );
}

const FEATHERS = [["#FBBF24", "#D97706"], ["#7DD3FC", "#0284C7"], ["#FDA4AF", "#E11D48"], ["#86EFAC", "#15803D"]] as const;

/**
 * One bird, with its middle on (0, 0). Like Ali, it shows no face. `seeds` are what Ali put down while counting, and
 * `flap` opens the wings, from 0 to 1. A bird can `carry` a berry in its beak. On the branch the berry lies at its feet:
 * `meal` is how much of it is left, and `peck` bends the bird down to it, both from 0 to 1.
 */
export function Bird({ tone, seeds, number, picked = false, flap = 0, carry = false, meal = 0, peck = 0 }: { tone: number; seeds: number; number: number; picked?: boolean; flap?: number; carry?: boolean; meal?: number; peck?: number }) {
  const [light, dark] = FEATHERS[tone % FEATHERS.length]!;
  // In front of the first two birds the branch goes down, and in front of the next two it goes up. Then it starts over.
  const slope = tone % 4 < 2 ? 6 : -6;
  return (
    <g>
      {picked ? <circle r="31" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="8 5" /> : null}
      {/* Every second bird looks the other way. */}
      <g transform={tone % 2 ? "scale(-1 1)" : undefined}>
        <path d="M-5 15 V25 M5 15 V25" stroke="#9A3412" strokeWidth="3" strokeLinecap="round" />
        {meal > 0 ? <circle data-testid="meal" cx="33" cy={23 + slope - 4 * meal} r={2 + 5 * meal} fill="#FB7185" stroke="#FFE4E6" strokeWidth="1.5" /> : null}
        <g transform={peck > 0 ? `translate(${-7 * peck} ${2 * peck}) rotate(${(36 + slope * 1.3) * peck} 0 15)` : undefined}>
          <path d="M-15 -2 L-33 -10 L-30 5 Z" fill={dark} stroke={dark} strokeWidth="2" strokeLinejoin="round" />
          {carry ? <circle data-testid="carried" cx="33" cy="-7" r="7" fill="#FB7185" stroke="#FFE4E6" strokeWidth="1.5" /> : null}
          <path d="M22 -14 L33 -9 L22 -5 Z" fill="#F97316" stroke="#C2410C" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M-22 2 C-22 -12 -2 -12 4 -16 C6 -27 24 -26 24 -11 C25 8 14 19 -1 19 C-14 19 -22 13 -22 2 Z" fill={light} stroke={dark} strokeWidth="2" />
          <path d="M-14 -3 C-6 -8 6 -5 7 4 C0 12 -12 10 -14 -3 Z" fill={dark} opacity="0.55" transform={`rotate(${flap * -75} 4 0)`} />
        </g>
      </g>
      {/* The seeds lie at the feet. On the body they would look like eyes. */}
      {(seeds === 2 ? [-9, 9] : seeds === 1 ? [0] : []).map((x) => (
        <ellipse key={x} data-testid="seed" cx={x} cy="26" rx="5.5" ry="8" fill="#FEF3C7" stroke="#78350F" strokeWidth="2.5" />
      ))}
      {number > 0 ? <Counted number={number} /> : null}
    </g>
  );
}

export function Berry({ mark }: { mark: number | "tick" }) {
  return (
    <g>
      <circle r="21" fill="#FB7185" stroke="#FFE4E6" strokeWidth="3" />
      <path d="M-12 -18 Q0 -26 12 -18 Q4 -15 0 -10 Q-4 -15 -12 -18 Z" fill="#15803D" stroke="#86EFAC" strokeWidth="1.5" strokeLinejoin="round" />
      <ellipse cx="-10" cy="-5" rx="3.5" ry="5.5" fill="#FFFFFF" opacity="0.7" transform="rotate(25 -10 -5)" />
      {mark === "tick" ? (
        <g>
          <circle r="27" fill="none" stroke="#FFFFFF" strokeWidth="3" />
          <circle r="14.5" fill={INK} />
          <path d="M-7 0 L-2 6 L8 -6" fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : mark > 0 ? (
        <Counted number={mark} />
      ) : null}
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
