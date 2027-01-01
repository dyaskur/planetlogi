import { useId, type ReactNode } from "react";
import type { MovieView } from "./MoviePlayer";
import { noise } from "./props";
import { clamp01, lerp } from "./timeline";

export const INK = "#0B1026";
export const GOLD = "#FBBF24";

/** Every crystal has its own outline as well as its own colour. Its stones on the track have the same outline. */
export type Gem = { step: number; name: "red" | "blue" | "green" | "purple"; fill: string; glow: string; outline: string };

/** Without a step: how often a crystal flashes depends on the numbers of the movie. */
export const GEMS = {
  red: { name: "red", fill: "#F87171", glow: "#FECACA", outline: "M-10 -20 H10 L20 -5 L0 23 L-20 -5 Z" },
  blue: { name: "blue", fill: "#60A5FA", glow: "#DBEAFE", outline: "M0 -19 A19 19 0 0 1 0 19 A19 19 0 0 1 0 -19 Z" },
  green: { name: "green", fill: "#4ADE80", glow: "#DCFCE7", outline: "M-17 -17 H17 V17 H-17 Z" },
  purple: { name: "purple", fill: "#C084FC", glow: "#F3E8FF", outline: "M-11 -18 H11 L21 0 L11 18 H-11 L-21 0 Z" },
} satisfies Record<string, Omit<Gem, "step">>;

/** A number on a track, in the shape of the crystal that flashes then. */
export function Stone({ gem, x, y, text, scale = 1, lit = false }: { gem: Gem; x: number; y: number; text: string; scale?: number; lit?: boolean }) {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d={gem.outline} fill={lit ? GOLD : gem.fill} stroke="#FFFFFF" strokeWidth={lit ? 3 : 2} strokeLinejoin="round" />
      <text y={gem.name === "red" ? 4 : 7} textAnchor="middle" fontSize={text.length > 2 ? 16 : 20} fontWeight="800" fill={INK}>
        {text}
      </text>
    </g>
  );
}

/** Crystal set in the cave wall. `flash` runs from 0 (dark) to 1 (bright). */
export function WallCrystal({ gem, x, y, flash, label }: { gem: Gem; x: number; y: number; flash: number; label: string | null }) {
  const uid = useId().replace(/:/g, "");
  const width = (label?.length ?? 0) * 7.3 + 18;
  return (
    <g data-wall-crystal={gem.name} data-lit={flash > 0.05} transform={`translate(${x} ${y})`}>
      <defs>
        <radialGradient id={`${uid}halo`}>
          <stop offset="0" stopColor={gem.glow} stopOpacity="0.95" />
          <stop offset="0.45" stopColor={gem.fill} stopOpacity="0.5" />
          <stop offset="1" stopColor={gem.fill} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r={48 + 42 * flash} fill={`url(#${uid}halo)`} opacity={0.16 + 0.84 * flash} />
      <path d="M-30 32 Q-34 20 -22 16 H22 Q34 20 30 32 Z" fill="#2B2A5E" stroke="#5B57A8" strokeWidth="2" />
      {flash > 0.05
        ? Array.from({ length: 8 }, (_, i) => (
            <line key={i} y1={-44} y2={-44 - 14 * flash} transform={`rotate(${i * 45})`} stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" opacity={flash} />
          ))
        : null}
      <g fill={gem.fill} stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="1.5" strokeLinejoin="round" opacity={0.6 + 0.4 * flash}>
        <path d="M-10 24 L-37 4 L-40 -9 L-29 -7 L-4 18 Z" />
        <path d="M10 24 L37 4 L40 -9 L29 -7 L4 18 Z" />
      </g>
      <g transform={`scale(${1.55 + 0.12 * flash})`}>
        <path d={gem.outline} fill={gem.fill} stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
        <path d={gem.outline} fill={INK} opacity={0.3 * (1 - flash)} />
        <path d={gem.outline} transform="translate(0 -1) scale(.55)" fill="#FFFFFF" opacity={0.28 + 0.65 * flash} />
      </g>
      {label ? (
        <g transform="translate(0 49)">
          <rect x={-width / 2} y="-12" width={width} height="24" rx="8" fill={INK} stroke={gem.fill} strokeWidth="2" />
          <text y="5" textAnchor="middle" fontSize="14" fontWeight="800" fill="#FFFFFF">
            {label}
          </text>
        </g>
      ) : null}
    </g>
  );
}

