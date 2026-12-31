import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import {
  AliActor,
  AnswerBubbles,
  GROUND,
  SpaceStage,
  sceneClock,
  type Palette,
  type QuizState,
} from "./stage";
import { Confetti, Tag } from "./props";
import { backOut, clamp01, easeInOut, easeOut, lerp, ramp, type MovieCue } from "./timeline";

const SIX_STOPS = [0, 6, 12, 18] as const;
const NINE_STOPS = [0, 9, 18] as const;
const FOUR_MULTIPLES = [4, 8, 12, 16, 20] as const;
const TEN_MULTIPLES = [10, 20] as const;

const PREDICT_OPTIONS = [15, 18, 54];
const ALONE_OPTIONS = [14, 20, 40];

const DOOR_BASE = 272;
const TRACK6_Y = 322;
const TRACK9_Y = 394;

const CUES: MovieCue[] = [
  {
    id: "cave",
    say: {
      en: "Deep in a dark cave on Planet Crystalia, Ali and Budi stand before a sealed stone door.",
      id: "Jauh di dalam gua gelap di Planet Kristalia, Ali dan Budi berdiri di depan pintu batu yang tertutup.",
    },
    sfx: [{ at: 0.2, kind: "whoosh" }, { at: 1.6, kind: "thud" }],
  },
  {
    id: "rule",
    say: {
      en: "A glowing sign says the door opens only when the two crystals flash together.",
      id: "Tanda bercahaya di pintu berbunyi: pintu terbuka hanya jika kedua kristal berkedip bersamaan.",
    },
    sfx: [{ at: 0.4, kind: "pop" }, { at: 1.2, kind: "zip" }],
  },
  {
    id: "zero",
    say: {
      en: "Both crystals flash together at zero. The red crystal flashes every six seconds. The blue crystal flashes every nine seconds.",
      id: "Kedua kristal berkedip bersama di angka nol. Kristal merah berkedip setiap enam detik. Kristal biru berkedip setiap sembilan detik.",
    },
    min: 9.8,
    sfx: [
      { at: 0.25, kind: "pop", step: 0 },
      { at: 0.25, kind: "pop", step: 7 },
      { at: 2.4, kind: "zip" },
      { at: 5.0, kind: "zip" },
    ],
  },
  {
    id: "six",
    say: {
      en: "At six seconds, only the red crystal flashes. The door stays shut.",
      id: "Pada detik keenam, hanya kristal merah yang berkedip. Pintu tetap tertutup.",
    },
    sfx: [{ at: 0.3, kind: "pop", step: 0 }, { at: 1.8, kind: "thud" }],
  },
  {
    id: "nine",
    say: {
      en: "At nine seconds, only the blue crystal flashes. The door is still shut.",
      id: "Pada detik kesembilan, hanya kristal biru yang berkedip. Pintu masih tertutup.",
    },
    sfx: [{ at: 0.3, kind: "pop", step: 7 }, { at: 1.8, kind: "thud" }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: "Your turn! When will both crystals next flash together? Choose 15, 18, or 54 seconds.",
      id: "Giliranmu! Kapan kedua kristal akan berkedip bersama lagi? Pilih 15, 18, atau 54 detik.",
    },
    sfx: [{ at: 0.3, kind: "thud" }],
  },
  {
    id: "meet",
    say: {
      en: "Yes! Eighteen seconds! Now move each crystal along its own track to check.",
      id: "Ya! Delapan belas detik! Sekarang gerakkan setiap kristal di lintasannya untuk memeriksa.",
    },
    min: 5.3,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 0.35, kind: "pop", step: 5 }],
  },
  {
    id: "tracks",
    turn: true,
    say: {
      en: "Your turn! Move the 6-second crystal along its track, then the 9-second crystal. Where do they meet?",
      id: "Giliranmu! Gerakkan kristal 6 detik di lintasannya, lalu kristal 9 detik. Di angka berapa mereka bertemu?",
    },
    sfx: [{ at: 0.25, kind: "pop" }],
  },
  {
    id: "doorOpen",
    say: {
      en: "They meet at eighteen! Both crystals flash together, and the stone door slides open!",
      id: "Mereka bertemu di delapan belas! Kedua kristal berkedip bersama, dan pintu batu pun terbuka!",
    },
    min: 6.0,
    sfx: [
      { at: 0.15, kind: "tada" },
      { at: 0.45, kind: "pop", step: 2 },
      { at: 0.45, kind: "pop", step: 9 },
      { at: 0.9, kind: "whoosh" },
    ],
  },
  {
    id: "door2",
    say: {
      en: "Inside is a second door with two new crystals: one flashes every four seconds, and the other every ten seconds.",
      id: "Di dalamnya ada pintu kedua dengan dua kristal baru: satu berkedip setiap empat detik, dan yang lain setiap sepuluh detik.",
    },
    sfx: [
      { at: 0.15, kind: "whoosh" },
      { at: 0.4, kind: "pop" },
      { at: 2.2, kind: "zip" },
      { at: 4.4, kind: "zip" },
    ],
  },
  {
    id: "alone",
    turn: true,
    say: {
      en: "Your turn, all by yourself! When will the four-second and ten-second crystals first flash together? Choose 14, 20, or 40 seconds.",
      id: "Giliranmu, coba sendiri! Kapan kristal empat detik dan sepuluh detik pertama kali berkedip bersama? Pilih 14, 20, atau 40 detik.",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "found20",
    say: {
      en: "Yes! Twenty! The four-second crystal flashes at 4, 8, 12, 16, 20. The ten-second crystal flashes at 10, 20.",
      id: "Ya! Dua puluh! Kristal empat detik berkedip di 4, 8, 12, 16, 20. Kristal sepuluh detik berkedip di 10, 20.",
    },
    min: 7.6,
    sfx: [
      { at: 0.35, kind: "pop", step: 0 },
      { at: 0.7, kind: "pop", step: 1 },
      { at: 1.05, kind: "pop", step: 2 },
      { at: 1.4, kind: "pop", step: 3 },
      { at: 1.75, kind: "pop", step: 4 },
      { at: 3.0, kind: "pop", step: 5 },
      { at: 3.35, kind: "pop", step: 6 },
      { at: 4.1, kind: "tada" },
    ],
  },
  {
    id: "light",
    say: {
      en: "The second door opens, and warm light fills the whole cave!",
      id: "Pintu kedua terbuka, dan cahaya hangat memenuhi seluruh gua!",
    },
    min: 5.0,
    sfx: [{ at: 0.35, kind: "whoosh" }, { at: 0.5, kind: "tada" }],
  },
  {
    id: "name",
    say: {
      en: "The first number both crystals share is the lowest common multiple, or LCM.",
      id: "Bilangan pertama yang sama-sama dimiliki kedua kristal disebut kelipatan persekutuan terkecil, atau KPK.",
    },
    min: 7.4,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "recap",
    say: {
      en: "Remember: list the multiples of each number, then pick the first one they share. See you next time!",
      id: "Ingat ya: daftar kelipatan setiap bilangan, lalu pilih yang pertama sama untuk keduanya. Sampai jumpa lagi!",
    },
    min: 6.4,
    sfx: [{ at: 0.4, kind: "idea" }, { at: 1.2, kind: "tada" }],
  },
];

