import { useId } from "react";
import { backOut, clamp01, ramp } from "./timeline";

export const INK = "#0B1026";
export const COLORS = { blue: "#38BDF8", gold: "#FBBF24", clear: "#E2E8F0", red: "#FB7185", green: "#4ADE80", syrup: "#F472B6", water: "#7DD3FC" } as const;

export type GemKind = "blue" | "gold" | "clear";

/** Each kind of gem has its own shape as well as its own color. */
const GEM_SHAPES: Record<GemKind, string> = {
  blue: "M0 -1 A1 1 0 0 1 0 1 A1 1 0 0 1 0 -1 Z",
  gold: "M0 -1.22 L1.1 0 L0 1.22 L-1.1 0 Z",
  clear: "M-.52 -.9 H.52 L1.04 0 L.52 .9 H-.52 L-1.04 0 Z",
};

export function CrownGem({ kind, x = 0, y = 0, r = 6 }: { kind: GemKind; x?: number; y?: number; r?: number }) {
  if (r <= 0.05) return null;
  return (
    <g data-gem={kind} transform={`translate(${x} ${y}) scale(${r})`}>
      <path d={GEM_SHAPES[kind]} fill={COLORS[kind]} fillOpacity={kind === "clear" ? 0.55 : 1} stroke="#FFFFFF" strokeWidth="0.2" strokeLinejoin="round" />
      <path d="M-.45 -.25 L-.1 -.6" stroke="#FFFFFF" strokeWidth="0.24" strokeLinecap="round" />
    </g>
  );
}

/** Places in rows of `columns`, always 218 wide and 28 tall between the first and the last gem. */
const grid = (slots: number, columns: number) => {
  const gap = Math.min(14.4, 220 / columns);
  const line = 28 / (slots / columns - 1);
  return {
    r: Math.min(5.3, gap * 0.39, line * 0.47),
    at: (n: number) => ({ x: ((n % columns) - (columns - 1) / 2) * gap, y: Math.floor(n / columns) * line }),
  };
};

/** Crown standing on (0, 0) with places for gems. `place` tells what is in each one. `lit` runs from 0 to 1. */
export function FestivalCrown({ slots, columns, place, size = 1, lit, wall, calm, missing }: {
  slots: number;
  columns: number;
  place: (n: number) => GemKind | null;
  /** Shrinks the gems, to take them out again. */
  size?: number;
  lit: number;
  wall: number;
  calm: boolean;
  /** Place where the pattern stops. */
  missing?: number;
}) {
  const { r, at } = grid(slots, columns);
  const spikes = [-92, -46, 0, 46, 92];
  const halo = `${useId().replace(/:/g, "")}halo`;
  return (
    <g data-crown-lit={lit > 0.5}>
      {lit > 0 ? (
        <g opacity={lit}>
          <defs>
            <radialGradient id={halo}>
              <stop offset="0.3" stopColor="#FDE68A" stopOpacity="0.7" />
              <stop offset="1" stopColor="#FDE68A" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cy="-52" rx="185" ry="112" fill={`url(#${halo})`} />
          {Array.from({ length: 13 }, (_, i) => (
            <path key={i} d="M0 -98 V-122" transform={`translate(0 -34) rotate(${(i - 6) * 14})`} stroke="#FDE68A" strokeWidth="4" strokeLinecap="round" opacity={calm ? 0.9 : 0.6 + 0.4 * Math.sin(wall * 5 + i)} />
          ))}
        </g>
      ) : null}
      <path
        d={`M-118 -44 L-108 -76 ${spikes.map((x, i) => `L${x} ${i === 2 ? -104 : i % 2 === 0 ? -92 : -98} L${x + 23} -66`).join(" ")} L118 -44 Z`}
        fill="#4C51BF"
        stroke="#E0E7FF"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {spikes.map((x, i) => (
        <circle key={x} cx={x} cy={i === 2 ? -106 : i % 2 === 0 ? -94 : -100} r="6.5" fill={lit > 0.5 ? "#FDE68A" : "#94A3C8"} stroke="#FFFFFF" strokeWidth="2" />
      ))}
      <rect x="-120" y="-50" width="240" height="49" rx="10" fill="#1E1B4B" stroke="#E0E7FF" strokeWidth="3" />
      <g transform="translate(0 -39.5)">
        {Array.from({ length: slots }, (_, n) => {
          const { x, y } = at(n);
          const kind = place(n);
          return kind ? (
            <CrownGem key={n} kind={kind} x={x} y={y} r={r * size} />
          ) : (
            <circle key={n} cx={x} cy={y} r="3.4" fill={INK} stroke="#6366F1" strokeWidth="1" />
          );
        })}
        {missing !== undefined ? (
          <circle cx={at(missing).x} cy={at(missing).y} r={calm ? 9 : 8.5 + Math.sin(wall * 6) * 1.5} fill="none" stroke="#FB7185" strokeWidth="3" />
        ) : null}
      </g>
    </g>
  );
}