/** Cable from a wall crystal to the door frame. It carries the light of a flash. */
export function Cable({ gem, from, to, flash }: { gem: Gem; from: { x: number; y: number }; to: { x: number; y: number }; flash: number }) {
  const d = `M${from.x} ${from.y} Q${from.x} ${to.y} ${to.x} ${to.y}`;
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke="#23214F" strokeWidth="8" />
      <path d={d} stroke={gem.fill} strokeOpacity={0.35 + 0.65 * flash} strokeWidth={3 + 2 * flash} />
    </g>
  );
}

/**
 * Round stone door on the cave floor. It rolls into the wall while `open` goes from 0 to 1.
 * Each shape on it lights up with its crystal: `flashes` runs from 0 (dark) to 1 (bright).
 */
export function CaveDoor({ x, floor, open, gems, flashes, wall }: { x: number; floor: number; open: number; gems: readonly [Gem, Gem]; flashes: readonly [number, number]; wall: number }) {
  const uid = useId().replace(/:/g, "");
  const r = 60;
  return (
    <g transform={`translate(${x} ${floor - r - 2})`}>
      <defs>
        <clipPath id={`${uid}hole`}>
          <circle r={r} />
        </clipPath>
        <linearGradient id={`${uid}outside`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38BDF8" />
          <stop offset="0.6" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#FFFBEB" />
        </linearGradient>
        <radialGradient id={`${uid}light`}>
          <stop offset="0.3" stopColor="#FEF3C7" stopOpacity="0.85" />
          <stop offset="1" stopColor="#FEF3C7" stopOpacity="0" />
        </radialGradient>
      </defs>
      {open > 0 ? <circle r="150" fill={`url(#${uid}light)`} opacity={0.8 * open} /> : null}
      <circle r={r + 13} fill="#3B3878" stroke="#6D68C4" strokeWidth="3" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} y1={-r - 2} y2={-r - 12} transform={`rotate(${i * 30 + 15})`} stroke="#23214F" strokeWidth="3" />
      ))}
      <g clipPath={`url(#${uid}hole)`}>
        <circle r={r} fill={`url(#${uid}outside)`} />
        <circle cx="18" cy="-20" r="12" fill="#FFFFFF" opacity="0.9" />
        <path d="M-60 34 L-34 6 L-14 30 L10 -2 L34 28 L60 12 V60 H-60 Z" fill="#A78BFA" />
        <path d="M-60 42 Q-20 28 10 40 T60 38 V62 H-60 Z" fill="#6D5BD0" />
        {[-40, -8, 38].map((sx, i) => (
          <circle key={sx} cx={sx} cy={-34 + i * 8} r={1.8 + 0.6 * Math.sin(wall * 3 + i)} fill="#FFFFFF" />
        ))}
        <g transform={`translate(${open * 128} 0) rotate(${open * 122})`}>
          <circle r={r} fill="#77739F" stroke="#A5A1D6" strokeWidth="4" />
          <circle r={r - 13} fill="none" stroke="#4F4B7C" strokeWidth="3" strokeDasharray="13 8" />
          <path d="M0 -38 V38" stroke="#4F4B7C" strokeWidth="3" />
          {gems.map((gem, i) => (
            <g key={gem.name} data-door-shape={gem.name} data-lit={flashes[i]! > 0.05} transform={`translate(${i === 0 ? -23 : 23} 0) scale(${0.72 + 0.1 * flashes[i]!})`}>
              <circle r="31" fill={gem.glow} opacity={0.45 * flashes[i]!} />
              <path d={gem.outline} fill="#3A3763" stroke={gem.fill} strokeWidth="3" />
              <path d={gem.outline} fill={gem.fill} stroke="#FFFFFF" strokeWidth="3" opacity={flashes[i]} />
              <path d={gem.outline} transform="scale(.5)" fill="#FFFFFF" opacity={0.9 * flashes[i]!} />
            </g>
          ))}
        </g>
      </g>
      <path d={`M${-r - 22} ${r + 4} H${r + 22}`} stroke="#23214F" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