const CRYSTALIA: Palette = {
  sky: ["#05060F", "#0B0A22", "#1B1240"],
  hill: "#1B1740",
  ground: ["#3D3168", "#1A1338"],
  crater: "#120E2C",
  shine: "#8B7BE8",
  planet: ["#C4B5FD", "#7C3AED"],
};

const POSES: Record<string, AliPose> = {
  cave: { right: 30, look: { x: 1, y: -0.1 } },
  rule: { right: 95, mood: "puzzled", look: { x: 1, y: -0.3 } },
  zero: { left: 40, right: 40, mood: "wow", look: { x: 0.7, y: -0.8 } },
  six: { right: 80, look: { x: 1, y: -0.4 } },
  nine: { right: 80, look: { x: 1, y: -0.4 } },
  predict: { left: 60, right: 60, mood: "puzzled", look: { x: 1, y: -0.4 } },
  meet: { left: 145, right: 145, mood: "wow", look: { x: 1, y: -0.2 } },
  tracks: { right: 88, look: { x: 0.8, y: 0.5 } },
  doorOpen: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.2 } },
  door2: { right: 90, mood: "puzzled", look: { x: 1, y: -0.3 } },
  alone: { left: 55, right: 55, mood: "puzzled", look: { x: 1, y: -0.4 } },
  found20: { left: 145, right: 145, mood: "wow", look: { x: 1, y: -0.5 } },
  light: { left: 160, right: 160, mood: "wow", look: { x: 1, y: -0.5 } },
  name: { left: 115, right: 80, look: { x: 0.8, y: -0.4 } },
  recap: { left: 60, look: { x: 0.8, y: -0.2 } },
};

// --- Crystal shapes and rate labels -----------------------------------------
type CrystalKind = "diamond" | "hex" | "round" | "square";

const LOOK: Record<CrystalKind, { fill: string; light: string; glow: string }> = {
  diamond: { fill: "#FB7185", light: "#FECDD3", glow: "#FB7185" },
  hex: { fill: "#38BDF8", light: "#BAE6FD", glow: "#38BDF8" },
  round: { fill: "#34D399", light: "#A7F3D0", glow: "#34D399" },
  square: { fill: "#FBBF24", light: "#FDE68A", glow: "#FBBF24" },
};

const GEM_PATH: Record<CrystalKind, string> = {
  diamond: "M 0 -27 L 22 -5 L 12 25 L -12 25 L -22 -5 Z",
  hex: "M 0 -27 L 22 -13 L 22 13 L 0 27 L -22 13 L -22 -13 Z",
  round: "M 0 -25 A 25 25 0 1 1 0 25 A 25 25 0 1 1 0 -25 Z",
  square: "M -19 -25 H 19 Q 25 -25 25 -19 V 19 Q 25 25 19 25 H -19 Q -25 25 -25 19 V -19 Q -25 -25 -19 -25 Z",
};

const GEM_SHINE: Record<CrystalKind, string> = {
  diamond: "M 0 -27 L 7 -4 L 0 25 L -7 -4 Z",
  hex: "M 0 -27 L 8 -12 L 0 27 L -8 -12 Z",
  round: "M -11 -16 A 16 16 0 0 1 1 -23 Q -6 -18 -11 -16 Z",
  square: "M -15 -20 H 7 V -14 H -15 Z",
};

function MiniGem({ x = 0, y = 0, kind, scale = 1 }: { x?: number; y?: number; kind: CrystalKind; scale?: number }) {
  const look = LOOK[kind];
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d={GEM_PATH[kind]} fill={look.fill} stroke={look.light} strokeWidth="2.5" strokeLinejoin="round" />
      <path d={GEM_SHINE[kind]} fill={look.light} opacity="0.45" />
    </g>
  );
}