/** Tray on the bench, bottom at (0, 0). The gems keep their places when others are taken. */
export function GemTray({ slots, columns, place }: { slots: number; columns: number; place: (n: number) => GemKind | null }) {
  const { r, at } = grid(slots, columns);
  return (
    <g>
      <rect x="-122" y="0" width="244" height="12" rx="4" fill="#A78BFA" stroke="#DDD6FE" strokeWidth="2" />
      <path d="M-104 12 L-110 26 M104 12 L110 26" stroke="#7C3AED" strokeWidth="7" strokeLinecap="round" />
      <rect x="-117" y="-46" width="234" height="46" rx="10" fill={INK} fillOpacity="0.85" stroke="#A5B4FC" strokeWidth="2.5" />
      <g transform="translate(0 -37)">
        {Array.from({ length: slots }, (_, n) => {
          const kind = place(n);
          return kind ? <CrownGem key={n} kind={kind} {...at(n)} r={r} /> : null;
        })}
      </g>
    </g>
  );
}

/** One repeat of the pattern: the blue gems, then the gold ones. `e` is the time since it starts to appear. */
export function PatternCard({ blue, gold, e }: { blue: number; gold: number; e: number }) {
  const units = blue + gold;
  const width = units * 22 + 12;
  return (
    <g transform={`scale(${backOut(ramp(e, 0.1, 0.4))})`}>
      <rect x={-width / 2} y="-19" width={width} height="38" rx="14" fill={INK} stroke="#E0E7FF" strokeWidth="2.5" />
      {Array.from({ length: units }, (_, i) => (
        <CrownGem key={i} kind={i < blue ? "blue" : "gold"} x={(i - (units - 1) / 2) * 22} r={8.5 * backOut(ramp(e, (i < blue ? 1.4 : 2.4) + i * 0.12, 0.3))} />
      ))}
    </g>
  );
}

export type LanternKind = "red" | "green" | "dark";

/** Hangs from (0, 0). Red lanterns are round, green ones are pointed, and dark ones do not show their color yet. */
export function Lantern({ kind, x = 0, y = 0, size = 1, glow = false }: { kind: LanternKind; x?: number; y?: number; size?: number; glow?: boolean }) {
  return (
    <g data-lantern={kind} transform={`translate(${x} ${y}) scale(${size})`}>
      {!glow || kind === "dark" ? null : <circle cy="8" r="11" fill={COLORS[kind]} opacity="0.28" />}
      <path d="M0 -2 V2" stroke="#E0E7FF" strokeWidth="1.2" />
      {kind === "green" ? (
        <path d="M0 0 L6.4 8 L0 16 L-6.4 8 Z" fill={COLORS.green} stroke="#FFFFFF" strokeWidth="1.2" strokeLinejoin="round" />
      ) : kind === "red" ? (
        <circle cy="8" r="6" fill={COLORS.red} stroke="#FFFFFF" strokeWidth="1.2" />
      ) : (
        <rect x="-4" y="3" width="8" height="10" rx="3" fill="#475569" stroke="#94A3B8" strokeWidth="1.2" />
      )}
    </g>
  );
}

/** Two strings with lanterns across the sky. `kind` tells the color of each one. */
export function LanternStrings({ X, count, kind }: { X: (x: number) => number; count: number; kind: (n: number) => LanternKind }) {
  const perString = count / 2;
  const point = (n: number) => {
    const k = (n % perString) / (perString - 1);
    return { x: X(12 + k * 376), y: 56 + Math.floor(n / perString) * 34 + 20 * 4 * k * (1 - k) };
  };
  return (
    <g>
      {[0, perString].map((first) => (
        <path key={first} d={`M${Array.from({ length: perString }, (_, i) => `${point(first + i).x.toFixed(1)} ${point(first + i).y.toFixed(1)}`).join(" L")}`} fill="none" stroke="#C7D2FE" strokeWidth="2" />
      ))}
      {Array.from({ length: count }, (_, n) => (
        <Lantern key={n} glow kind={kind(n)} {...point(n)} size={X(201) - X(200) > 1.2 ? 1.25 : 1} />
      ))}
    </g>
  );
}

/** Glass standing on (0, 0) that fills with 1 part syrup and 4 parts water. `parts` runs from 0 to 5. */
export function DrinkGlass({ parts }: { parts: number }) {
  return (
    <g>
      <ellipse cy="1" rx="34" ry="6" fill={INK} opacity="0.4" />
      {Array.from({ length: 5 }, (_, i) => {
        const full = clamp01(parts - i);
        return <rect key={i} x="-26" y={-5 - i * 20 - 20 * full} width="52" height={20 * full} fill={i === 0 ? COLORS.syrup : COLORS.water} fillOpacity="0.9" stroke={INK} strokeWidth={full > 0 ? 1.5 : 0} />;
      })}
      <path d="M-29 -122 V-8 Q-29 0 -21 0 H21 Q29 0 29 -8 V-122" fill="#FFFFFF" fillOpacity="0.12" stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
    </g>
  );
}