/** How a real light does it: electricity makes the tiny crystal in an LED glow, and a timer makes it blink. */
export function LedCircuit({ glow, timer, wall, calm, labels }: { glow: number; timer: number; wall: number; calm: boolean; labels: { power: string; timer: string; led: string; crystal: string } }) {
  const label = (x: number, text: string, opacity = 1) => (
    <text textAnchor="middle" fontSize="14" fontWeight="800" fill="#FFFFFF" opacity={opacity}>
      {/* One word per line, so long labels stay apart in every font. */}
      {text.split(" ").map((word, i, words) => (
        <tspan key={word} x={x} y={(words.length > 1 ? 40 : 45) + i * 14}>
          {word}{i < words.length - 1 ? " " : ""}
        </tspan>
      ))}
    </text>
  );
  return (
    <g data-led={glow.toFixed(2)} data-timer={timer.toFixed(2)} transform="translate(0 -9)">
      <path d="M-114 0 H34" stroke={GOLD} strokeOpacity={0.4 + 0.6 * glow} strokeWidth="4" />
      <g transform="translate(-134 0)">
        <rect x="-24" y="-15" width="44" height="30" rx="5" fill="#475569" stroke="#FFFFFF" strokeWidth="2" />
        <rect x="20" y="-6" width="6" height="12" fill="#FFFFFF" />
        <path d="M2 -11 L-9 3 H-2 L-5 11 L6 -3 H-1 Z" fill={GOLD} />
      </g>
      {label(-134, labels.power)}
      <g opacity={timer}>
        <circle cx="-46" r="20" fill={INK} stroke="#FFFFFF" strokeWidth="3" />
        <path d="M0 0 V-13" transform={`translate(-46 0) rotate(${calm ? 60 : (wall * 180) % 360})`} stroke={GOLD} strokeWidth="4" strokeLinecap="round" />
        <circle cx="-46" r="3" fill={GOLD} />
      </g>
      {label(-46, labels.timer, timer)}
      <g transform="translate(44 0)">
        <circle r="31" fill="#F87171" opacity={0.4 * glow} />
        <path d="M-16 18 V-6 A16 16 0 0 1 16 -6 V18 Z" fill="#F87171" fillOpacity={0.3 + 0.35 * glow} stroke="#FFFFFF" strokeWidth="2.5" />
        <rect x="-20" y="18" width="40" height="6" rx="2" fill="#CBD5E1" />
        <path d="M0 -5 L7 2 L0 9 L-7 2 Z" fill={glow > 0.5 ? "#FFFFFF" : "#FCA5A5"} stroke={INK} strokeWidth="1.5" />
      </g>
      {label(44, labels.led)}
      <path d="M54 2 H78" stroke="#FFFFFF" strokeWidth="2" />
      <text x="82" y="7" fontSize="14" fontWeight="800" fill={GOLD}>
        {labels.crystal}
      </text>
    </g>
  );
}

const CLUSTERS = [
  { x: 6, y: 278, s: 1, color: "#67E8F9" },
  { x: 398, y: 280, s: 1.15, color: "#F0ABFC" },
  { x: -34, y: 330, s: 1.5, color: "#A5B4FC" },
  { x: 436, y: 342, s: 1.4, color: "#5EEAD4" },
];