function flashPulse(e: number, times: readonly number[], calm: boolean) {
  if (e < 0) return 0;
  let strength = 0;
  for (const time of times) {
    const d = e - time;
    if (d < 0 || d > 0.85) continue;
    strength = Math.max(strength, calm ? 0.65 : clamp01(1 - d / 0.85));
  }
  return strength;
}

function WallCrystal({
  x,
  y,
  kind,
  value,
  glow,
  wall,
  calm,
}: {
  x: number;
  y: number;
  kind: CrystalKind;
  value: number;
  glow: number;
  wall: number;
  calm: boolean;
}) {
  const look = LOOK[kind];
  const base = calm ? 0.22 : 0.18 + 0.05 * Math.sin(wall * 2.2 + x * 0.03);
  const swell = glow * (calm ? 0 : 0.1);
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={38 + glow * 8} fill={look.glow} opacity={clamp01(base + glow * 0.55)} />
      <g transform={`scale(${1 + swell})`}>
        <path d={GEM_PATH[kind]} fill={look.fill} stroke={look.light} strokeWidth="3" strokeLinejoin="round" />
        <path d={GEM_SHINE[kind]} fill={look.light} opacity="0.42" />
        <circle r="15" fill="#0B1026" stroke={look.light} strokeWidth="2.5" />
        <text
          x="0"
          y="0"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={String(value).length > 1 ? 16 : 21}
          fontWeight="800"
          fill="#FFFFFF"
        >
          {value}
        </text>
      </g>
      {glow > 0.08 ? (
        <g opacity={clamp01(glow + 0.2)} pointerEvents="none">
          {Array.from({ length: 8 }, (_, i) => {
            const angle = (i * Math.PI) / 4;
            return (
              <line
                key={i}
                x1={Math.cos(angle) * 34}
                y1={Math.sin(angle) * 34}
                x2={Math.cos(angle) * (41 + glow * 7)}
                y2={Math.sin(angle) * (41 + glow * 7)}
                stroke={look.light}
                strokeWidth="3"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      ) : null}
    </g>
  );
}

function pillWidth(text: string, fontSize = 13) {
  return text.length * fontSize * 0.56 + 33;
}

function RatePill({
  x,
  y,
  text,
  kind,
  scale = 1,
  fontSize = 13,
}: {
  x: number;
  y: number;
  text: string;
  kind: CrystalKind;
  scale?: number;
  fontSize?: number;
}) {
  if (scale <= 0.01) return null;
  const look = LOOK[kind];
  const w = pillWidth(text, fontSize);
  const h = fontSize + 8;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} pointerEvents="none">
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill="#0B1026" stroke={look.light} strokeWidth="1.8" />
      <MiniGem x={-w / 2 + 15} y={0} kind={kind} scale={fontSize * 0.022} />
      <text
        x={-w / 2 + 25}
        y="0.5"
        textAnchor="start"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight="800"
        fill="#FFFFFF"
      >
        {text}
      </text>
    </g>
  );
}

function FlashChip({
  x,
  y,
  value,
  kinds,
  scale = 1,
}: {
  x: number;
  y: number;
  value: number;
  kinds: CrystalKind[];
  scale?: number;
}) {
  if (scale <= 0.01) return null;
  const single = kinds.length === 1;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} pointerEvents="none">
      <rect x="-28" y="-18" width="56" height="36" rx="10" fill="#0B1026" stroke="#FBBF24" strokeWidth="2.2" />
      {kinds.map((kind, i) => (
        <MiniGem key={kind} x={single ? -18 : -20 + i * 10} y={0} kind={kind} scale={0.27} />
      ))}
      <text
        x={11}
        y="0.5"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="21"
        fontWeight="800"
        fill="#FFFFFF"
      >
        {value}
      </text>
    </g>
  );
}

