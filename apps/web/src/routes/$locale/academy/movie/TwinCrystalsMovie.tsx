import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { DoorOpen, RotateCcw } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, HintHand, noise, SceneButton } from "./props";
import { cameraAt, IdeaBulb, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type Palette } from "./stage";
import { backOut, clamp01, easeInOut, easeOut, lerp, type MovieCue } from "./timeline";

const DOOR1_RED = 6;
const DOOR1_BLUE = 9;
const DOOR1_LCM = 18;
const DOOR1_MAX_RED = 24;
const DOOR1_MAX_BLUE = 27;
const DOOR1_AXIS_MAX = 27;
const PREDICT_OPTIONS = [15, 18, 54] as const;

const DOOR2_RED = 4;
const DOOR2_BLUE = 10;
const DOOR2_LCM = 20;
const DOOR2_AXIS_MAX = 20;
const DOOR2_OPTIONS = [10, 14, 20, 40] as const;

const CAVE_FLOOR = 412;

const CRYSTALIA_PALETTE: Palette = {
  sky: ["#080D26", "#1E2B6B", "#5B8FD9"],
  hill: "#2B3F8A",
  ground: ["#3B4EA8", "#161F54"],
  crater: "#111842",
  shine: "#93C5FD",
  planet: ["#FDE68A", "#A855F7"],
};