/** Rock walls, ceiling and floor. `light` runs from 0 (dark) to 1 (daylight). */
export function Cave({ view, floor, light, X, wall, calm }: { view: MovieView; floor: number; light: number; X: (x: number) => number; wall: number; calm: boolean }) {
  const uid = useId().replace(/:/g, "");
  const left = view.x - 160;
  const span = view.w + 320;
  const spikes = 13;
  const ceiling = Array.from({ length: spikes }, (_, i) => {
    const from = left + (span * i) / spikes;
    const mid = Math.abs(i - (spikes - 1) / 2) < 3;
    const long = (mid ? 12 : 22) + noise(i, 21) * (mid ? 12 : 34) + (mid ? 0.12 : 0.36) * Math.max(0, -view.y) * (0.5 + noise(i, 22));
    return `L${from.toFixed(1)} ${view.y + 5} L${(from + span / spikes / 2).toFixed(1)} ${(view.y + long).toFixed(1)}`;
  }).join(" ");
  return (
    <g>
      <defs>
        {(["dark", "bright"] as const).map((key) => (
          <linearGradient key={key} id={`${uid}${key}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={key === "dark" ? "#0A0C24" : "#3B2F8F"} />
            <stop offset="1" stopColor={key === "dark" ? "#1F1D4D" : "#C07BC9"} />
          </linearGradient>
        ))}
        <linearGradient id={`${uid}floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3D3A86" />
          <stop offset="1" stopColor="#17163C" />
        </linearGradient>
      </defs>
      <rect x="-2600" y={view.y - 400} width="5200" height={floor - view.y + 420} fill={`url(#${uid}dark)`} />
      <rect x="-2600" y={view.y - 400} width="5200" height={floor - view.y + 420} fill={`url(#${uid}bright)`} opacity={light} />
      {Array.from({ length: 16 }, (_, i) => {
        const x = left + noise(i, 31) * span;
        const y = view.y + 40 + noise(i, 32) * (floor - view.y - 70);
        const r = 18 + noise(i, 33) * 30;
        return <path key={i} d={`M${x} ${y} l${r} ${-r * 0.5} l${r * 0.7} ${r * 0.7} l${-r * 0.9} ${r * 0.6} Z`} fill="#FFFFFF" opacity={0.035 + light * 0.05} />;
      })}
      {Array.from({ length: 18 }, (_, i) => (
        <circle
          key={i}
          cx={left + noise(i, 41) * span}
          cy={view.y + 50 + noise(i, 42) * (floor - view.y - 90)}
          r={1.2 + noise(i, 43) * 1.6 + light}
          fill="#A5F3FC"
          opacity={(0.35 + light * 0.5) * (calm ? 0.8 : 0.55 + 0.45 * Math.sin(wall * (0.7 + noise(i, 44)) + i * 2))}
        />
      ))}
      <path d={`M-2600 ${view.y - 400} L${left} ${view.y - 400} ${ceiling} L${left + span} ${view.y + 5} V${view.y - 400} Z`} fill={light > 0.6 ? "#2A2268" : "#070819"} />
      <path d={`M-2600 ${floor - 8} H-700 Q-300 ${floor - 18} 0 ${floor - 6} T400 ${floor - 8} T1100 ${floor - 10} H2600 V1000 H-2600 Z`} fill={`url(#${uid}floor)`} />
      <path d={`M-2600 ${floor - 8} H-700 Q-300 ${floor - 18} 0 ${floor - 6} T400 ${floor - 8} T1100 ${floor - 10} H2600 V1000 H-2600 Z`} fill="#F9C5D8" opacity={light * 0.35} />
      {CLUSTERS.map(({ x, y, s, color }) => (
        <g key={x} transform={`translate(${X(x)} ${y}) scale(${s})`} opacity={0.45 + 0.55 * light} fill={color} stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1.2" strokeLinejoin="round">
          <path d="M-10 0 L-20 -26 L-13 -36 L-3 -24 L-2 0 Z" />
          <path d="M4 0 L8 -22 L16 -28 L21 -18 L16 0 Z" />
          <path d="M-7 2 L-6 -44 L2 -56 L10 -44 L9 2 Z" />
        </g>
      ))}
    </g>
  );
}

export type BudiPose = { left?: number; right?: number; mood?: "calm" | "wow" | "puzzled" };

/** Budi, Ali's cave partner: a shorter, square helmet with a head lamp. Feet at (0, 0), about 132 tall. */
export function Budi({ pose, wall, calm, dark }: { pose: BudiPose; wall: number; calm: boolean; dark: number }) {
  const { left = 14, right = 14, mood = "calm" } = pose;
  const sway = calm ? 0 : Math.sin(wall * 1.5 + 1) * 2;
  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 19} -54) rotate(${-side * (angle > 90 ? 90 + (angle - 90) * 0.65 : angle)})`}>
      <line y2="20" stroke="#99F6E4" strokeWidth="13" strokeLinecap="round" />
      <circle cy="26" r="7.5" fill="#7C3AED" />
    </g>
  );
  return (
    <g>
      <ellipse cy="2" rx="31" ry="6" fill={INK} opacity="0.4" />
      <rect x="-28" y="-62" width="56" height="36" rx="10" fill="#7C3AED" />
      <rect x="-18" y="-25" width="15" height="24" rx="6" fill="#5EEAD4" />
      <rect x="3" y="-25" width="15" height="24" rx="6" fill="#5EEAD4" />
      <rect x="-21" y="-8" width="19" height="11" rx="5" fill="#7C3AED" />
      <rect x="2" y="-8" width="19" height="11" rx="5" fill="#7C3AED" />
      {arm(-1, left)}
      {arm(1, right)}
      <rect x="-22" y="-64" width="44" height="46" rx="15" fill="#2DD4BF" />
      <rect x="-22" y="-34" width="44" height="6" fill="#0F766E" />
      <circle cy="-46" r="7" fill="#FDE68A" stroke="#0F766E" strokeWidth="2.5" />
      <g transform={`translate(0 -94) rotate(${mood === "puzzled" ? -8 : sway})`}>
        {dark > 0.05 ? <path d="M-6 -38 L-92 -98 L-104 -18 Z" fill="#FEF9C3" opacity={0.15 * dark} /> : null}
        <rect x="-35" y="-33" width="70" height="64" rx="24" fill="#2DD4BF" />
        <rect x="-27" y="-17" width="54" height="38" rx="16" fill="#111A3E" />
        <rect x="-10" y="-43" width="20" height="14" rx="5" fill="#0F766E" />
        <circle cy="-36" r="5.5" fill="#FEF9C3" />
        {mood === "puzzled" ? (
          <path d="M-6 -5 C-6 -13 7 -13 7 -5 C7 1 0 1 0 6 M0 13 V13.5" fill="none" stroke={GOLD} strokeWidth="4.5" strokeLinecap="round" />
        ) : mood === "wow" ? (
          <path d="M0 -10 l3.4 7 7.6 1 -5.6 5.2 1.4 7.6 -6.8 -3.7 -6.8 3.7 1.4 -7.6 -5.6 -5.2 7.6 -1 Z" fill="#F9A8D4" />
        ) : (
          [-11, 0, 11].map((x, i) => <circle key={x} cx={x} cy="2" r={calm ? 3.5 : 3.3 + Math.sin(wall * 2.5 + i) * 0.8} fill="#5EEAD4" />)
        )}
      </g>
    </g>
  );
}

export const LANE_Y = [345, 402] as const;
/** Where a second sits on tracks that run up to `end`, before the stage spreads. */
export const trackX = (seconds: number, end: number) => 72 + (seconds * 294) / end;

export type Lane = {
  gem: Gem;
  /** Flashes the learner has seen, without the one at zero. */
  stones: number[];
  /** How far each stone has popped up, from 0 to 1. */
  grow?: (seconds: number) => number;
  children?: ReactNode;
};

/** Two number tracks on one time scale. Equal times are always straight above each other. */
export function Tracks({ X, end, opacity, lanes, match, cursor, guess }: {
  X: (x: number) => number;
  /** Longest time on the tracks. */
  end: number;
  opacity: number;
  lanes: readonly [Lane, Lane];
  /** Time that both tracks share, once it has been found. */
  match?: number;
  /** Time that is running by. */
  cursor?: number;
  /** Time the learner tried. */
  guess?: number;
}) {
  if (opacity <= 0.01) return null;
  const px = (seconds: number) => X(trackX(seconds, end));
  const far = guess !== undefined && guess > end;
  const text = far ? `${guess} →` : String(guess);
  const guessX = far ? X(352) : px(guess ?? 0);
  return (
    <g opacity={clamp01(opacity)}>
      <rect x={X(4)} y="308" width={X(396) - X(4)} height="124" rx="18" fill={INK} stroke="#818CF8" strokeWidth="2.5" />
      {match !== undefined ? <rect x={px(match) - 26} y="313" width="52" height="114" rx="16" fill={GOLD} opacity="0.35" stroke={GOLD} strokeWidth="3" /> : null}
      {lanes.map(({ gem }, i) => (
        <g key={gem.name}>
          <line x1={px(0)} x2={px(end)} y1={LANE_Y[i]} y2={LANE_Y[i]} stroke={gem.fill} strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" />
          <Stone gem={gem} x={X(28)} y={LANE_Y[i]!} text={`+${gem.step}`} scale={0.95} />
        </g>
      ))}
      {cursor !== undefined ? <line x1={px(cursor)} x2={px(cursor)} y1="315" y2="426" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" /> : null}
      {guess !== undefined ? (
        <g>
          {far ? null : <line x1={guessX} x2={guessX} y1="315" y2="426" stroke={GOLD} strokeWidth="3" strokeDasharray="6 5" />}
          <rect x={guessX - text.length * 5 - 9} y="362.5" width={text.length * 10 + 18} height="22" rx="11" fill={GOLD} />
          <text x={guessX} y="379" textAnchor="middle" fontSize="16" fontWeight="800" fill={INK}>
            {text}
          </text>
        </g>
      ) : null}
      {lanes.map(({ gem, stones, grow, children }, i) => (
        <g key={gem.name}>
          <circle cx={px(0)} cy={LANE_Y[i]} r="14" fill="#FFFFFF" />
          <text x={px(0)} y={LANE_Y[i]! + 6.5} textAnchor="middle" fontSize="18" fontWeight="800" fill={INK}>
            0
          </text>
          {stones.map((n) => (
            <Stone key={n} gem={gem} x={px(n)} y={LANE_Y[i]!} text={String(n)} scale={lerp(0, 0.95, grow?.(n) ?? 1)} lit={n === match} />
          ))}
          {children}
        </g>
      ))}
    </g>
  );
}