// --- The cave ---------------------------------------------------------------
function CaveBackdrop({
  view,
  X,
  wall,
  calm,
  id,
}: {
  view: MovieSceneProps["view"];
  X: (x: number) => number;
  wall: number;
  calm: boolean;
  id: string;
}) {
  const left = view.x - 60;
  const right = view.x + view.w + 60;
  const top = view.y - 60;
  const holeX = X(388);
  const holeY = 10;
  const hole = `M ${holeX - 12} ${holeY} A 12 28 0 1 0 ${holeX + 12} ${holeY} A 12 28 0 1 0 ${holeX - 12} ${holeY} Z`;
  const wallPath = `M ${left} ${top} H ${right} V 260 H ${left} Z ${hole}`;
  const stalactites = [24, 78, 132, 236, 300];
  const decor = [
    { x: 24, y: 148, scale: 0.9, color: "#8B5CF6" },
    { x: 34, y: 234, scale: 0.7, color: "#22D3EE" },
    { x: 372, y: 212, scale: 0.85, color: "#A78BFA" },
    { x: 184, y: 238, scale: 0.65, color: "#38BDF8" },
  ];
  return (
    <g>
      <defs>
        <linearGradient id={`${id}cave`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0D0A21" />
          <stop offset="0.55" stopColor="#17113A" />
          <stop offset="1" stopColor="#241B50" />
        </linearGradient>
      </defs>
      <path d={wallPath} fill={`url(#${id}cave)`} fillRule="evenodd" />
      <path
        d={`M ${left} 174 Q ${view.x + view.w * 0.32} 150 ${view.x + view.w * 0.55} 182 T ${right} 166`}
        fill="none"
        stroke="#2C2360"
        strokeWidth="3"
        opacity="0.55"
      />
      <path
        d={`M ${left} 220 Q ${view.x + view.w * 0.3} 238 ${view.x + view.w * 0.62} 214 T ${right} 232`}
        fill="none"
        stroke="#2C2360"
        strokeWidth="3"
        opacity="0.45"
      />
      {stalactites.map((sx) => {
        const x = X(sx);
        return <path key={sx} d={`M ${x - 10} ${view.y - 4} L ${x + 10} ${view.y - 4} L ${x} 14 Z`} fill="#0C091D" opacity="0.95" />;
      })}
      {decor.map((d, i) => (
        <g
          key={i}
          transform={`translate(${X(d.x)} ${d.y}) scale(${d.scale})`}
          opacity={calm ? 0.55 : 0.48 + 0.1 * Math.sin(wall * 1.5 + i)}
        >
          <circle r="18" fill={d.color} opacity="0.18" />
          <path
            d="M 0 -18 L 11 -4 L 5 16 L -5 16 L -11 -4 Z"
            fill={d.color}
            stroke="#DDD6FE"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M 22 10 L 29 4 L 30 14 L 25 20 Z" fill={d.color} opacity="0.8" />
        </g>
      ))}
      <path d={`M ${left} 260 H ${right}`} stroke="#3B2F78" strokeWidth="3" opacity="0.7" />
    </g>
  );
}

function StoneDoor({
  x,
  baseY,
  open,
  frame,
  panel,
  edge,
  plaqueKinds,
}: {
  x: number;
  baseY: number;
  open: number;
  frame: string;
  panel: string;
  edge: string;
  plaqueKinds: [CrystalKind, CrystalKind];
}) {
  const uid = useId().replace(/:/g, "");
  const op = clamp01(open);
  const framePath = "M -58 0 V -112 Q -58 -140 0 -140 Q 58 -140 58 -112 V 0 Z";
  const openingPath = "M -42 0 V -102 Q -42 -128 0 -128 Q 42 -128 42 -102 V 0 Z";
  return (
    <g transform={`translate(${x} ${baseY})`}>
      <ellipse cx="0" cy="2" rx="60" ry="10" fill="#0B1026" opacity="0.35" />
      <path d={framePath} fill={frame} stroke={edge} strokeWidth="5" strokeLinejoin="round" />
      <defs>
        <clipPath id={`${uid}open`}>
          <path d={openingPath} />
        </clipPath>
        <radialGradient id={`${uid}light`} cx="0.5" cy="0.45" r="0.65">
          <stop offset="0" stopColor="#FFFBEB" />
          <stop offset="0.55" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#F59E0B" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${uid}open)`}>
        <rect x="-44" y="-132" width="88" height="134" fill="#070513" />
        {op > 0 ? (
          <g>
            <rect x="-44" y="-132" width="88" height="134" fill={`url(#${uid}light)`} />
            {[0, 1, 2].map((i) => (
              <path key={i} d={`M 0 -70 L ${-42 + i * 42} -142 L ${-20 + i * 42} -142 Z`} fill="#FFFBEB" opacity="0.5" />
            ))}
            <circle cx="0" cy="-68" r={24 + 14 * op} fill="#FFFBEB" opacity="0.55" />
          </g>
        ) : null}
        <g transform={`translate(${-op * 42} 0)`}>
          <rect x="-42" y="-134" width="42" height="136" fill={panel} stroke={edge} strokeWidth="3" />
          <path
            d="M -34 -108 H -8 M -34 -88 H -8 M -34 -68 H -8 M -34 -48 H -8"
            stroke="#0B1026"
            strokeOpacity="0.35"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="-8" cy="-66" r="3" fill={edge} />
        </g>
        <g transform={`translate(${op * 42} 0)`}>
          <rect x="0" y="-134" width="42" height="136" fill={panel} stroke={edge} strokeWidth="3" />
          <path
            d="M 8 -108 H 34 M 8 -88 H 34 M 8 -68 H 34 M 8 -48 H 34"
            stroke="#0B1026"
            strokeOpacity="0.35"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="8" cy="-66" r="3" fill={edge} />
        </g>
      </g>
      <path d={framePath} fill="none" stroke={edge} strokeWidth="5" strokeLinejoin="round" />
      {op < 0.6 ? (
        <g opacity={clamp01(1 - op * 1.8)}>
          <rect x="-38" y="-104" width="76" height="56" rx="12" fill="#0B1026" stroke="#FBBF24" strokeWidth="2.5" />
          <MiniGem x={-17} y={-85} kind={plaqueKinds[0]} scale={0.48} />
          <MiniGem x={17} y={-85} kind={plaqueKinds[1]} scale={0.48} />
          <path d="M -5 -64 V -70 A 5 5 0 0 1 5 -70 V -64" fill="none" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" />
          <rect x="-9" y="-64" width="18" height="11" rx="3" fill="#FBBF24" />
        </g>
      ) : null}
    </g>
  );
}

// --- Budi, the second explorer ----------------------------------------------
function Budi({
  x,
  y,
  wall,
  calm,
  talking,
  enter,
  jump,
  wave,
}: {
  x: number;
  y: number;
  wall: number;
  calm: boolean;
  talking: boolean;
  enter: number;
  jump: number;
  wave: boolean;
}) {
  const breathe = calm ? 0 : Math.sin(wall * 2.1) * 1.4;
  const step = !calm && enter < 1 ? Math.abs(Math.sin(enter * Math.PI * 4)) * 14 : 0;
  const mouth = talking && !calm ? 2.5 + Math.abs(Math.sin(wall * 10)) * 2.5 : 2;
  const rightAngle = wave ? (calm ? -145 : -145 + Math.sin(wall * 9) * 16) : -14;
  return (
    <g transform={`translate(${x - (1 - enter) * 150} ${y - jump - step})`}>
      <ellipse cx="0" cy="2" rx="24" ry="5" fill="#0B1026" opacity="0.35" />
      <g transform={`translate(0 ${-breathe})`}>
        <rect x="14" y="-60" width="12" height="30" rx="5" fill="#0F766E" stroke="#5EEAD4" strokeWidth="2" />
        <rect x="-15" y="-26" width="12" height="21" rx="5" fill="#7C2D12" />
        <rect x="3" y="-26" width="12" height="21" rx="5" fill="#7C2D12" />
        <rect x="-17" y="-9" width="15" height="9" rx="4" fill="#FBBF24" />
        <rect x="2" y="-9" width="15" height="9" rx="4" fill="#FBBF24" />
        <g transform="translate(-18 -52) rotate(14)">
          <line x1="0" y1="0" x2="0" y2="20" stroke="#FDE68A" strokeWidth="10" strokeLinecap="round" />
          <circle cx="0" cy="22" r="6" fill="#FBBF24" />
        </g>
        <g transform={`translate(18 -52) rotate(${rightAngle})`}>
          <line x1="0" y1="0" x2="0" y2="20" stroke="#FDE68A" strokeWidth="10" strokeLinecap="round" />
          <circle cx="0" cy="22" r="6" fill="#FBBF24" />
        </g>
        <rect x="-20" y="-64" width="40" height="42" rx="14" fill="#F97316" stroke="#FED7AA" strokeWidth="2.5" />
        <polygon
          points="0,-10 3,-3 10,-2 5,2 6,9 0,5 -6,9 -5,2 -10,-2 -3,-3"
          transform="translate(0 -44) scale(0.8)"
          fill="#FBBF24"
        />
        <circle cx="0" cy="-88" r="25" fill="#FFF7ED" stroke="#FDBA74" strokeWidth="3" />
        <rect x="-16" y="-99" width="32" height="21" rx="9" fill="#111A3E" stroke="#FDBA74" strokeWidth="2" />
        <circle cx="-6" cy="-91" r="2.4" fill="#FDE047" />
        <circle cx="6" cy="-91" r="2.4" fill="#FDE047" />
        <path d={`M -5 -82 Q 0 ${-82 + mouth} 5 -82`} fill="none" stroke="#FDBA74" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    </g>
  );
}

// --- Challenge cards --------------------------------------------------------
function MultiplesCard({
  four,
  ten,
  opacity,
  scale,
}: {
  four: number[];
  ten: number[];
  opacity: number;
  scale: number;
}) {
  const { t } = useTranslation("academy");
  if (opacity <= 0.01 || scale <= 0.01) return null;
  const font = 13;
  const maxPill = Math.max(pillWidth(t("movie.beacons.rate4"), font), pillWidth(t("movie.beacons.rate10"), font));
  const total = maxPill + 10 + 172;
  const startX = -total / 2;
  const pillCenter = startX + maxPill / 2;
  const chipsLeft = startX + maxPill + 10;
  const chipCenter = (i: number) => chipsLeft + 16 + i * 35;
  const row = (values: readonly number[], times: number[], y: number, pillText: string, kind: CrystalKind) => (
    <g transform={`translate(0 ${y})`}>
      <RatePill x={pillCenter} y={0} text={pillText} kind={kind} fontSize={font} />
      {values.map((v, i) => {
        const k = backOut(clamp01(times[i] ?? 0));
        if (k <= 0.01) return null;
        const gold = v === 20;
        return (
          <g key={v} transform={`translate(${chipCenter(i)} 0) scale(${k})`}>
            <rect
              x="-16"
              y="-13"
              width="32"
              height="26"
              rx="8"
              fill={gold ? "#FBBF24" : "#1E1B4B"}
              stroke={gold ? "#FFFFFF" : "#818CF8"}
              strokeWidth="2"
            />
            <text
              x="0"
              y="0.5"
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="17"
              fontWeight="800"
              fill={gold ? "#0B1026" : "#FFFFFF"}
            >
              {v}
            </text>
          </g>
        );
      })}
    </g>
  );
  return (
    <g transform={`translate(200 72) scale(${scale})`} opacity={opacity} pointerEvents="none">
      <rect x="-177" y="-56" width="354" height="112" rx="20" fill="#0B1026" fillOpacity="0.94" stroke="#FBBF24" strokeWidth="3" />
      {row(FOUR_MULTIPLES, four, -26, t("movie.beacons.rate4"), "round")}
      {row(TEN_MULTIPLES, ten, 26, t("movie.beacons.rate10"), "square")}
    </g>
  );
}

function LcmCard({ scale }: { scale: number }) {
  const { t } = useTranslation("academy");
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(200 72) scale(${scale})`} pointerEvents="none">
      <rect x="-170" y="-56" width="340" height="112" rx="20" fill="#0B1026" fillOpacity="0.94" stroke="#FBBF24" strokeWidth="3" />
      <text x="0" y="-35" textAnchor="middle" dominantBaseline="central" fontSize="30" fontWeight="800" fill="#FBBF24">
        {t("movie.beacons.lcmShort")}
      </text>
      <text x="0" y="-11" textAnchor="middle" dominantBaseline="central" fontSize="14" fontWeight="700" fill="#E0E7FF">
        {t("movie.beacons.lcmFull")}
      </text>
      <line x1="-130" y1="3" x2="130" y2="3" stroke="#6366F1" strokeWidth="2" />
      <text x="0" y="21" textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="800" fill="#FFFFFF">
        {t("movie.beacons.lcm69")}
      </text>
      <text x="0" y="43" textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="800" fill="#FFFFFF">
        {t("movie.beacons.lcm410")}
      </text>
    </g>
  );
}

// --- Challenge 2 controls ---------------------------------------------------
function HopControls({
  sixDone,
  nineDone,
  onSix,
  onNine,
}: {
  sixDone: boolean;
  nineDone: boolean;
  onSix: () => void;
  onNine: () => void;
}) {
  const { t } = useTranslation("academy");
  const base =
    "inline-flex min-h-12 min-w-12 flex-1 items-center justify-center rounded-xl px-3 text-base font-extrabold text-[#0B1026] transition focus-visible:outline-3 focus-visible:outline-white";
  return (
    <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <button
        type="button"
        aria-label={t("movie.beacons.hop6")}
        aria-disabled={sixDone}
        className={`${base} ${sixDone ? "cursor-default bg-[#FB7185] opacity-40" : "cursor-pointer bg-[#FB7185] hover:bg-[#FDA4AF]"}`}
        onClick={onSix}
      >
        {t("movie.beacons.hop6Button")}
      </button>
      <button
        type="button"
        aria-label={t("movie.beacons.hop9")}
        aria-disabled={nineDone}
        className={`${base} ${nineDone ? "cursor-default bg-[#38BDF8] opacity-40" : "cursor-pointer bg-[#38BDF8] hover:bg-[#7DD3FC]"}`}
        onClick={onNine}
      >
        {t("movie.beacons.hop9Button")}
      </button>
    </div>
  );
}

type TrackProgress = { run?: number; six: number; nine: number; last: "six" | "nine" | null; at: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const uid = useId().replace(/:/g, "");
  const [predictState, setPredict] = useState<QuizState>({ wrong: [], at: -9 });
  const [trackState, setTrack] = useState<TrackProgress>({ six: 0, nine: 0, last: null, at: -9 });
  const [aloneState, setAlone] = useState<QuizState>({ wrong: [], at: -9 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);

  const doorX = X(292);
  const zeroAt = at("zero");
  const sixAt = at("six");
  const nineAt = at("nine");
  const meetAt = at("meet");
  const doorOpenAt = at("doorOpen");
  const door2At = at("door2");
  const found20At = at("found20");
  const lightAt = at("light");
  const nameAt = at("name");
  const recapAt = at("recap");
  const tracksAt = at("tracks");

  // --- Challenge 1: predict the next shared flash ---------------------------
  const wrongPredict = predictState.run === runs.predict ? predictState.wrong : [];
  const answerPredict = (value: number) => {
    if (turn !== "predict" || wrongPredict.includes(value)) return;
    if (value === 18) {
      solve();
      return;
    }
    setPredict({ run: runs.predict, wrong: [...wrongPredict, value], at: wall });
    sfx("oops");
    react(t(value === 15 ? "movie.beacons.hint15" : "movie.beacons.hint54"));
  };

  // --- Challenge 2: hop both crystals along their tracks --------------------
  const track =
    trackState.run === runs.tracks
      ? trackState
      : { run: runs.tracks, six: 0, nine: 0, last: null as "six" | "nine" | null, at: -9 };
  const solvedTracks = doorOpenAt >= 0;
  const sixIdx = solvedTracks ? 3 : Math.min(3, track.six);
  const nineIdx = solvedTracks ? 2 : Math.min(2, track.nine);
  const sixVal = SIX_STOPS[sixIdx]!;
  const nineVal = NINE_STOPS[nineIdx]!;

  const hopForward = (which: "six" | "nine") => {
    if (turn !== "tracks") return;
    if (which === "six") {
      if (sixIdx >= 3) return;
      const nextSix = sixIdx + 1;
      setTrack({ run: runs.tracks, six: nextSix, nine: nineIdx, last: "six", at: wall });
      if (nextSix === 3 && nineIdx === 2) {
        sfx("pop", 9);
        solve();
        return;
      }
      sfx("pop", nextSix * 2);
      speak(String(SIX_STOPS[nextSix]!));
      return;
    }
    if (nineIdx >= 2) return;
    const nextNine = nineIdx + 1;
    setTrack({ run: runs.tracks, six: sixIdx, nine: nextNine, last: "nine", at: wall });
    if (nextNine === 2 && sixIdx === 3) {
      sfx("pop", 9);
      solve();
      return;
    }
    sfx("pop", nextNine * 2 + 1);
    speak(String(NINE_STOPS[nextNine]!));
  };

  const trackBounce = (which: "six" | "nine") => {
    if (calm || solvedTracks || track.last !== which) return 0;
    const age = wall - track.at;
    if (age < 0 || age > 0.36) return 0;
    return -Math.sin((age / 0.36) * Math.PI) * 16;
  };

  // --- Challenge 3: second door all alone -----------------------------------
  const wrongAlone = aloneState.run === runs.alone ? aloneState.wrong : [];
  const answerAlone = (value: number) => {
    if (turn !== "alone" || wrongAlone.includes(value)) return;
    if (value === 20) {
      solve();
      return;
    }
    setAlone({ run: runs.alone, wrong: [...wrongAlone, value], at: wall });
    sfx("oops");
    react(t(value === 14 ? "movie.beacons.hint14" : "movie.beacons.hint40"));
  };

  // --- Pulses, doors and light ----------------------------------------------
  const redPulse = Math.max(
    flashPulse(zeroAt, [0.25], calm),
    flashPulse(sixAt, [0.3], calm),
    flashPulse(meetAt, [0.35], calm),
    flashPulse(doorOpenAt, [0.45], calm)
  );
  const bluePulse = Math.max(
    flashPulse(zeroAt, [0.25], calm),
    flashPulse(nineAt, [0.3], calm),
    flashPulse(meetAt, [0.35], calm),
    flashPulse(doorOpenAt, [0.45], calm)
  );
  const fourPulse = Math.max(flashPulse(door2At, [0.35], calm), flashPulse(lightAt, [0.7, 1.9], calm));
  const tenPulse = Math.max(flashPulse(door2At, [0.35], calm), flashPulse(lightAt, [0.7, 1.9], calm));

  const door1Open = calm ? (doorOpenAt >= 0.8 ? 1 : 0) : easeInOut(since("doorOpen", 0.85, 1.0));
  const door2Open = calm ? (lightAt >= 0.35 ? 1 : 0) : easeInOut(since("light", 0.35, 1.0));
  const lightK = calm ? (lightAt >= 0.35 ? 1 : 0) : since("light", 0.25, 1.25);
  const door2Pop = since("door2", 0.05, 0.4);
  const door2Scale = 0.88 + 0.12 * backOut(door2Pop);
  const door2Opacity = calm ? 1 : clamp01(since("door2", 0.05, 0.25));

  const showTracks = meetAt >= 0 && door2At < 0;
  const showChips = at("cave") >= 0 && tracksAt < 0;
  const showListsCard = found20At >= 0 && lightAt < 0.35;
  const hideCrystals = showListsCard || nameAt >= 0;

  const fourReveal = [0.35, 0.7, 1.05, 1.4, 1.75].map((d) => since("found20", d, 0.28));
  const tenReveal = [3.0, 3.35].map((d) => since("found20", d, 0.28));
  const cardOut = 1 - clamp01(lightAt / 0.35);

  const jump = hop("meet", 3) + hop("doorOpen", 4) + hop("found20", 3) + hop("light", 4) + hop("recap", 4);
  const budiEnter = calm ? 1 : easeOut(ramp(at("cave"), 0.15, 1.1));
  const budiWave = now === "recap";

  const chipXs = [X(150), X(210), X(270), X(330)];
  const chip0 = backOut(since("zero", 0.2, 0.35));
  const chip6 = backOut(since("six", 0.25, 0.35));
  const chip9 = backOut(since("nine", 0.25, 0.35));
  const chip18 = backOut(since("meet", 0.25, 0.35));

  const renderTrack = (
    stops: readonly number[],
    currentIdx: number,
    kind: CrystalKind,
    rowY: number,
    tagText: string,
    bounce: number
  ) => {
    const cur = Math.min(currentIdx, stops.length - 1);
    const xAt = (value: number) => lerp(X(104), X(364), value / 18);
    const color = LOOK[kind].fill;
    const badgeX = X(104) - 25 - 6 - pillWidth(tagText, 12) / 2;
    return (
      <g>
        <line x1={X(104)} y1={rowY} x2={X(364)} y2={rowY} stroke={color} strokeWidth="6" strokeLinecap="round" opacity="0.9" />
        {stops.map((value, i) => (
          <g key={value} transform={`translate(${xAt(value)} ${rowY})`}>
            <circle r="9" fill="#0B1026" stroke={color} strokeWidth="3" />
            <text
              x="0"
              y="33"
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="19"
              fontWeight="800"
              fill={i === cur ? "#FBBF24" : "#E2E8F0"}
              stroke="#0B1026"
              strokeWidth="4"
              paintOrder="stroke"
            >
              {value}
            </text>
          </g>
        ))}
        <g transform={`translate(${xAt(stops[cur]!)} ${rowY + bounce})`}>
          <circle r="25" fill="#0B1026" stroke="#FFFFFF" strokeWidth="3.5" />
          <MiniGem kind={kind} scale={0.52} />
        </g>
        <RatePill x={badgeX} y={rowY} text={tagText} kind={kind} fontSize={12} />
      </g>
    );
  };

  return (
    <SpaceStage
      view={view}
      wall={wall}
      camera={[1, 200, 220]}
      palette={CRYSTALIA}
      X={X}
      planet={{ x: 388, y: 10, scale: 0.27 }}
    >
      <defs>
        <radialGradient id={`${uid}light`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FEF3C7" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#FBBF24" stopOpacity="0.42" />
          <stop offset="1" stopColor="#FBBF24" stopOpacity="0" />
        </radialGradient>
      </defs>

      <CaveBackdrop view={view} X={X} wall={wall} calm={calm} id={uid} />

      {lightK > 0 ? (
        <g pointerEvents="none">
          <circle cx={doorX} cy={200} r={360} fill={`url(#${uid}light)`} opacity={0.85 * lightK} />
          {[
            `M ${doorX} 200 L ${X(60)} ${view.y - 20} L ${X(190)} ${view.y - 20} Z`,
            `M ${doorX} 200 L ${view.x - 20} ${view.y + 40} L ${view.x - 20} ${view.y + 190} Z`,
            `M ${doorX} 200 L ${view.x - 20} 260 L ${view.x - 20} 390 L ${X(220)} 460 L ${X(300)} 460 Z`,
            `M ${doorX} 200 L ${X(420)} ${view.y - 20} L ${X(520)} ${view.y - 20} Z`,
          ].map((d, i) => (
            <path key={i} d={d} fill="#FEF3C7" opacity={0.12 * lightK} />
          ))}
        </g>
      ) : null}

      {door2At < 0 ? (
        <g>
          <StoneDoor
            x={doorX}
            baseY={DOOR_BASE}
            open={door1Open}
            frame="#2A2358"
            panel="#3C3372"
            edge="#A78BFA"
            plaqueKinds={["diamond", "hex"]}
          />
          {!hideCrystals ? (
            <g>
              <WallCrystal x={X(228)} y={82} kind="diamond" value={6} glow={redPulse} wall={wall} calm={calm} />
              <RatePill
                x={X(228)}
                y={118}
                text={t("movie.beacons.rate6")}
                kind="diamond"
                scale={backOut(since("zero", 2.4, 0.4))}
              />
              <WallCrystal x={X(342)} y={82} kind="hex" value={9} glow={bluePulse} wall={wall} calm={calm} />
              <RatePill
                x={X(342)}
                y={118}
                text={t("movie.beacons.rate9")}
                kind="hex"
                scale={backOut(since("zero", 5.0, 0.4))}
              />
            </g>
          ) : null}
        </g>
      ) : (
        <g opacity={door2Opacity} transform={`translate(${doorX} ${DOOR_BASE}) scale(${door2Scale}) translate(${-doorX} ${-DOOR_BASE})`}>
          <StoneDoor
            x={doorX}
            baseY={DOOR_BASE}
            open={door2Open}
            frame="#15324A"
            panel="#214566"
            edge="#67E8F9"
            plaqueKinds={["round", "square"]}
          />
          {!hideCrystals ? (
            <g>
              <WallCrystal x={X(228)} y={82} kind="round" value={4} glow={fourPulse} wall={wall} calm={calm} />
              <RatePill
                x={X(228)}
                y={118}
                text={t("movie.beacons.rate4")}
                kind="round"
                scale={backOut(since("door2", 2.2, 0.4))}
              />
              <WallCrystal x={X(342)} y={82} kind="square" value={10} glow={tenPulse} wall={wall} calm={calm} />
              <RatePill
                x={X(342)}
                y={118}
                text={t("movie.beacons.rate10")}
                kind="square"
                scale={backOut(since("door2", 4.4, 0.4))}
              />
            </g>
          ) : null}
        </g>
      )}

      {showTracks ? (
        <g role="group" aria-label={t("movie.beacons.tracksGroup")} data-testid="crystal-tracks">
          {renderTrack(SIX_STOPS, sixIdx, "diamond", TRACK6_Y, t("movie.beacons.short6"), trackBounce("six"))}
          {renderTrack(NINE_STOPS, nineIdx, "hex", TRACK9_Y, t("movie.beacons.short9"), trackBounce("nine"))}
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump} />
      <Budi x={X(136)} y={GROUND + 12} wall={wall} calm={calm} talking={talking} enter={budiEnter} jump={jump} wave={budiWave} />

      {showChips ? (
        <g>
          <FlashChip x={chipXs[0]!} y={38} value={0} kinds={["diamond", "hex"]} scale={chip0} />
          <FlashChip x={chipXs[1]!} y={38} value={6} kinds={["diamond"]} scale={chip6} />
          <FlashChip x={chipXs[2]!} y={38} value={9} kinds={["hex"]} scale={chip9} />
          <FlashChip x={chipXs[3]!} y={38} value={18} kinds={["diamond", "hex"]} scale={chip18} />
        </g>
      ) : null}

      {turn === "tracks" ? (
        <g role="status" data-testid="tracks-status">
          <Tag
            x={X(200)}
            y={40}
            text={t("movie.beacons.trackStatus", { six: sixVal, nine: nineVal })}
            color="#FBBF24"
            scale={0.94}
          />
        </g>
      ) : null}

      {found20At >= 0 && lightAt < 0.35 ? (
        <MultiplesCard
          four={fourReveal}
          ten={tenReveal}
          opacity={cardOut}
          scale={backOut(since("found20", 0.05, 0.4))}
        />
      ) : null}

      {nameAt >= 0 ? <LcmCard scale={backOut(since("name", 0.1, 0.45))} /> : null}

      {recapAt >= 0 ? (
        <Tag x={X(200)} y={420} text={t("movie.beacons.recap")} color="#FBBF24" scale={backOut(since("recap", 0.3, 0.4))} />
      ) : null}

      <Confetti e={calm ? 0 : doorOpenAt - 0.15} x={doorX} y={205} />
      <Confetti e={calm ? 0 : lightAt - 0.3} x={X(200)} y={178} />

      {turn === "predict" ? (
        <AnswerBubbles
          options={PREDICT_OPTIONS}
          xs={[82, 200, 318].map(X)}
          y={386}
          r={44}
          e={at("predict")}
          wall={wall}
          calm={calm}
          wrong={wrongPredict}
          wrongAt={predictState.at}
          onAnswer={answerPredict}
        />
      ) : null}

      {turn === "alone" ? (
        <AnswerBubbles
          options={ALONE_OPTIONS}
          xs={[82, 200, 318].map(X)}
          y={386}
          r={44}
          e={at("alone")}
          wall={wall}
          calm={calm}
          wrong={wrongAlone}
          wrongAt={aloneState.at}
          onAnswer={answerAlone}
        />
      ) : null}

      {turn === "tracks" && controls
        ? createPortal(
            <HopControls
              sixDone={sixIdx >= 3}
              nineDone={nineIdx >= 2}
              onSix={() => hopForward("six")}
              onNine={() => hopForward("nine")}
            />,
            controls
          )
        : null}
    </SpaceStage>
  );
}

export const TWIN_CRYSTALS_MOVIE: LessonMovie = {
  cues: CUES,
  Scene,
  poster: { cue: "rule", at: 1.5 },
};