const CUES: MovieCue[] = [
  {
    id: "caveIntro",
    say: {
      en: "Hi, I'm Ali, and this is Budi! We're inside a dark cave on Planet Crystalia.",
      id: "Halo, aku Ali, dan ini Budi! Kami di dalam gua gelap di Planet Kristalia.",
    },
    min: 6.8,
    sfx: [
      { at: 0.2, kind: "whoosh" },
      { at: 2.8, kind: "pop", step: 2 },
    ],
  },
  {
    id: "doorLocked",
    say: {
      en: "The exit door is shut tight! It only opens when these two crystals flash together.",
      id: "Pintu keluar tertutup rapat! Pintunya terbuka saat kedua kristal berkedip bersama.",
    },
    min: 7.2,
    sfx: [
      { at: 0.5, kind: "thud" },
      { at: 3.6, kind: "idea" },
    ],
  },
  {
    id: "zeroSync",
    say: {
      en: "Look! At zero seconds, both crystals flash at once. Then the timer starts!",
      id: "Lihat! Pada detik nol, kedua kristal berkedip bersamaan. Lalu waktu berjalan!",
    },
    min: 7.2,
    sfx: [
      { at: 1.0, kind: "tada" },
      { at: 4.0, kind: "pop", step: 0 },
    ],
  },
  {
    id: "crystalRhythm",
    say: {
      en: "The red triangle flashes every 6 seconds. The blue diamond flashes every 9 seconds.",
      id: "Segitiga merah berkedip tiap 6 detik. Berlian biru berkedip tiap 9 detik.",
    },
    min: 8.2,
    sfx: [
      { at: 1.2, kind: "pop", step: 2 },
      { at: 4.6, kind: "pop", step: 5 },
    ],
  },
  {
    id: "firstSix",
    say: {
      en: "At 6 seconds, only the red triangle flashes! The blue diamond stays dark.",
      id: "Di detik 6, hanya segitiga merah yang berkedip! Berlian biru masih gelap.",
    },
    min: 7.5,
    sfx: [
      { at: 2.2, kind: "pop", step: 4 },
      { at: 4.8, kind: "thud" },
    ],
  },
  {
    id: "firstNine",
    say: {
      en: "At 9 seconds, only the blue diamond flashes! Still not together. Let's stop here.",
      id: "Di detik 9, hanya berlian biru yang berkedip! Belum bersamaan. Kita berhenti di sini.",
    },
    min: 7.8,
    sfx: [
      { at: 2.2, kind: "pop", step: 7 },
      { at: 5.0, kind: "thud" },
    ],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: "When will both crystals flash together next? Make a prediction!",
      id: "Kapan kedua kristal akan berkedip bersama lagi? Coba tebak dulu!",
    },
    min: 6.5,
  },
  {
    id: "predictRight",
    say: {
      en: "Great prediction! Eighteen seconds! Now let's prove it on both crystal tracks.",
      id: "Tebakan hebat! Delapan belas detik! Sekarang ayo buktikan di kedua jalur kristal.",
    },
    min: 7.4,
    sfx: [
      { at: 0.1, kind: "tada" },
      { at: 2.6, kind: "idea" },
    ],
  },
  {
    id: "tracks",
    turn: true,
    say: {
      en: "Your turn! Step the red track by 6 and the blue track by 9 until both match, then open the door!",
      id: "Giliranmu! Langkahkan merah tiap 6 dan biru tiap 9 sampai bertemu, lalu buka pintunya!",
    },
    min: 7.2,
  },
  {
    id: "door1Open",
    say: {
      en: "Eighteen! Red goes 6, 12, 18, and blue goes 9, 18. Both flash together and the door opens!",
      id: "Delapan belas! Merah di 6, 12, 18, dan biru di 9, 18. Keduanya berkedip bersama dan pintu terbuka!",
    },
    min: 7.8,
    sfx: [
      { at: 0.1, kind: "tada" },
      { at: 1.8, kind: "whoosh" },
      { at: 4.5, kind: "idea" },
    ],
  },
  {
    id: "corridor",
    say: {
      en: "Look, Budi—one more door before the exit! This lock has two new crystals.",
      id: "Lihat, Budi—satu pintu lagi menuju jalan keluar! Kunci ini punya dua kristal baru.",
    },
    min: 7.2,
    sfx: [
      { at: 0.2, kind: "whoosh" },
      { at: 2.8, kind: "thud" },
    ],
  },
  {
    id: "door2Setup",
    say: {
      en: "Both flash at zero. The red triangle flashes every 4 seconds, and the blue diamond every 10 seconds.",
      id: "Keduanya berkedip di nol. Segitiga merah tiap 4 detik, dan berlian biru tiap 10 detik.",
    },
    min: 8.0,
    sfx: [
      { at: 0.4, kind: "tada" },
      { at: 2.8, kind: "pop", step: 2 },
      { at: 5.2, kind: "pop", step: 5 },
    ],
  },
  {
    id: "door2",
    turn: true,
    say: {
      en: "Try this one on your own! When do the 4-second and 10-second crystals next flash together?",
      id: "Coba selesaikan sendiri! Kapan kristal 4 detik dan 10 detik berkedip bersama lagi?",
    },
    min: 6.8,
  },
  {
    id: "door2Open",
    say: {
      en: "Twenty seconds! Red hits 4, 8, 12, 16, 20, and blue hits 10, 20. The final door is open!",
      id: "Dua puluh detik! Merah di 4, 8, 12, 16, 20, dan biru di 10, 20. Pintu terakhir terbuka!",
    },
    min: 8.0,
    sfx: [
      { at: 0.6, kind: "pop", step: 1 },
      { at: 1.1, kind: "pop", step: 2 },
      { at: 1.6, kind: "pop", step: 3 },
      { at: 2.1, kind: "pop", step: 4 },
      { at: 2.6, kind: "pop", step: 5 },
      { at: 3.1, kind: "tada" },
      { at: 4.2, kind: "whoosh" },
    ],
  },
  {
    id: "lightFills",
    say: {
      en: "Whoa, bright crystal light fills the whole cave! We made it out, Budi!",
      id: "Wah, cahaya kristal memenuhi seluruh gua! Kita berhasil keluar, Budi!",
    },
    min: 7.5,
    sfx: [
      { at: 0.3, kind: "tada" },
      { at: 2.6, kind: "idea" },
    ],
  },
  {
    id: "nameLcm",
    say: {
      en: "That first number both tracks share has a special name: the lowest common multiple, or LCM!",
      id: "Bilangan pertama yang sama di kedua jalur punya nama khusus: kelipatan persekutuan terkecil, atau KPK!",
    },
    min: 9.2,
    sfx: [
      { at: 0.4, kind: "idea" },
      { at: 4.2, kind: "tada" },
    ],
  },
  {
    id: "bye",
    say: {
      en: "To find the LCM, follow both multiples until they first match. Ready to practice? See you!",
      id: "Untuk mencari KPK, ikuti kelipatan keduanya hingga pertama kali bertemu. Siap berlatih? Sampai jumpa!",
    },
    min: 7.8,
    sfx: [{ at: 0.5, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  caveIntro: [1.04, 200, 224],
  doorLocked: [1.06, 200, 218],
  zeroSync: [1, 200, 220],
  lightFills: [1.03, 200, 218],
  nameLcm: [1, 200, 220],
};

const ALI_POSES: Record<string, AliPose> = {
  caveIntro: { left: 20, right: 145, look: { x: 0.6, y: -0.2 } },
  doorLocked: { left: 20, right: 115, mood: "puzzled", look: { x: 0.8, y: -0.5 } },
  zeroSync: { left: 40, right: 135, mood: "wow", look: { x: 0.6, y: -0.7 } },
  crystalRhythm: { left: 20, right: 115, look: { x: 0.7, y: -0.6 } },
  firstSix: { left: 20, right: 105, look: { x: 0.7, y: -0.5 } },
  firstNine: { left: 110, right: 35, mood: "puzzled", look: { x: 0.8, y: -0.5 } },
  predict: { left: 125, right: 30, mood: "puzzled", look: { x: 0.6, y: -0.6 } },
  predictRight: { left: 150, right: 150, mood: "wow", look: { x: 0.4, y: -0.5 } },
  tracks: { left: 25, right: 110, look: { x: 0.8, y: -0.6 } },
  door1Open: { left: 155, right: 155, mood: "wow", look: { x: 0.5, y: -0.5 } },
  corridor: { left: 30, right: 120, look: { x: 0.8, y: -0.4 } },
  door2Setup: { left: 25, right: 115, look: { x: 0.7, y: -0.6 } },
  door2: { left: 120, right: 35, mood: "puzzled", look: { x: 0.7, y: -0.6 } },
  door2Open: { left: 155, right: 155, mood: "wow", look: { x: 0.4, y: -0.5 } },
  lightFills: { left: 150, right: 150, mood: "wow", look: { x: 0, y: -0.5 } },
  nameLcm: { left: 30, right: 145, look: { x: 0.2, y: -0.7 } },
  bye: { left: 40, right: 148, look: { x: 0, y: 0 } },
};

type BudiMood = "happy" | "wow" | "puzzled";

/** Budi, Ali's Star Crew buddy in an emerald-trimmed explorer suit with a cave headlamp. Feet at (0, 0). */
function Budi({
  mood = "happy",
  left = 18,
  right = 18,
  look = { x: -0.5, y: -0.4 },
  lamp = 0,
  wall,
  calm,
}: {
  mood?: BudiMood;
  left?: number;
  right?: number;
  look?: { x: number; y: number };
  lamp?: number;
  wall: number;
  calm: boolean;
}) {
  const breathe = calm ? 0 : Math.sin(wall * 2.2 + 1.2);
  const sway = calm ? 0 : Math.sin(wall * 1.6 + 0.8) * 1.8;
  const spread = (angle: number) => (angle > 90 ? 90 + (angle - 90) * 0.65 : angle);

  const arm = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 18} -58) rotate(${-side * spread(angle)})`}>
      <line x1="0" y1="0" x2="0" y2="21" stroke="#D1FAE5" strokeWidth="12.5" strokeLinecap="round" />
      <line x1="0" y1="17" x2="0" y2="19" stroke="#10B981" strokeWidth="12.5" />
      <circle cx="0" cy="27" r="7" fill="#FBBF24" />
    </g>
  );

  return (
    <g>
      <ellipse cx="0" cy="2" rx="30" ry="5.5" fill="#0B1026" opacity="0.35" />
      <rect x="-26" y="-64" width="52" height="32" rx="9" fill="#0F766E" />
      <rect x="-17" y="-26" width="14" height="25" rx="6" fill="#A7F3D0" />
      <rect x="3" y="-26" width="14" height="25" rx="6" fill="#A7F3D0" />
      <rect x="-20" y="-8" width="18" height="10.5" rx="5" fill="#F59E0B" />
      <rect x="2" y="-8" width="18" height="10.5" rx="5" fill="#F59E0B" />
      {arm(-1, left)}
      <rect x="-21" y="-68" width="42" height="48" rx="15" fill="#ECFDF5" />
      <rect x="-21" y="-36" width="42" height="6" fill="#059669" />
      <polygon points="0,-59 7,-50 0,-41 -7,-50" fill="#34D399" />
      {arm(1, right)}

      <g transform={`translate(0 ${-104 + breathe * 0.8}) rotate(${mood === "puzzled" ? -8 : sway})`}>
        {/* Explorer antenna */}
        <line x1="16" y1="-34" x2="22" y2="-49" stroke="#10B981" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="23" cy="-51" r="4.5" fill="#FBBF24" />

        {/* Soft cave headlamp cone when cave is dark */}
        {lamp > 0.02 ? (
          <path
            d="M0 -34 L-88 -120 L26 -140 Z"
            fill="#FEF08A"
            opacity={0.14 * lamp}
            pointerEvents="none"
          />
        ) : null}

        <circle r="36" fill="#ECFDF5" />
        <path d="M-36 0 A36 36 0 0 0 36 0 C31 19 16 28 0 28 C-16 28 -31 19 -36 0 Z" fill="#D1FAE5" />
        <rect x="-41" y="-8" width="8.5" height="17" rx="4" fill="#059669" />
        <rect x="32.5" y="-8" width="8.5" height="17" rx="4" fill="#059669" />
        {/* Headlamp housing */}
        <rect x="-9" y="-39" width="18" height="9" rx="4.5" fill="#047857" />
        <circle cx="0" cy="-34.5" r="3.6" fill={lamp > 0.05 ? "#FEF08A" : "#6EE7B7"} />

        <rect x="-19" y="31" width="38" height="7.5" rx="3.75" fill="#059669" />
        <rect x="-27" y="-18" width="54" height="39" rx="19" fill="#0F172A" />

        <g transform={`translate(${look.x * 4.5} ${1 + look.y * 2.5})`}>
          {mood === "puzzled" ? (
            <g>
              <path d="M-6 -7 C-6 -15 7 -15 7 -7 C7 -1 0 -1 0 5" fill="none" stroke="#FBBF24" strokeWidth="4.5" strokeLinecap="round" />
              <circle cx="0" cy="12" r="2.8" fill="#FBBF24" />
            </g>
          ) : mood === "wow" ? (
            <path
              d="M0 -13 V-6 M0 6 V13 M-14 0 H-7 M7 0 H14 M-9 -9 L-5 -5 M9 -9 L5 -5 M-9 9 L-5 5 M9 9 L5 5"
              fill="none"
              stroke="#34D399"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          ) : (
            <polygon
              points="0,-12 10,0 0,12 -10,0"
              fill="#34D399"
              opacity={!calm && (wall + 1.4) % 4.1 < 0.13 ? 0.45 : 1}
            />
          )}
        </g>
        <path d="M-20 -4 A13 10 0 0 1 -10 -12" fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="2.8" strokeLinecap="round" />
      </g>
    </g>
  );
}

/** Distinct non-color-alone crystal icon: Ruby Triangle (▲), Sapphire Diamond (◆), or Gold Sync Star (★). */
function CrystalIcon({
  kind,
  x,
  y,
  r = 16,
  lit = 1,
  wall = 0,
  calm = false,
}: {
  kind: "red" | "blue" | "sync";
  x: number;
  y: number;
  r?: number;
  lit?: number;
  wall?: number;
  calm?: boolean;
}) {
  const pulse = calm ? 1 : 1 + Math.sin(wall * 7) * 0.06 * lit;
  if (kind === "red") {
    return (
      <g transform={`translate(${x} ${y}) scale(${pulse})`}>
        {lit > 0.05 ? (
          <>
            <circle r={r * 1.95} fill="#FB7185" opacity={0.28 * lit} />
            <polygon
              points={`0,${-r * 1.45} ${r * 1.32},${r * 1.05} ${-r * 1.32},${r * 1.05}`}
              fill="none"
              stroke="#FDA4AF"
              strokeWidth="2"
              opacity={0.75 * lit}
            />
          </>
        ) : null}
        <polygon
          points={`0,${-r} ${r * 0.92},${r * 0.78} ${-r * 0.92},${r * 0.78}`}
          fill={lit > 0.05 ? "#F43F5E" : "#4C1D30"}
          stroke={lit > 0.05 ? "#FFE4E6" : "#9F1239"}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <polygon
          points={`0,${-r * 0.65} ${r * 0.42},${r * 0.42} ${-r * 0.42},${r * 0.42}`}
          fill={lit > 0.05 ? "#FDA4AF" : "#881337"}
          opacity={lit > 0.05 ? 0.85 : 0.45}
        />
      </g>
    );
  }
  if (kind === "blue") {
    return (
      <g transform={`translate(${x} ${y}) scale(${pulse})`}>
        {lit > 0.05 ? (
          <>
            <circle r={r * 1.95} fill="#38BDF8" opacity={0.28 * lit} />
            <polygon
              points={`0,${-r * 1.45} ${r * 1.35},0 0,${r * 1.45} ${-r * 1.35},0`}
              fill="none"
              stroke="#BAE6FD"
              strokeWidth="2"
              strokeDasharray="4 3"
              opacity={0.8 * lit}
            />
          </>
        ) : null}
        <polygon
          points={`0,${-r} ${r * 0.88},0 0,${r} ${-r * 0.88},0`}
          fill={lit > 0.05 ? "#0EA5E9" : "#102A43"}
          stroke={lit > 0.05 ? "#E0F2FE" : "#0369A1"}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <polygon
          points={`0,${-r * 0.58} ${r * 0.46},0 0,${r * 0.58} ${-r * 0.46},0`}
          fill={lit > 0.05 ? "#BAE6FD" : "#075985"}
          opacity={lit > 0.05 ? 0.88 : 0.45}
        />
      </g>
    );
  }
  const starPts = Array.from({ length: 16 }, (_, i) => {
    const rad = i % 2 === 0 ? r : r * 0.48;
    const a = (i * Math.PI) / 8;
    return `${(Math.sin(a) * rad).toFixed(2)},${(-Math.cos(a) * rad).toFixed(2)}`;
  }).join(" ");
  return (
    <g transform={`translate(${x} ${y}) scale(${pulse})`}>
      <circle r={r * 1.8} fill="#FDE047" opacity={0.32 * lit} />
      <polygon points={starPts} fill="#FBBF24" stroke="#FFFBEB" strokeWidth="2" strokeLinejoin="round" />
    </g>
  );
}

/** Cave cavern walls, glowing wall gems, and sliding stone exit door with an open archway cutout. */
function CaveBackdrop({
  doorNum,
  doorOpen,
  caveLight,
  redLit,
  blueLit,
  syncLit,
  wall,
  calm,
}: {
  doorNum: 1 | 2;
  doorOpen: number;
  caveLight: number;
  redLit: number;
  blueLit: number;
  syncLit: number;
  wall: number;
  calm: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const archW = 104;
  const archTop = 82;
  const archSpring = 180;
  const archBottom = CAVE_FLOOR;
  const archPath = `M ${200 - archW} ${archBottom} V ${archSpring} A ${archW} ${archSpring - archTop} 0 0 1 ${200 + archW} ${archSpring} V ${archBottom} Z`;
  const slide = easeInOut(clamp01(doorOpen)) * (archW - 6);
  const doorBase = doorNum === 1 ? "#1E293B" : "#292524";
  const doorTrim = doorNum === 1 ? "#475569" : "#78716C";
  const runeStroke = doorNum === 1 ? "#38BDF8" : "#F59E0B";

  return (
    <g>
      <defs>
        <clipPath id={`${uid}arch`}>
          <path d={archPath} />
        </clipPath>
        <radialGradient id={`${uid}sun`} cx="0.5" cy="0.45" r="0.65">
          <stop offset="0" stopColor="#FEF08A" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#38BDF8" stopOpacity="0.38" />
          <stop offset="1" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}rock`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={caveLight > 0.5 ? "#1E2B58" : "#0D132B"} />
          <stop offset="1" stopColor={caveLight > 0.5 ? "#172047" : "#070B1A"} />
        </linearGradient>
      </defs>

      {/* Sunlight rays pouring through the open doorway */}
      {doorOpen > 0.02 ? (
        <g opacity={clamp01(doorOpen * 0.85 + caveLight * 0.6)}>
          <ellipse cx="200" cy="230" rx={140 + caveLight * 320} ry={180 + caveLight * 240} fill={`url(#${uid}sun)`} />
          <polygon
            points={`126,110 274,110 ${420 + caveLight * 240},${CAVE_FLOOR + 40} ${-20 - caveLight * 240},${CAVE_FLOOR + 40}`}
            fill="#FEF08A"
            opacity={0.16 + caveLight * 0.28}
          />
        </g>
      ) : null}

      {/* Sliding stone double-doors clipped cleanly inside the archway */}
      <g clipPath={`url(#${uid}arch)`}>
        {/* Left slab */}
        <g transform={`translate(${-slide} 0)`}>
          <rect x={200 - archW - 4} y={archTop - 4} width={archW + 4} height={archBottom - archTop + 8} fill={doorBase} stroke={doorTrim} strokeWidth="3" />
          <path d={`M ${200 - archW + 18} 160 V 365 M ${200 - 34} 130 V 375`} stroke={doorTrim} strokeWidth="2" opacity="0.45" />
          <path d={`M ${200 - 66} 186 L ${200 - 18} 224 L ${200 - 66} 262`} fill="none" stroke={runeStroke} strokeWidth="2.5" opacity={0.35 + redLit * 0.55} />
        </g>
        {/* Right slab */}
        <g transform={`translate(${slide} 0)`}>
          <rect x="200" y={archTop - 4} width={archW + 4} height={archBottom - archTop + 8} fill={doorBase} stroke={doorTrim} strokeWidth="3" />
          <path d={`M ${200 + archW - 18} 160 V 365 M ${200 + 34} 130 V 375`} stroke={doorTrim} strokeWidth="2" opacity="0.45" />
          <path d={`M ${200 + 66} 186 L ${200 + 18} 224 L ${200 + 66} 262`} fill="none" stroke={runeStroke} strokeWidth="2.5" opacity={0.35 + blueLit * 0.55} />
        </g>
        {/* Center lock medallion (splits/fades as doors open) */}
        {doorOpen < 0.85 ? (
          <g opacity={1 - clamp01(doorOpen * 1.4)}>
            <circle cx="200" cy="224" r="32" fill="#0B122B" stroke={syncLit > 0.2 ? "#FBBF24" : doorTrim} strokeWidth="4" />
            {syncLit > 0.2 ? (
              <CrystalIcon kind="sync" x={200} y={224} r={18} lit={syncLit} wall={wall} calm={calm} />
            ) : (
              <g>
                <polygon points="188,215 196,232 180,232" fill={redLit > 0.2 ? "#F43F5E" : "#64748B"} />
                <polygon points="212,214 220,224 212,234 204,224" fill={blueLit > 0.2 ? "#38BDF8" : "#64748B"} />
              </g>
            )}
          </g>
        ) : null}
      </g>

      {/* Cave stone wall surrounding the archway cutout (evenodd keeps doorway open to SpaceStage sky!) */}
      <path
        d={`M -1600 -500 H 2000 V 900 H -1600 Z ${archPath}`}
        fill={`url(#${uid}rock)`}
        fillRule="evenodd"
      />

      {/* Archway carved rim */}
      <path
        d={archPath}
        fill="none"
        stroke={syncLit > 0.2 || caveLight > 0.3 ? "#FBBF24" : "#334155"}
        strokeWidth="7"
        strokeLinejoin="round"
        opacity={0.75 + caveLight * 0.25}
      />

      {/* Jagged cave ceiling silhouette hanging down smoothly across all aspect ratios */}
      <path
        d="M -600 -360 H 1000 V -6 L 620 26 L 565 -8 L 510 38 L 455 -4 L 405 42 L 352 -6 L 295 28 L 245 -10 L 200 22 L 155 -10 L 105 28 L 48 -6 L -5 42 L -55 -4 L -110 38 L -165 -8 L -220 26 L -600 -6 Z"
        fill={caveLight > 0.4 ? "#27366E" : "#111A3D"}
        opacity="0.92"
      />

      {/* Decorative ambient cave crystal clusters on left & right walls */}
      {[
        { x: -130, y: 310, color: "#A855F7", s: 1.15 },
        { x: -45, y: 265, color: "#22D3EE", s: 0.9 },
        { x: 26, y: 330, color: "#818CF8", s: 0.78 },
        { x: 374, y: 328, color: "#38BDF8", s: 0.78 },
        { x: 455, y: 268, color: "#A855F7", s: 0.95 },
        { x: 540, y: 315, color: "#F472B6", s: 1.1 },
      ].map((c, i) => {
        const glow = 0.28 + caveLight * 0.65 + (calm ? 0 : Math.sin(wall * 2.2 + i) * 0.08);
        return (
          <g key={i} transform={`translate(${c.x} ${c.y}) scale(${c.s})`} opacity={clamp01(glow)}>
            <polygon points="-14,22 -6,-18 4,22" fill={c.color} />
            <polygon points="0,22 10,-28 20,22" fill={c.color} opacity="0.88" />
            <polygon points="-24,22 -18,-4 -10,22" fill={c.color} opacity="0.72" />
          </g>
        );
      })}

      {/* Cave floor slab */}
      <path
        d={`M -1600 ${CAVE_FLOOR} H 2000 V 900 H -1600 Z`}
        fill={caveLight > 0.4 ? "#1E2D63" : "#0E1633"}
      />
      <line
        x1="-1600"
        y1={CAVE_FLOOR}
        x2="2000"
        y2={CAVE_FLOOR}
        stroke={caveLight > 0.3 ? "#67E8F9" : "#334155"}
        strokeWidth="3"
        opacity="0.7"
      />

      {/* Warm light wash across the entire cavern once light fills the cave */}
      {caveLight > 0.02 ? (
        <rect
          x="-1600"
          y="-500"
          width="3600"
          height="1400"
          fill="#FEF08A"
          opacity={caveLight * 0.14}
          pointerEvents="none"
        />
      ) : null}

      {/* Ambient sparkle motes when light fills the cave */}
      {caveLight > 0.05
        ? Array.from({ length: 24 }, (_, i) => {
            const mx = -140 + noise(i, 11) * 680;
            const my = 30 + noise(i, 12) * 350 - (calm ? 0 : ((wall * 14 + i * 17) % 40));
            return (
              <circle
                key={i}
                cx={mx}
                cy={my}
                r={1.6 + noise(i, 13) * 2.2}
                fill={i % 2 === 0 ? "#FEF08A" : "#A5F3FC"}
                opacity={caveLight * (0.35 + 0.55 * Math.abs(Math.sin(wall * 3 + i)))}
              />
            );
          })
        : null}
    </g>
  );
}

