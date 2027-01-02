import { StarRock } from "./props";

const INK = "#0B1026";
const GOLD = "#FBBF24";

/** A ring and a number, for something that is counted. */
export function Counted({ number }: { number: number }) {
  return (
    <g data-testid="number">
      <circle r="27" fill="none" stroke="#FFFFFF" strokeWidth="3" />
      <text y="9" textAnchor="middle" fontSize={number > 9 ? 23 : 26} fontWeight="800" fill={INK}>
        {number}
      </text>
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