/** Header cards showing both crystals with explicit shape + text + interval, plus center timer/lock pill. */
function CrystalHeader({
  boardLeft,
  boardRight,
  redStep,
  blueStep,
  redLit,
  blueLit,
  centerText,
  centerGold,
  wall,
  calm,
}: {
  boardLeft: number;
  boardRight: number;
  redStep: number;
  blueStep: number;
  redLit: number;
  blueLit: number;
  centerText: string;
  centerGold: boolean;
  wall: number;
  calm: boolean;
}) {
  const { t } = useTranslation("academy");
  const totalW = boardRight - boardLeft;
  const centerW = 62;
  const gap = 8;
  const cardW = Math.max(134, (totalW - centerW - gap * 2) / 2);
  const leftX = 200 - centerW / 2 - gap - cardW;
  const rightX = 200 + centerW / 2 + gap;
  const topY = 52;
  const cardH = 66;
  const midY = topY + cardH / 2;

  return (
    <g>
      {/* Red Triangle Crystal card */}
      <rect
        x={leftX}
        y={topY}
        width={cardW}
        height={cardH}
        rx="16"
        fill="#1E1028"
        fillOpacity="0.94"
        stroke={redLit > 0.1 ? "#FB7185" : "#881337"}
        strokeWidth={redLit > 0.1 ? 3 : 2}
      />
      <CrystalIcon kind="red" x={leftX + 28} y={midY + 1} r={14} lit={redLit} wall={wall} calm={calm} />
      <text x={leftX + 52} y={topY + 27} fontSize="15" fontWeight="800" fill="#FFE4E6">
        {t("movie.twinCrystals.redCrystal")}
      </text>
      <text x={leftX + 52} y={topY + 49} fontSize="13.5" fontWeight="700" fill="#FDA4AF">
        {t("movie.twinCrystals.everySeconds", { n: redStep })}
      </text>

      {/* Center clock / lock pill */}
      <rect
        x={200 - centerW / 2}
        y={topY + 8}
        width={centerW}
        height={cardH - 16}
        rx="14"
        fill={centerGold ? "#FBBF24" : "#0B132B"}
        stroke={centerGold ? "#FFFBEB" : "#38BDF8"}
        strokeWidth="2.5"
      />
      <text
        x="200"
        y={midY + 1}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={centerText.length > 4 ? 14 : 18}
        fontWeight="900"
        fill={centerGold ? "#0B1026" : "#FFFFFF"}
      >
        {centerText}
      </text>

      {/* Blue Diamond Crystal card */}
      <rect
        x={rightX}
        y={topY}
        width={cardW}
        height={cardH}
        rx="16"
        fill="#0A1E36"
        fillOpacity="0.94"
        stroke={blueLit > 0.1 ? "#38BDF8" : "#075985"}
        strokeWidth={blueLit > 0.1 ? 3 : 2}
      />
      <CrystalIcon kind="blue" x={rightX + 28} y={midY} r={14} lit={blueLit} wall={wall} calm={calm} />
      <text x={rightX + 52} y={topY + 27} fontSize="15" fontWeight="800" fill="#E0F2FE">
        {t("movie.twinCrystals.blueCrystal")}
      </text>
      <text x={rightX + 52} y={topY + 49} fontSize="13.5" fontWeight="700" fill="#7DD3FC">
        {t("movie.twinCrystals.everySeconds", { n: blueStep })}
      </text>
    </g>
  );
}

/** One node on the Red Triangle or Blue Diamond track. */
function TrackNode({
  kind,
  x,
  y,
  value,
  matched,
  ghost = false,
}: {
  kind: "red" | "blue";
  x: number;
  y: number;
  value: number;
  matched: boolean;
  ghost?: boolean;
}) {
  if (ghost) {
    return kind === "red" ? (
      <polygon
        points={`${x},${y - 14} ${x + 14},${y + 11} ${x - 14},${y + 11}`}
        fill="#1E1028"
        fillOpacity="0.65"
        stroke="#FB7185"
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
    ) : (
      <polygon
        points={`${x},${y - 15} ${x + 15},${y} ${x},${y + 15} ${x - 15},${y}`}
        fill="#0A1E36"
        fillOpacity="0.65"
        stroke="#38BDF8"
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
    );
  }
  const fill = matched ? "#FBBF24" : kind === "red" ? "#F43F5E" : "#0EA5E9";
  const stroke = matched ? "#FFFBEB" : "#FFFFFF";
  const textFill = matched ? "#0B1026" : "#FFFFFF";
  return (
    <g>
      {kind === "red" ? (
        <polygon
          points={`${x},${y - 18} ${x + 18},${y + 13} ${x - 18},${y + 13}`}
          fill={fill}
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      ) : (
        <polygon
          points={`${x},${y - 18} ${x + 18},${y} ${x},${y + 18} ${x - 18},${y}`}
          fill={fill}
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}
      <text
        x={x}
        y={kind === "red" ? y + 3 : y + 1}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={value >= 10 ? 12.5 : 14}
        fontWeight="900"
        fill={textFill}
      >
        {value}
      </text>
    </g>
  );
}

/** High-contrast Twin Crystal Tracks slate used for intro demo, prediction, hands-on tracks, and Door 2. */
function TwinTracksBoard({
  boardLeft,
  boardRight,
  redStep,
  blueStep,
  axisMax,
  redValues,
  blueValues,
  syncValue,
  mysteryFrom,
  hintMarker,
  interactive,
  redNext,
  blueNext,
  onStepRed,
  onStepBlue,
  showHintHand,
  wall,
  calm,
}: {
  boardLeft: number;
  boardRight: number;
  redStep: number;
  blueStep: number;
  axisMax: number;
  redValues: number[];
  blueValues: number[];
  syncValue: number | null;
  mysteryFrom: number | null;
  hintMarker: { kind: "skip" | "earlier" | "blueOnly"; value: number } | null;
  interactive: boolean;
  redNext: number | null;
  blueNext: number | null;
  onStepRed?: () => void;
  onStepBlue?: () => void;
  showHintHand?: boolean;
  wall: number;
  calm: boolean;
}) {
  const { t } = useTranslation("academy");
  const topY = 130;
  const boardH = 166;
  const redY = 178;
  const blueY = 252;
  const trackStart = boardLeft + 90;
  const trackEnd = boardRight - 22;
  const xAt = (n: number) => trackStart + (n / axisMax) * (trackEnd - trackStart);

  const redGhosts = interactive
    ? Array.from({ length: Math.floor(DOOR1_MAX_RED / redStep) }, (_, i) => (i + 1) * redStep).filter(
        (v) => !redValues.includes(v)
      )
    : [];
  const blueGhosts = interactive
    ? Array.from({ length: Math.floor(DOOR1_MAX_BLUE / blueStep) }, (_, i) => (i + 1) * blueStep).filter(
        (v) => !blueValues.includes(v)
      )
    : [];

  return (
    <g>
      <rect
        x={boardLeft}
        y={topY}
        width={boardRight - boardLeft}
        height={boardH}
        rx="18"
        fill="#081026"
        fillOpacity="0.94"
        stroke={syncValue !== null && syncValue > 0 ? "#FBBF24" : "#38BDF8"}
        strokeOpacity={syncValue !== null && syncValue > 0 ? 0.95 : 0.65}
        strokeWidth="2.5"
      />

      {/* Row left-hand shape+step badges (never color alone!) */}
      <g>
        <rect x={boardLeft + 8} y={redY - 16} width="54" height="32" rx="10" fill="#881337" stroke="#FB7185" strokeWidth="1.8" />
        <polygon points={`${boardLeft + 19},${redY - 5.5} ${boardLeft + 24.5},${redY + 4.5} ${boardLeft + 13.5},${redY + 4.5}`} fill="#FFE4E6" />
        <text x={boardLeft + 44} y={redY + 0.5} textAnchor="middle" dominantBaseline="central" fontSize="12.5" fontWeight="800" fill="#FFFFFF">
          +{redStep}
        </text>
      </g>
      <g>
        <rect x={boardLeft + 8} y={blueY - 16} width="54" height="32" rx="10" fill="#075985" stroke="#38BDF8" strokeWidth="1.8" />
        <polygon points={`${boardLeft + 19},${blueY - 5.5} ${boardLeft + 24.5},${blueY} ${boardLeft + 19},${blueY + 5.5} ${boardLeft + 13.5},${blueY}`} fill="#E0F2FE" />
        <text x={boardLeft + 44} y={blueY + 0.5} textAnchor="middle" dominantBaseline="central" fontSize="12.5" fontWeight="800" fill="#FFFFFF">
          +{blueStep}
        </text>
      </g>

      {/* Track rails */}
      <line x1={trackStart} y1={redY} x2={trackEnd} y2={redY} stroke="#FB7185" strokeOpacity="0.35" strokeWidth="4" strokeLinecap="round" />
      <line x1={trackStart} y1={blueY} x2={trackEnd} y2={blueY} stroke="#38BDF8" strokeOpacity="0.35" strokeWidth="4" strokeLinecap="round" />

      {/* Vertical sync guide at 0 */}
      <line x1={xAt(0)} y1={redY - 18} x2={xAt(0)} y2={blueY + 18} stroke="#FBBF24" strokeOpacity="0.45" strokeWidth="2.5" strokeDasharray="4 4" />

      {/* Mystery zone ahead during prediction / Door 2 */}
      {mysteryFrom !== null ? (
        <g>
          <rect
            x={xAt(mysteryFrom) + 12}
            y={topY + 12}
            width={Math.max(40, trackEnd - xAt(mysteryFrom) - 6)}
            height={boardH - 24}
            rx="12"
            fill="#172554"
            fillOpacity="0.45"
            stroke="#FBBF24"
            strokeOpacity="0.5"
            strokeWidth="2"
            strokeDasharray="6 5"
          />
          {!hintMarker ? (
            <text
              x={(xAt(mysteryFrom) + 12 + trackEnd + 6) / 2}
              y={(redY + blueY) / 2 + 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="34"
              fontWeight="900"
              fill="#FBBF24"
              opacity={calm ? 0.95 : 0.72 + 0.25 * Math.sin(wall * 3.5)}
            >
              ?
            </text>
          ) : null}
        </g>
      ) : null}

      {/* Visual wrong-answer hint overlays (without ever spoiling the answer!) */}
      {hintMarker?.kind === "skip" ? (
        <g>
          <line
            x1={xAt(Math.min(axisMax - 1.5, hintMarker.value))}
            y1={topY + 18}
            x2={xAt(Math.min(axisMax - 1.5, hintMarker.value))}
            y2={topY + boardH - 18}
            stroke="#FBBF24"
            strokeWidth="2.5"
            strokeDasharray="5 4"
          />
          <rect
            x={xAt(Math.min(axisMax - 1.5, hintMarker.value)) - 44}
            y={(redY + blueY) / 2 - 15}
            width="88"
            height="30"
            rx="15"
            fill="#FBBF24"
          />
          <text
            x={xAt(Math.min(axisMax - 1.5, hintMarker.value))}
            y={(redY + blueY) / 2 + 1}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="12.5"
            fontWeight="900"
            fill="#0B1026"
          >
            ✕ {t("movie.twinCrystals.notOnTrack", { value: hintMarker.value })}
          </text>
        </g>
      ) : null}

      {hintMarker?.kind === "blueOnly" ? (
        <g>
          {/* Show red jumping 4 → 8 → 12 right over 10! */}
          {[4, 8, 12].map((v, idx) => (
            <g key={v}>
              {idx > 0 ? (
                <path
                  d={`M ${xAt(v - 4)} ${redY - 12} Q ${(xAt(v - 4) + xAt(v)) / 2} ${redY - 34} ${xAt(v)} ${redY - 12}`}
                  fill="none"
                  stroke="#FDA4AF"
                  strokeWidth="2.5"
                  strokeDasharray="4 3"
                />
              ) : null}
              <TrackNode kind="red" x={xAt(v)} y={redY} value={v} matched={false} />
            </g>
          ))}
          <rect x={xAt(10) - 44} y={(redY + blueY) / 2 - 14} width="88" height="28" rx="14" fill="#FBBF24" />
          <text x={xAt(10)} y={(redY + blueY) / 2 + 1} textAnchor="middle" dominantBaseline="central" fontSize="12" fontWeight="900" fill="#0B1026">
            ✕ {t("movie.twinCrystals.notOnTrack", { value: 10 })}
          </text>
        </g>
      ) : null}

      {hintMarker?.kind === "earlier" ? (
        <g>
          <rect x={trackEnd - 118} y={(redY + blueY) / 2 - 22} width="114" height="44" rx="14" fill="#FBBF24" />
          <text x={trackEnd - 61} y={(redY + blueY) / 2 - 5} textAnchor="middle" dominantBaseline="central" fontSize="13.5" fontWeight="900" fill="#0B1026">
            → {hintMarker.value} ★
          </text>
          <text x={trackEnd - 61} y={(redY + blueY) / 2 + 12} textAnchor="middle" dominantBaseline="central" fontSize="11.5" fontWeight="800" fill="#0B1026">
            {t("movie.twinCrystals.earlierQuestion")}
          </text>
        </g>
      ) : null}

      {/* Golden vertical sync pillar when both tracks match at > 0 */}
      {syncValue !== null && syncValue > 0 ? (() => {
        const syncLabel = `★ ${t("movie.twinCrystals.syncBadge")}`;
        const syncW = Math.max(76, syncLabel.length * 8.4 + 20);
        return (
          <g>
            <rect
              x={xAt(syncValue) - 24}
              y={topY + 8}
              width="48"
              height={boardH - 16}
              rx="14"
              fill="#FBBF24"
              opacity={0.22}
            />
            <line x1={xAt(syncValue)} y1={redY} x2={xAt(syncValue)} y2={blueY} stroke="#FBBF24" strokeWidth="5" />
            <rect x={xAt(syncValue) - syncW / 2} y={(redY + blueY) / 2 - 12} width={syncW} height="24" rx="12" fill="#FBBF24" stroke="#FFFBEB" strokeWidth="2" />
            <text
              x={xAt(syncValue)}
              y={(redY + blueY) / 2 + 0.5}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="11.5"
              fontWeight="900"
              fill="#0B1026"
            >
              {syncLabel}
            </text>
          </g>
        );
      })() : null}

      {/* Curved jump arcs for Red track */}
      {redValues.slice(1).map((v) => {
        const prev = v - redStep;
        const x1 = xAt(prev);
        const x2 = xAt(v);
        return (
          <path
            key={`ra-${v}`}
            d={`M ${x1} ${redY - 12} Q ${(x1 + x2) / 2} ${redY - 36} ${x2} ${redY - 12}`}
            fill="none"
            stroke="#FB7185"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        );
      })}

      {/* Curved jump arcs for Blue track */}
      {blueValues.slice(1).map((v) => {
        const prev = v - blueStep;
        const x1 = xAt(prev);
        const x2 = xAt(v);
        return (
          <path
            key={`ba-${v}`}
            d={`M ${x1} ${blueY + 13} Q ${(x1 + x2) / 2} ${blueY + 37} ${x2} ${blueY + 13}`}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        );
      })}

      {/* Ghost slots in interactive mode (with next slot clickable/keyboard accessible!) */}
      {redGhosts.map((v) => {
        const cx = xAt(v);
        if (v === redNext && onStepRed) {
          return (
            <SceneButton
              key={`rg-${v}`}
              label={t("movie.twinCrystals.stepRedAria", { step: redStep, next: v })}
              onPress={onStepRed}
              data-testid="step-red-node"
            >
              <rect x={cx - 24} y={redY - 24} width="48" height="48" fill="transparent" />
              <circle cx={cx} cy={redY} r={19} fill="#FB7185" opacity={calm ? 0.2 : 0.14 + 0.14 * Math.sin(wall * 5)} />
              <TrackNode kind="red" x={cx} y={redY} value={v} matched={false} ghost />
            </SceneButton>
          );
        }
        return <TrackNode key={`rg-${v}`} kind="red" x={cx} y={redY} value={v} matched={false} ghost />;
      })}

      {blueGhosts.map((v) => {
        const cx = xAt(v);
        if (v === blueNext && onStepBlue) {
          return (
            <SceneButton
              key={`bg-${v}`}
              label={t("movie.twinCrystals.stepBlueAria", { step: blueStep, next: v })}
              onPress={onStepBlue}
              data-testid="step-blue-node"
            >
              <rect x={cx - 24} y={blueY - 24} width="48" height="48" fill="transparent" />
              <circle cx={cx} cy={blueY} r={19} fill="#38BDF8" opacity={calm ? 0.2 : 0.14 + 0.14 * Math.sin(wall * 5 + 1.5)} />
              <TrackNode kind="blue" x={cx} y={blueY} value={v} matched={false} ghost />
            </SceneButton>
          );
        }
        return <TrackNode key={`bg-${v}`} kind="blue" x={cx} y={blueY} value={v} matched={false} ghost />;
      })}

      {/* Lit Red nodes */}
      {redValues.map((v) => (
        <TrackNode key={`r-${v}`} kind="red" x={xAt(v)} y={redY} value={v} matched={v === 0 || v === syncValue} />
      ))}

      {/* Lit Blue nodes */}
      {blueValues.map((v) => (
        <TrackNode key={`b-${v}`} kind="blue" x={xAt(v)} y={blueY} value={v} matched={v === 0 || v === syncValue} />
      ))}

      {/* Pointing hand nudge on first interactive step */}
      {showHintHand && redNext !== null ? (
        <g transform={`translate(${xAt(redNext)} ${redY + 12}) scale(0.68)`}>
          <HintHand x={0} y={0} press={calm ? 0 : Math.abs(Math.sin(wall * 3.2))} />
        </g>
      ) : null}
    </g>
  );
}

/** Radiant LCM / KPK summary card shown once light fills the cave. */
function LcmSummaryCard({
  boardLeft,
  boardRight,
  scale,
}: {
  boardLeft: number;
  boardRight: number;
  scale: number;
}) {
  const { t } = useTranslation("academy");
  if (scale <= 0.01) return null;
  const w = Math.min(440, boardRight - boardLeft);
  const left = 200 - w / 2;
  return (
    <g transform={`translate(200 148) scale(${scale}) translate(-200 -148)`}>
      <rect
        x={left}
        y="46"
        width={w}
        height="204"
        rx="22"
        fill="#0B132B"
        fillOpacity="0.95"
        stroke="#FBBF24"
        strokeWidth="3.5"
      />
      <rect x="148" y="60" width="104" height="34" rx="17" fill="#FBBF24" />
      <text x="200" y="78" textAnchor="middle" dominantBaseline="central" fontSize="20" fontWeight="900" fill="#0B1026">
        ★ {t("movie.twinCrystals.lcmAbbr")} ★
      </text>
      <text x="200" y="114" textAnchor="middle" dominantBaseline="central" fontSize="15.5" fontWeight="800" fill="#FEF08A">
        {t("movie.twinCrystals.lcmFull")}
      </text>

      {/* Pair 1: 6 & 9 -> 18 */}
      <rect x={left + 14} y="132" width={w - 28} height="46" rx="12" fill="#172554" stroke="#38BDF8" strokeOpacity="0.55" strokeWidth="1.8" />
      <text x={left + 22} y="149" fontSize="12.5" fontWeight="800" fill="#FDA4AF">
        ▲ 6, 12, 18
      </text>
      <text x={left + 22} y="168" fontSize="12.5" fontWeight="800" fill="#7DD3FC">
        ◆ 9, 18
      </text>
      <rect x={left + w - 156} y="140" width="134" height="30" rx="15" fill="#FBBF24" />
      <text x={left + w - 89} y="156" textAnchor="middle" dominantBaseline="central" fontSize="12.5" fontWeight="900" fill="#0B1026">
        {t("movie.twinCrystals.lcmPair", { a: 6, b: 9, ans: 18 })}
      </text>

      {/* Pair 2: 4 & 10 -> 20 */}
      <rect x={left + 14} y="188" width={w - 28} height="46" rx="12" fill="#172554" stroke="#38BDF8" strokeOpacity="0.55" strokeWidth="1.8" />
      <text x={left + 22} y="205" fontSize="12.5" fontWeight="800" fill="#FDA4AF">
        ▲ 4, 8, 12, 16, 20
      </text>
      <text x={left + 22} y="224" fontSize="12.5" fontWeight="800" fill="#7DD3FC">
        ◆ 10, 20
      </text>
      <rect x={left + w - 156} y="196" width="134" height="30" rx="15" fill="#FBBF24" />
      <text x={left + w - 89} y="212" textAnchor="middle" dominantBaseline="central" fontSize="12.5" fontWeight="900" fill="#0B1026">
        {t("movie.twinCrystals.lcmPair", { a: 4, b: 10, ans: 20 })}
      </text>
    </g>
  );
}

function ChoiceControls({
  options,
  wrong,
  onPick,
}: {
  options: readonly number[];
  wrong: number[];
  onPick: (value: number) => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2.5 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      {options.map((value) => {
        const tried = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-label={t("movie.twinCrystals.secondsLabel", { n: value })}
            aria-disabled={tried}
            onClick={() => onPick(value)}
            className={`inline-flex min-h-12 min-w-20 cursor-pointer items-center justify-center rounded-2xl border-2 px-4 text-lg font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-[#FBBF24] ${
              tried
                ? "cursor-default border-slate-500/60 bg-slate-800/80 text-slate-400 line-through opacity-55"
                : "border-white/90 bg-[#22D3EE] text-[#0B1026] hover:bg-[#67E8F9]"
            }`}
          >
            {t("movie.twinCrystals.secondsChoice", { n: value })}
          </button>
        );
      })}
    </div>
  );
}

function TrackControls({
  red,
  blue,
  matched,
  calm,
  onRed,
  onBlue,
  onReset,
  onOpen,
}: {
  red: number;
  blue: number;
  matched: boolean;
  calm: boolean;
  onRed: () => void;
  onBlue: () => void;
  onReset: () => void;
  onOpen: () => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <button
        type="button"
        onClick={onRed}
        className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 border-[#FDA4AF] bg-[#BE123C] px-3.5 text-sm font-extrabold text-white hover:bg-[#E11D48] focus-visible:outline-3 focus-visible:outline-[#FBBF24]"
      >
        <span aria-hidden="true">▲</span>
        {t("movie.twinCrystals.redStep", { step: DOOR1_RED })}
      </button>
      <button
        type="button"
        onClick={onBlue}
        className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 border-[#7DD3FC] bg-[#0369A1] px-3.5 text-sm font-extrabold text-white hover:bg-[#0284C7] focus-visible:outline-3 focus-visible:outline-[#FBBF24]"
      >
        <span aria-hidden="true">◆</span>
        {t("movie.twinCrystals.blueStep", { step: DOOR1_BLUE })}
      </button>
      <button
        type="button"
        aria-label={t("movie.twinCrystals.resetTracksAria")}
        disabled={red === 0 && blue === 0}
        onClick={onReset}
        className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-400/60 bg-slate-700 px-3 text-sm font-extrabold text-white hover:bg-slate-600 focus-visible:outline-3 focus-visible:outline-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        {t("movie.twinCrystals.resetTracks")}
      </button>
      <button
        type="button"
        onClick={onOpen}
        className={`inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-4 text-sm font-extrabold text-[#0B1026] hover:bg-[#FCD34D] focus-visible:outline-3 focus-visible:outline-white ${
          matched ? (calm ? "ring-2 ring-white" : "shadow-[0_0_20px_rgba(251,191,36,0.75)] ring-2 ring-white") : ""
        }`}
      >
        <DoorOpen className="h-4 w-4" aria-hidden="true" />
        {t("movie.twinCrystals.openDoor")}
      </button>
    </div>
  );
}

type ChoiceState = { run?: number; wrong: number[]; lastWrong: number | null; at: number };
type TrackState = { run?: number; red: number; blue: number; touched: boolean };

function multiplesUpTo(step: number, maxVal: number): number[] {
  const out = [0];
  for (let v = step; v <= maxVal; v += step) out.push(v);
  return out;
}

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [predictState, setPredict] = useState<ChoiceState>({ wrong: [], lastWrong: null, at: -9 });
  const [trackState, setTrack] = useState<TrackState>({ red: 0, blue: 0, touched: false });
  const [door2State, setDoor2] = useState<ChoiceState>({ wrong: [], lastWrong: null, at: -9 });

  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  const boardHalf = Math.min(265, (view.w - 32) / 2);
  const boardLeft = 200 - boardHalf;
  const boardRight = 200 + boardHalf;

  // --- Challenge 1: Prediction (15, 18, 54) --------------------------------
  const predictFresh = predictState.run === runs.predict;
  const predictWrong = predictFresh ? predictState.wrong : [];
  const predictLastWrong = predictFresh ? predictState.lastWrong : null;

  const pickPredict = (value: number) => {
    if (turn !== "predict" || predictWrong.includes(value)) return;
    if (value === DOOR1_LCM) {
      solve();
      return;
    }
    setPredict({ run: runs.predict, wrong: [...predictWrong, value], lastWrong: value, at: wall });
    sfx("oops");
    if (value === 15) {
      react(t("movie.twinCrystals.notRedTrack", { value }));
    } else {
      react(t("movie.twinCrystals.earlierMatch", { value }));
    }
  };

  // --- Challenge 2: Hands-on tracks (6, 12, 18 and 9, 18) ------------------
  const trackFresh = trackState.run === runs.tracks;
  const trackRed = at("door1Open") >= 0 ? DOOR1_LCM : trackFresh ? trackState.red : 0;
  const trackBlue = at("door1Open") >= 0 ? DOOR1_LCM : trackFresh ? trackState.blue : 0;
  const trackTouched = trackFresh && trackState.touched;
  const tracksMatched = trackRed === DOOR1_LCM && trackBlue === DOOR1_LCM;

  const stepRed = () => {
    if (turn !== "tracks") return;
    if (trackRed >= DOOR1_MAX_RED) {
      sfx("oops");
      react(t("movie.twinCrystals.tracksRedMax", { max: DOOR1_MAX_RED }));
      return;
    }
    const next = trackRed + DOOR1_RED;
    setTrack({ run: runs.tracks, red: next, blue: trackBlue, touched: true });
    if (next === DOOR1_LCM && trackBlue === DOOR1_LCM) {
      sfx("idea");
      react(t("movie.twinCrystals.tracksMatchedPrompt", { value: DOOR1_LCM }));
    } else {
      sfx("pop", next / 3);
      speak(String(next));
    }
  };

  const stepBlue = () => {
    if (turn !== "tracks") return;
    if (trackBlue >= DOOR1_MAX_BLUE) {
      sfx("oops");
      react(t("movie.twinCrystals.tracksBlueMax", { max: DOOR1_MAX_BLUE }));
      return;
    }
    const next = trackBlue + DOOR1_BLUE;
    setTrack({ run: runs.tracks, red: trackRed, blue: next, touched: true });
    if (trackRed === DOOR1_LCM && next === DOOR1_LCM) {
      sfx("idea");
      react(t("movie.twinCrystals.tracksMatchedPrompt", { value: DOOR1_LCM }));
    } else {
      sfx("pop", next / 3 + 1);
      speak(String(next));
    }
  };

  const resetTracks = () => {
    if (turn !== "tracks") return;
    setTrack({ run: runs.tracks, red: 0, blue: 0, touched: true });
    sfx("zip", 0);
  };

  const openDoor1 = () => {
    if (turn !== "tracks") return;
    if (tracksMatched) {
      solve();
      return;
    }
    sfx("oops");
    if (trackRed === 0 && trackBlue === 0) {
      react(t("movie.twinCrystals.tracksNotMoved"));
    } else if (trackRed > DOOR1_LCM) {
      react(t("movie.twinCrystals.tracksRedPassed", { red: trackRed }));
    } else if (trackBlue > DOOR1_LCM) {
      react(t("movie.twinCrystals.tracksBluePassed", { blue: trackBlue }));
    } else {
      react(t("movie.twinCrystals.tracksMismatch", { red: trackRed, blue: trackBlue }));
    }
  };

  // --- Challenge 3: Second Door alone (4s & 10s -> 20s) --------------------
  const door2Fresh = door2State.run === runs.door2;
  const door2Wrong = door2Fresh ? door2State.wrong : [];
  const door2LastWrong = door2Fresh ? door2State.lastWrong : null;

  const pickDoor2 = (value: number) => {
    if (turn !== "door2" || door2Wrong.includes(value)) return;
    if (value === DOOR2_LCM) {
      solve();
      return;
    }
    setDoor2({ run: runs.door2, wrong: [...door2Wrong, value], lastWrong: value, at: wall });
    sfx("oops");
    if (value === 10) react(t("movie.twinCrystals.door2OnlyBlue"));
    else if (value === 14) react(t("movie.twinCrystals.door2Added"));
    else react(t("movie.twinCrystals.door2Earlier"));
  };

  // --- Phase flags & animation choreography --------------------------------
  const isAct1 = at("zeroSync") < 0;
  const isDoor1Board = at("zeroSync") >= 0 && at("door1Open") < 0;
  const isDoor1Opening = now === "door1Open";
  const isCorridor = now === "corridor";
  const isDoor2Board = at("door2Setup") >= 0 && at("lightFills") < 0;
  const isFinale = at("lightFills") >= 0;
  const doorNum: 1 | 2 = at("corridor") >= 0 ? 2 : 1;

  const doorOpen =
    isDoor1Opening
      ? since("door1Open", 1.2, 2.2)
      : at("door2Open") >= 0
        ? since("door2Open", 3.2, 2.2)
        : 0;
  const caveLight = isFinale ? easeOut(since("lightFills", 0.2, 2.2)) : 0;

  // Crystal flash brightness across cues
  const zeroFlash = now === "zeroSync" ? 1 - 0.55 * since("zeroSync", 3.8, 1.5) : 0;
  const sixFlash = now === "firstSix" ? since("firstSix", 1.8, 0.5) : 0;
  const nineFlash = now === "firstNine" ? since("firstNine", 1.8, 0.5) : 0;
  const door2ZeroFlash = now === "door2Setup" ? 1 - 0.4 * since("door2Setup", 2.0, 1.0) : 0;

  const redLit =
    isAct1
      ? now === "doorLocked"
        ? 0.75
        : 0.35
      : now === "zeroSync"
        ? Math.max(0.45, zeroFlash)
        : now === "crystalRhythm"
          ? 0.9
          : now === "firstSix"
            ? sixFlash
            : now === "firstNine"
              ? 0.1
              : now === "predict"
                ? 0.55
                : now === "predictRight" || isDoor1Opening
                  ? 1
                  : now === "tracks"
                    ? trackRed > 0
                      ? 0.9
                      : 0.45
                    : now === "door2Setup"
                      ? Math.max(0.65, door2ZeroFlash)
                      : now === "door2"
                        ? 0.6
                        : 1;

  const blueLit =
    isAct1
      ? now === "doorLocked"
        ? 0.75
        : 0.35
      : now === "zeroSync"
        ? Math.max(0.45, zeroFlash)
        : now === "crystalRhythm"
          ? 0.9
          : now === "firstSix"
            ? 0.1
            : now === "firstNine"
              ? nineFlash
              : now === "predict"
                ? 0.55
                : now === "predictRight" || isDoor1Opening
                  ? 1
                  : now === "tracks"
                    ? trackBlue > 0
                      ? 0.9
                      : 0.45
                    : now === "door2Setup"
                      ? Math.max(0.65, door2ZeroFlash)
                      : now === "door2"
                        ? 0.6
                        : 1;

  const syncLit =
    now === "zeroSync"
      ? zeroFlash
      : isDoor1Opening || now === "door2Open" || isFinale
        ? 1
        : now === "tracks" && tracksMatched
          ? 1
          : 0;

  // Board data for Door 1 demo/predict/tracks
  const door1RedValues =
    now === "zeroSync" || now === "crystalRhythm"
      ? [0]
      : now === "firstSix"
        ? since("firstSix", 1.8, 0.3) >= 1
          ? [0, 6]
          : [0]
        : now === "firstNine" || now === "predict" || now === "predictRight"
          ? [0, 6]
          : multiplesUpTo(DOOR1_RED, trackRed);

  const door1BlueValues =
    now === "zeroSync" || now === "crystalRhythm" || now === "firstSix"
      ? [0]
      : now === "firstNine"
        ? since("firstNine", 1.8, 0.3) >= 1
          ? [0, 9]
          : [0]
        : now === "predict" || now === "predictRight"
          ? [0, 9]
          : multiplesUpTo(DOOR1_BLUE, trackBlue);

  // Board data for Door 2 setup / challenge / opening animation
  const door2OpenSteps =
    now === "door2Open"
      ? [4, 8, 12, 16, 20].filter((_, i) => since("door2Open", 0.5 + i * 0.5, 0.2) >= 1)
      : [];
  const door2RedValues =
    now === "door2Open"
      ? [0, ...door2OpenSteps]
      : now === "door2Setup" && since("door2Setup", 2.6, 0.3) < 1
        ? [0]
        : [0, 4];
  const door2BlueValues =
    now === "door2Open"
      ? since("door2Open", 2.6, 0.2) >= 1
        ? [0, 10, 20]
        : [0, 10]
      : now === "door2Setup" && since("door2Setup", 5.0, 0.3) < 1
        ? [0]
        : [0, 10];

  // Center timer/lock text for CrystalHeader
  const headerCenterText =
    now === "zeroSync" || now === "crystalRhythm"
      ? t("movie.twinCrystals.secondsShort", { n: 0 })
      : now === "firstSix"
        ? t("movie.twinCrystals.secondsShort", { n: Math.round(lerp(0, 6, since("firstSix", 0.4, 1.5))) })
        : now === "firstNine"
          ? t("movie.twinCrystals.secondsShort", { n: Math.round(lerp(6, 9, since("firstNine", 0.4, 1.5))) })
          : now === "predict"
            ? "?"
            : now === "predictRight"
              ? t("movie.twinCrystals.secondsShort", { n: 18 })
              : now === "tracks"
                ? tracksMatched
                  ? t("movie.twinCrystals.secondsShort", { n: 18 })
                  : "?"
                : now === "door2Setup"
                  ? t("movie.twinCrystals.secondsShort", { n: 0 })
                  : now === "door2"
                    ? "?"
                    : t("movie.twinCrystals.secondsShort", { n: 20 });

  const predictHintMarker =
    now === "predict" && predictLastWrong !== null
      ? predictLastWrong === 15
        ? { kind: "skip" as const, value: 15 }
        : { kind: "earlier" as const, value: 54 }
      : null;

  const door2HintMarker =
    now === "door2" && door2LastWrong !== null
      ? door2LastWrong === 10
        ? { kind: "blueOnly" as const, value: 10 }
        : door2LastWrong === 14
          ? { kind: "skip" as const, value: 14 }
          : { kind: "earlier" as const, value: 40 }
      : null;

  // Character motion & placement
  const enter = calm ? 1 : easeOut(since("caveIntro", 0, 1.1));
  const walkStep = enter < 1 ? Math.abs(Math.sin(enter * Math.PI * 3)) * 14 : 0;
  const cheerHop =
    hop("predictRight", 2) + hop("door1Open", 3) + hop("door2Open", 3) + hop("lightFills", 3);
  const quake =
    !calm &&
    ((now === "door1Open" && at("door1Open") > 1.2 && at("door1Open") < 3.0) ||
      (now === "door2Open" && at("door2Open") > 3.2 && at("door2Open") < 5.0))
      ? 3.2
      : 0;

  const boardVisible = isDoor1Board || isDoor2Board;
  const aliX = isAct1 || isCorridor ? X(82) - (1 - enter) * 140 : isFinale ? X(116) : X(62);
  const budiX = isAct1 || isCorridor ? X(144) - (1 - enter) * 140 : isFinale ? X(284) : X(338);
  const charScale = boardVisible ? 0.56 : 0.66;
  const aliPose: AliPose = ALI_POSES[now] ?? {};
  const waving = now === "caveIntro" || now === "bye";
  const budiMood: BudiMood =
    now === "predict" || now === "door2" || now === "doorLocked"
      ? "puzzled"
      : now === "predictRight" || now === "door1Open" || now === "door2Open" || now === "lightFills"
        ? "wow"
        : "happy";
  const budiWave = waving || now === "lightFills" ? 142 + (calm ? 0 : Math.sin(wall * 8 + 1) * 18) : budiMood === "wow" ? 145 : 28;

  return (
    <SpaceStage
      view={view}
      wall={wall}
      camera={camera}
      palette={CRYSTALIA_PALETTE}
      X={X}
      quake={quake}
      planet={{ x: 200, y: 145, scale: 0.72 }}
    >
      <CaveBackdrop
        doorNum={doorNum}
        doorOpen={doorOpen}
        caveLight={caveLight}
        redLit={redLit}
        blueLit={blueLit}
        syncLit={syncLit}
        wall={wall}
        calm={calm}
      />

      {/* Mounted pillar crystals visible on the cave doorway during story/door scenes */}
      {!boardVisible && !isFinale ? (
        <g>
          <CrystalIcon kind="red" x={112} y={162} r={20} lit={redLit} wall={wall} calm={calm} />
          <CrystalIcon kind="blue" x={288} y={162} r={20} lit={blueLit} wall={wall} calm={calm} />
          {/* Door badge */}
          <g transform="translate(200 112)">
            <rect x="-54" y="-15" width="108" height="30" rx="15" fill="#0B132B" fillOpacity="0.92" stroke={doorNum === 1 ? "#38BDF8" : "#F59E0B"} strokeWidth="2" />
            <text x="0" y="1" textAnchor="middle" dominantBaseline="central" fontSize="14" fontWeight="800" fill="#FFFFFF">
              {t("movie.twinCrystals.doorLock", { num: doorNum })}
            </text>
          </g>
          {isDoor1Opening ? (
            <g transform="translate(200 62)">
              <rect x="-92" y="-17" width="184" height="34" rx="17" fill="#FBBF24" stroke="#FFFBEB" strokeWidth="2" />
              <text x="0" y="1" textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="900" fill="#0B1026">
                ★ {t("movie.twinCrystals.lcmPair", { a: 6, b: 9, ans: 18 })}
              </text>
            </g>
          ) : null}
        </g>
      ) : null}

      {/* Door 1: Demo, Prediction & Hands-On Tracks */}
      {isDoor1Board ? (
        <g>
          <CrystalHeader
            boardLeft={boardLeft}
            boardRight={boardRight}
            redStep={DOOR1_RED}
            blueStep={DOOR1_BLUE}
            redLit={redLit}
            blueLit={blueLit}
            centerText={headerCenterText}
            centerGold={now === "zeroSync" || now === "predictRight" || tracksMatched}
            wall={wall}
            calm={calm}
          />
          <TwinTracksBoard
            boardLeft={boardLeft}
            boardRight={boardRight}
            redStep={DOOR1_RED}
            blueStep={DOOR1_BLUE}
            axisMax={now === "tracks" ? DOOR1_AXIS_MAX : 18}
            redValues={door1RedValues}
            blueValues={door1BlueValues}
            syncValue={now === "tracks" && tracksMatched ? DOOR1_LCM : null}
            mysteryFrom={now === "predict" || now === "predictRight" ? 9 : null}
            hintMarker={predictHintMarker}
            interactive={turn === "tracks"}
            redNext={turn === "tracks" && trackRed < DOOR1_MAX_RED ? trackRed + DOOR1_RED : null}
            blueNext={turn === "tracks" && trackBlue < DOOR1_MAX_BLUE ? trackBlue + DOOR1_BLUE : null}
            onStepRed={stepRed}
            onStepBlue={stepBlue}
            showHintHand={turn === "tracks" && !trackTouched && at("tracks") > 1.0}
            wall={wall}
            calm={calm}
          />
          {turn === "tracks" ? (() => {
            const statusText = tracksMatched
              ? t("movie.twinCrystals.trackStatusMatch", { value: DOOR1_LCM })
              : t("movie.twinCrystals.trackStatus", { red: trackRed, blue: trackBlue });
            const pillW = Math.min(340, Math.max(196, statusText.length * 7.8 + 30));
            return (
              <g role="status" transform="translate(200 322)">
                <rect
                  x={-pillW / 2}
                  y="-16"
                  width={pillW}
                  height="32"
                  rx="16"
                  fill={tracksMatched ? "#FBBF24" : "#0B132B"}
                  stroke={tracksMatched ? "#FFFBEB" : "#38BDF8"}
                  strokeWidth="2.2"
                />
                <text
                  x="0"
                  y="0.5"
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="13"
                  fontWeight="800"
                  fill={tracksMatched ? "#0B1026" : "#FFFFFF"}
                >
                  {statusText}
                </text>
              </g>
            );
          })() : null}
        </g>
      ) : null}

      {/* Door 2: Setup, Alone Challenge (4s & 10s -> 20s), and Opening Proof */}
      {isDoor2Board ? (
        <g>
          <CrystalHeader
            boardLeft={boardLeft}
            boardRight={boardRight}
            redStep={DOOR2_RED}
            blueStep={DOOR2_BLUE}
            redLit={redLit}
            blueLit={blueLit}
            centerText={headerCenterText}
            centerGold={now === "door2Open"}
            wall={wall}
            calm={calm}
          />
          <TwinTracksBoard
            boardLeft={boardLeft}
            boardRight={boardRight}
            redStep={DOOR2_RED}
            blueStep={DOOR2_BLUE}
            axisMax={DOOR2_AXIS_MAX}
            redValues={door2RedValues}
            blueValues={door2BlueValues}
            syncValue={now === "door2Open" && since("door2Open", 2.7, 0.2) >= 1 ? DOOR2_LCM : null}
            mysteryFrom={now === "door2" ? 10 : null}
            hintMarker={door2HintMarker}
            interactive={false}
            redNext={null}
            blueNext={null}
            wall={wall}
            calm={calm}
          />
        </g>
      ) : null}

      {/* Finale: Radiant LCM / KPK Concept Card */}
      {now === "nameLcm" || now === "bye" ? (
        <LcmSummaryCard
          boardLeft={boardLeft}
          boardRight={boardRight}
          scale={backOut(since("nameLcm", 0.15, 0.5))}
        />
      ) : null}

      {/* Ali */}
      <g transform={`translate(${aliX} ${CAVE_FLOOR + 10 - cheerHop - walkStep}) scale(${charScale})`}>
        <Ali
          pose={waving ? { ...aliPose, right: 145 + (calm ? 0 : Math.sin(wall * 9) * 20) } : aliPose}
          wall={wall}
          talking={talking}
          calm={calm}
        />
        {now === "predict" || now === "door2" ? <PuzzledMarks e={at(now)} wall={wall} /> : null}
        {now === "predictRight" || now === "nameLcm" ? <IdeaBulb e={at(now)} wall={wall} /> : null}
      </g>

      {/* Budi */}
      <g transform={`translate(${budiX} ${CAVE_FLOOR + 10 - cheerHop * 0.9 - walkStep}) scale(${charScale})`}>
        <Budi
          mood={budiMood}
          left={budiWave}
          right={budiMood === "wow" ? 140 : 22}
          look={{ x: isAct1 || isCorridor ? 0.5 : -0.5, y: -0.5 }}
          lamp={1 - caveLight}
          wall={wall}
          calm={calm}
        />
      </g>

      {/* Confetti celebrations */}
      <Confetti e={calm ? 0 : at("predictRight") - 0.05} x={200} y={180} />
      <Confetti e={calm ? 0 : at("door1Open") - 0.05} x={200} y={175} />
      <Confetti e={calm ? 0 : at("door2Open") - 2.8} x={200} y={175} />
      <Confetti e={calm ? 0 : at("lightFills") - 0.2} x={200} y={160} />

      {/* Portaled accessible controls */}
      {turn === "predict" && controls
        ? createPortal(<ChoiceControls options={PREDICT_OPTIONS} wrong={predictWrong} onPick={pickPredict} />, controls)
        : null}
      {turn === "tracks" && controls
        ? createPortal(
            <TrackControls
              red={trackRed}
              blue={trackBlue}
              matched={tracksMatched}
              calm={calm}
              onRed={stepRed}
              onBlue={stepBlue}
              onReset={resetTracks}
              onOpen={openDoor1}
            />,
            controls
          )
        : null}
      {turn === "door2" && controls
        ? createPortal(<ChoiceControls options={DOOR2_OPTIONS} wrong={door2Wrong} onPick={pickDoor2} />, controls)
        : null}
    </SpaceStage>
  );
}

export const TWIN_CRYSTALS_MOVIE: LessonMovie = {
  cues: CUES,
  Scene,
  poster: { cue: "caveIntro", at: 2.2 },
};
