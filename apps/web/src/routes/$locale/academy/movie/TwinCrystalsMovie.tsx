import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, SceneButton, Tag } from "./props";
import {
  AnswerBubbles,
  cameraAt,
  GROUND,
  IdeaBulb,
  PuzzledMarks,
  sceneClock,
  SpaceStage,
  type CameraShot,
  type Palette,
  type QuizState,
} from "./stage";
import { backOut, clamp01, easeInOut, easeOut, lerp, ramp, type MovieCue } from "./timeline";

const CAVE_PALETTE: Palette = {
  sky: ["#070B1E", "#121738", "#231E4F"],
  hill: "#1E1B4B",
  ground: ["#2A2458", "#11132E"],
  crater: "#0B0D24",
  shine: "#4F46E5",
  planet: ["#A78BFA", "#4F46E5"],
};

const DOOR1_RED_STEP = 6;
const DOOR1_BLUE_STEP = 9;
const DOOR1_LCM = 18;
const RED_MAX_STEPS = 4; // 0, 6, 12, 18, 24
const BLUE_MAX_STEPS = 3; // 0, 9, 18, 27

const DOOR2_RED_STEP = 4;
const DOOR2_BLUE_STEP = 10;
const DOOR2_LCM = 20;

const CH1_OPTIONS = [15, 18, 54];
const CH3_OPTIONS = [10, 14, 20, 40];

const CUES: MovieCue[] = [
  {
    id: "intro",
    say: {
      en: "Ali and Budi explore a dark cave on Planet Crystalia. Look! The heavy stone exit is shut tight!",
      id: "Ali dan Budi menjelajahi gua gelap di Planet Kristalia. Lihat! Pintu batu keluarnya tertutup rapat!",
    },
    min: 7.5,
    sfx: [{ at: 0.2, kind: "whoosh" }, { at: 3.4, kind: "thud" }],
  },
  {
    id: "rule",
    say: {
      en: "Ancient symbols glow on the door. It only opens when BOTH cave crystals flash together!",
      id: "Ada simbol kuno di pintu. Pintu hanya terbuka saat KEDUA kristal gua berkedip bersamaan!",
    },
    min: 7.0,
    sfx: [{ at: 0.3, kind: "pop", step: 2 }, { at: 3.2, kind: "idea" }],
  },
  {
    id: "flashZero",
    say: {
      en: "At zero seconds, both crystals flash together! Red flashes every six seconds, and blue every nine.",
      id: "Di nol detik, kedua kristal berkedip bersamaan! Merah berkedip tiap enam detik, biru tiap sembilan.",
    },
    min: 8.5,
    sfx: [{ at: 0.4, kind: "tada" }, { at: 3.6, kind: "pop", step: 2 }, { at: 5.8, kind: "pop", step: 5 }],
  },
  {
    id: "flashSix",
    say: {
      en: "Watch the clock! At six seconds, only the red crystal flashes. Blue stays dark!",
      id: "Lihat waktunya! Di enam detik, hanya kristal merah yang berkedip. Biru tetap gelap!",
    },
    min: 7.5,
    sfx: [{ at: 1.4, kind: "pop", step: 4 }],
  },
  {
    id: "flashNine",
    say: {
      en: "At nine seconds, only the blue crystal flashes. Red stays dark! So the door stays locked.",
      id: "Di sembilan detik, hanya kristal biru yang berkedip. Merah tetap gelap! Jadi pintunya masih terkunci.",
    },
    min: 8.1,
    sfx: [{ at: 1.2, kind: "pop", step: 7 }, { at: 4.5, kind: "thud" }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: "Predict! When will both crystals flash together next? Tap fifteen, eighteen, or fifty-four!",
      id: "Tebak dulu! Kapan kedua kristal berkedip bersamaan lagi? Pilih lima belas, delapan belas, atau lima puluh empat!",
    },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "predictRight",
    say: {
      en: "Great prediction! Eighteen! Now let's step along both tracks to see them flash together!",
      id: "Tebakan hebat! Delapan belas! Sekarang ayo melangkah di kedua jalur untuk membuktikannya!",
    },
    min: 6.5,
    sfx: [{ at: 0.1, kind: "idea" }],
  },
  {
    id: "tracks",
    turn: true,
    say: {
      en: "Move along both tracks! Step the red track by sixes and the blue track by nines until they meet!",
      id: "Gerakkan kedua jalur! Majukan jalur merah tiap enam detik dan jalur biru tiap sembilan detik sampai bertemu!",
    },
  },
  {
    id: "door1Open",
    say: {
      en: "Six, twelve, eighteen! And nine, eighteen! Both crystals flash at eighteen, and the door opens!",
      id: "Enam, dua belas, delapan belas! Sembilan, delapan belas! Keduanya berkedip di delapan belas, pintunya terbuka!",
    },
    min: 8.5,
    sfx: [{ at: 0.1, kind: "tada" }, { at: 3.0, kind: "whoosh" }],
  },
  {
    id: "secondDoor",
    say: {
      en: "They step inside, and find a second locked door! This red crystal flashes every four seconds, and blue every ten.",
      id: "Mereka masuk ke dalam, dan menemukan pintu terkunci kedua! Kristal merah berkedip tiap empat detik, biru tiap sepuluh.",
    },
    min: 9.0,
    sfx: [{ at: 0.3, kind: "whoosh" }, { at: 3.4, kind: "pop", step: 2 }, { at: 6.0, kind: "pop", step: 6 }],
  },
  {
    id: "door2",
    turn: true,
    say: {
      en: "Your turn alone! When do four-second and ten-second crystals first flash together?",
      id: "Sekarang giliranmu sendiri! Kapan kristal empat detik dan sepuluh detik pertama kali berkedip bersamaan?",
    },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "door2Open",
    say: {
      en: "Four, eight, twelve, sixteen, twenty! Ten, twenty! Both flash at twenty—the exit opens and sunlight fills the cave!",
      id: "Empat, delapan, dua belas, enam belas, dua puluh! Sepuluh, dua puluh! Keduanya berkedip di dua puluh—pintu terbuka dan cahaya memenuhi gua!",
    },
    min: 10.5,
    sfx: [
      { at: 0.4, kind: "pop", step: 1 },
      { at: 1.0, kind: "pop", step: 2 },
      { at: 1.6, kind: "pop", step: 3 },
      { at: 2.2, kind: "pop", step: 4 },
      { at: 2.8, kind: "pop", step: 5 },
      { at: 4.0, kind: "pop", step: 4 },
      { at: 4.8, kind: "pop", step: 6 },
      { at: 5.5, kind: "tada" },
    ],
  },
  {
    id: "lcmName",
    say: {
      en: "You discovered a big math idea! The first number both tracks share is the lowest common multiple, or LCM!",
      id: "Kalian menemukan ide matematika besar! Bilangan pertama yang sama-sama mereka temui disebut kelipatan persekutuan terkecil, atau KPK!",
    },
    min: 10.5,
    sfx: [{ at: 0.3, kind: "idea" }, { at: 3.5, kind: "tada" }],
  },
  {
    id: "bye",
    say: {
      en: "Next time two patterns cycle together, follow their multiples to find the first match. See you!",
      id: "Lain kali kalau ada dua pola berulang bersama, ikuti kelipatannya untuk mencari pertemuan pertama. Sampai jumpa!",
    },
    min: 8.0,
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  intro: [1.02, 196, 220],
  rule: [1.02, 206, 220],
  flashZero: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  intro: { left: 20, right: 120, look: { x: 1, y: -0.2 } },
  rule: { right: 115, look: { x: 1, y: -0.4 } },
  flashZero: { left: 135, right: 135, mood: "wow", look: { x: 0.9, y: -0.5 } },
  flashSix: { right: 100, look: { x: 0.8, y: -0.5 } },
  flashNine: { left: 130, mood: "puzzled", look: { x: 0.8, y: -0.4 } },
  predict: { left: 110, mood: "puzzled", look: { x: 0.6, y: 0.2 } },
  predictRight: { left: 145, right: 145, mood: "wow", look: { x: 0.8, y: -0.4 } },
  tracks: { right: 90, look: { x: 0.9, y: -0.5 } },
  door1Open: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.2 } },
  secondDoor: { right: 110, look: { x: 1, y: -0.3 } },
  door2: { left: 115, mood: "puzzled", look: { x: 0.7, y: 0.2 } },
  door2Open: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.3 } },
  lcmName: { left: 145, right: 145, mood: "wow", look: { x: 0.4, y: -0.5 } },
};

const FLOOR_Y = GROUND + 26; // 298

/** Budi, Ali's companion explorer in Planet Crystalia cave gear (teal-emerald suit + headlamp). */
function Budi({
  x,
  y,
  wall,
  calm,
  happy,
  waving,
  facing = 1,
}: {
  x: number;
  y: number;
  wall: number;
  calm: boolean;
  happy: boolean;
  waving: boolean;
  facing?: 1 | -1;
}) {
  const breathe = calm ? 0 : Math.sin(wall * 2.6 + 1.1);
  const armWave = waving ? 135 + (calm ? 0 : Math.sin(wall * 8.5 + 0.8) * 20) : happy ? 120 : 18;
  return (
    <g transform={`translate(${x} ${y}) scale(${0.72 * facing} 0.72)`}>
      <ellipse cx="0" cy="2" rx="30" ry="6" fill="#050816" opacity="0.45" />
      {/* Backpack */}
      <rect x="-26" y="-66" width="52" height="32" rx="9" fill="#0F766E" />
      {/* Legs & boots */}
      <rect x="-17" y="-27" width="14" height="26" rx="6" fill="#99F6E4" />
      <rect x="3" y="-27" width="14" height="26" rx="6" fill="#99F6E4" />
      <rect x="-20" y="-8" width="18" height="11" rx="5" fill="#FBBF24" />
      <rect x="2" y="-8" width="18" height="11" rx="5" fill="#FBBF24" />
      {/* Left arm */}
      <g transform="translate(-19 -60) rotate(18)">
        <line x1="0" y1="0" x2="0" y2="22" stroke="#CCFBF1" strokeWidth="13" strokeLinecap="round" />
        <circle cx="0" cy="28" r="7.5" fill="#FBBF24" />
      </g>
      {/* Torso with diamond explorer emblem */}
      <rect x="-21" y="-70" width="42" height="50" rx="16" fill="#F0FDFA" />
      <rect x="-21" y="-36" width="42" height="6" fill="#14B8A6" />
      <circle cx="0" cy="-52" r="10" fill="#0D9488" />
      <polygon points="0,-59 6,-52 0,-45 -6,-52" fill="#FBBF24" />
      {/* Right arm */}
      <g transform={`translate(19 -60) rotate(${-armWave})`}>
        <line x1="0" y1="0" x2="0" y2="22" stroke="#CCFBF1" strokeWidth="13" strokeLinecap="round" />
        <circle cx="0" cy="28" r="7.5" fill="#FBBF24" />
      </g>
      {/* Helmet + headlamp */}
      <g transform={`translate(0 ${-106 + breathe * 0.8})`}>
        <circle r="35" fill="#F0FDFA" />
        <path d="M-35 0 A35 35 0 0 0 35 0 C30 18 15 27 0 27 C-15 27 -30 18 -35 0 Z" fill="#CCFBF1" />
        {/* Headlamp */}
        <rect x="-12" y="-40" width="24" height="10" rx="4" fill="#F59E0B" stroke="#0B1026" strokeWidth="2" />
        <circle cx="0" cy="-35" r="3.5" fill="#FEF08A" />
        {/* Visor */}
        <rect x="-26" y="-18" width="52" height="38" rx="18" fill="#0F172A" />
        <circle cx="-10" cy="-1" r="4" fill="#34D399" />
        <circle cx="10" cy="-1" r="4" fill="#34D399" />
        <path
          d={happy ? "M-9 10 Q0 18 9 10" : "M-7 11 Q0 14 7 11"}
          fill="none"
          stroke="#34D399"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

/**
 * Distinct crystal pedestal:
 * - Red (`kind === "red"`): sharp 3-point triangle-crown ruby with `▲` emblem
 * - Blue (`kind === "blue"`): tall octagonal sapphire prism with `◆` emblem
 * Never relies on colour alone.
 */
function CaveCrystal({
  kind,
  x,
  y,
  stepText,
  lit,
  wall,
  calm,
  label,
  onPress,
}: {
  kind: "red" | "blue";
  x: number;
  y: number;
  stepText: string;
  lit: boolean;
  wall: number;
  calm: boolean;
  label?: string;
  onPress?: () => void;
}) {
  const pulse = lit && !calm ? 1 + 0.06 * Math.sin(wall * 10) : 1;
  const isRed = kind === "red";
  const glowColor = isRed ? "#FB7185" : "#38BDF8";
  const fillColor = isRed ? (lit ? "#FB7185" : "#881337") : lit ? "#38BDF8" : "#0C4A6E";
  const strokeColor = lit ? "#FFFFFF" : isRed ? "#FDA4AF" : "#7DD3FC";

  const body = (
    <g transform={`translate(${x} ${y})`}>
      {onPress ? <rect x="-26" y="-92" width="52" height="104" fill="transparent" /> : null}
      {/* Stone base */}
      <ellipse cx="0" cy="2" rx="22" ry="6" fill="#050816" opacity="0.55" />
      <path d="M-19 0 L-14 -18 H14 L19 0 Z" fill="#334155" stroke="#64748B" strokeWidth="2" strokeLinejoin="round" />

      {/* Glow halo when flashing */}
      {lit ? (
        <>
          <circle cx="0" cy="-48" r={34 * pulse} fill={glowColor} opacity="0.32" />
          <circle cx="0" cy="-48" r={22 * pulse} fill="#FEF08A" opacity="0.45" />
        </>
      ) : null}

      {/* Crystal geometry — distinct silhouettes */}
      {isRed ? (
        <g transform={`translate(0 -18) scale(${pulse})`}>
          {/* 3-spire ruby silhouette */}
          <polygon
            points="-15,0 -18,-34 -9,-46 0,-66 9,-46 18,-34 15,0"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <polygon points="0,-60 -6,-36 0,-12 6,-36" fill="#FFFFFF" opacity={lit ? 0.55 : 0.2} />
          {/* Triangle emblem ▲ */}
          <polygon points="0,-32 6,-21 -6,-21" fill="#FFF1F2" stroke="#0B1026" strokeWidth="1.2" />
        </g>
      ) : (
        <g transform={`translate(0 -18) scale(${pulse})`}>
          {/* Tall hex/diamond sapphire prism */}
          <polygon
            points="-12,0 -16,-24 -12,-54 0,-70 12,-54 16,-24 12,0"
            fill={fillColor}
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <polygon points="0,-64 -7,-38 0,-10 7,-38" fill="#FFFFFF" opacity={lit ? 0.55 : 0.2} />
          {/* Diamond emblem ◆ */}
          <polygon points="0,-36 6,-28 0,-20 -6,-28" fill="#F0F9FF" stroke="#0B1026" strokeWidth="1.2" />
        </g>
      )}

      {/* High-contrast interval tag below crystal */}
      <g transform="translate(0 15)">
        <rect x="-24" y="-11" width="48" height="22" rx="8" fill="#0B1026" stroke={glowColor} strokeWidth="2" />
        <text y="4" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#FFFFFF">
          {isRed ? "▲ " : "◆ "}
          {stepText}
        </text>
      </g>
    </g>
  );

  if (onPress && label) {
    return (
      <SceneButton label={label} onPress={onPress}>
        {body}
      </SceneButton>
    );
  }
  return body;
}

/** Heavy stone cave doorway with twin lock runes (`▲` + `◆`). `open` in [0, 1]. */
function CaveDoor({
  x,
  y,
  open,
  lightFill,
  redLit,
  blueLit,
}: {
  x: number;
  y: number;
  open: number;
  lightFill: number;
  redLit: boolean;
  blueLit: boolean;
}) {
  const doorUid = useId().replace(/:/g, "");
  const slide = easeInOut(clamp01(open)) * 34;
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* Arch frame */}
      <path
        d="M-50 0 V-78 C-50 -114 50 -114 50 -78 V0 Z"
        fill="#1E293B"
        stroke="#475569"
        strokeWidth="4"
      />
      {/* Interior behind door */}
      <clipPath id={`${doorUid}doorClip`}>
        <path d="M-40 0 V-75 C-40 -104 40 -104 40 -75 V0 Z" />
      </clipPath>
      <g clipPath={`url(#${doorUid}doorClip)`}>
        <rect
          x="-42"
          y="-108"
          width="84"
          height="110"
          fill={lightFill > 0.1 ? "#FEF08A" : "#090D22"}
        />
        {lightFill > 0.05 ? (
          <g opacity={lightFill}>
            <circle cx="0" cy="-58" r="46" fill="#FDE047" opacity="0.7" />
            <path d="M-38 0 L-10 -95 H10 L38 0 Z" fill="#FFFFFF" opacity="0.55" />
          </g>
        ) : (
          <path d="M-38 0 L-22 -84 H22 L38 0 Z" fill="#172554" opacity="0.7" />
        )}
        {/* Sliding stone slabs */}
        <rect x={-40 - slide} y="-108" width="40" height="110" fill="#475569" stroke="#1E293B" strokeWidth="2.5" />
        <rect x={slide} y="-108" width="40" height="110" fill="#475569" stroke="#1E293B" strokeWidth="2.5" />
        {open < 0.15 ? <line x1="0" y1="-102" x2="0" y2="0" stroke="#0F172A" strokeWidth="3" /> : null}
      </g>
      {/* Twin crystal lock sockets on arch keystone */}
      <rect x="-32" y="-122" width="64" height="24" rx="10" fill="#0B1026" stroke="#94A3B8" strokeWidth="2" />
      <polygon
        points="-14,-116 -7,-104 -21,-104"
        fill={redLit ? "#FB7185" : "#475569"}
        stroke="#FFFFFF"
        strokeWidth="1.2"
      />
      <polygon
        points="14,-116 21,-110 14,-104 7,-110"
        fill={blueLit ? "#38BDF8" : "#475569"}
        stroke="#FFFFFF"
        strokeWidth="1.2"
      />
      <circle cx="0" cy="-110" r="3" fill={redLit && blueLit ? "#FDE047" : "#334155"} />
    </g>
  );
}

/** High-contrast twin time tracks board showing multiples of both crystals. */
function TwinTracksBoard({
  cx,
  y,
  redLabel,
  blueLabel,
  redValues,
  blueValues,
  maxValue,
  syncValue,
  showUnknown,
  badgeText,
}: {
  cx: number;
  y: number;
  redLabel: string;
  blueLabel: string;
  redValues: number[];
  blueValues: number[];
  maxValue: number;
  syncValue: number | null;
  showUnknown: boolean;
  badgeText: string;
}) {
  const boardW = 358;
  const boardH = 122;
  const left = cx - boardW / 2;
  const trackStart = left + 128;
  const trackEnd = left + boardW - 20;
  const posX = (v: number) => lerp(trackStart, trackEnd, clamp01(v / maxValue));
  const row1Y = y + 50;
  const row2Y = y + 92;

  return (
    <g>
      <rect
        x={left}
        y={y}
        width={boardW}
        height={boardH}
        rx="16"
        fill="#0B132B"
        fillOpacity="0.94"
        stroke={syncValue !== null ? "#FBBF24" : "#6366F1"}
        strokeWidth="2.8"
      />
      {/* Header badge */}
      <rect x={cx - 106} y={y - 12} width="212" height="24" rx="12" fill="#1E293B" stroke="#818CF8" strokeWidth="2" />
      <text x={cx} y={y + 4} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#F8FAFC">
        {badgeText}
      </text>

      {/* Row labels (non-color icons + text) */}
      <g>
        <rect x={left + 10} y={row1Y - 14} width="98" height="28" rx="8" fill="#4C0519" stroke="#FB7185" strokeWidth="1.8" />
        <text x={left + 59} y={row1Y + 4} textAnchor="middle" fontSize="10.8" fontWeight="800" fill="#FFF1F2">
          {redLabel}
        </text>
      </g>
      <g>
        <rect x={left + 10} y={row2Y - 14} width="98" height="28" rx="8" fill="#082F49" stroke="#38BDF8" strokeWidth="1.8" />
        <text x={left + 59} y={row2Y + 4} textAnchor="middle" fontSize="10.8" fontWeight="800" fill="#F0F9FF">
          {blueLabel}
        </text>
      </g>

      {/* Track lines */}
      <line x1={trackStart} y1={row1Y} x2={trackEnd} y2={row1Y} stroke="#FB7185" strokeOpacity="0.4" strokeWidth="4" strokeLinecap="round" />
      <line x1={trackStart} y1={row2Y} x2={trackEnd} y2={row2Y} stroke="#38BDF8" strokeOpacity="0.4" strokeWidth="4" strokeLinecap="round" />

      {/* Sync beam when both hit the same value */}
      {syncValue !== null ? (
        <g>
          <line
            x1={posX(syncValue)}
            y1={row1Y - 14}
            x2={posX(syncValue)}
            y2={row2Y + 14}
            stroke="#FDE047"
            strokeWidth="8"
            strokeOpacity="0.35"
            strokeLinecap="round"
          />
          <line
            x1={posX(syncValue)}
            y1={row1Y}
            x2={posX(syncValue)}
            y2={row2Y}
            stroke="#FBBF24"
            strokeWidth="3.5"
            strokeDasharray="4 3"
          />
        </g>
      ) : null}

      {/* Unknown "?" placeholder on the right when waiting for prediction */}
      {showUnknown ? (
        <g>
          <circle cx={trackEnd - 4} cy={row1Y} r="13" fill="#1E293B" stroke="#FB7185" strokeWidth="2" strokeDasharray="3 3" />
          <text x={trackEnd - 4} y={row1Y + 5} textAnchor="middle" fontSize="14" fontWeight="900" fill="#FBBF24">
            ?
          </text>
          <circle cx={trackEnd - 4} cy={row2Y} r="13" fill="#1E293B" stroke="#38BDF8" strokeWidth="2" strokeDasharray="3 3" />
          <text x={trackEnd - 4} y={row2Y + 5} textAnchor="middle" fontSize="14" fontWeight="900" fill="#FBBF24">
            ?
          </text>
        </g>
      ) : null}

      {/* Red track nodes */}
      {redValues.map((v) => {
        const nx = posX(v);
        const synced = syncValue === v;
        return (
          <g key={`r-${v}`} transform={`translate(${nx} ${row1Y})`}>
            <circle
              r={synced ? 15 : 13}
              fill={synced ? "#FBBF24" : "#E11D48"}
              stroke="#FFFFFF"
              strokeWidth={synced ? 3 : 2}
            />
            <text y="4.5" textAnchor="middle" fontSize="12" fontWeight="900" fill={synced ? "#0B1026" : "#FFFFFF"}>
              {v}
            </text>
          </g>
        );
      })}

      {/* Blue track nodes */}
      {blueValues.map((v) => {
        const nx = posX(v);
        const synced = syncValue === v;
        return (
          <g key={`b-${v}`} transform={`translate(${nx} ${row2Y})`}>
            <rect
              x={synced ? -14 : -12}
              y={synced ? -14 : -12}
              width={synced ? 28 : 24}
              height={synced ? 28 : 24}
              rx="6"
              fill={synced ? "#FBBF24" : "#0284C7"}
              stroke="#FFFFFF"
              strokeWidth={synced ? 3 : 2}
            />
            <text y="4.5" textAnchor="middle" fontSize="12" fontWeight="900" fill={synced ? "#0B1026" : "#FFFFFF"}>
              {v}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const STEP_BTN =
  "inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl px-3 text-sm font-extrabold text-white focus-visible:outline-3 focus-visible:outline-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-40";

function TrackStepControls({
  redVal,
  blueVal,
  onRedStep,
  onBlueStep,
}: {
  redVal: number;
  blueVal: number;
  onRedStep: (delta: -1 | 1) => void;
  onBlueStep: (delta: -1 | 1) => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <div className="flex items-center gap-1.5 rounded-2xl border border-[#FB7185]/45 bg-[#4C0519]/70 p-1">
        <button
          type="button"
          className={`${STEP_BTN} bg-[#9F1239] hover:bg-[#BE123C]`}
          disabled={redVal <= 0}
          aria-label={t("movie.twinCrystals.stepRedMinus", { step: DOOR1_RED_STEP })}
          onClick={() => onRedStep(-1)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("movie.twinCrystals.stepRedMinus", { step: DOOR1_RED_STEP })}</span>
        </button>
        <button
          type="button"
          className={`${STEP_BTN} bg-[#E11D48] hover:bg-[#F43F5E]`}
          disabled={redVal >= RED_MAX_STEPS * DOOR1_RED_STEP}
          aria-label={t("movie.twinCrystals.stepRedPlus", { step: DOOR1_RED_STEP })}
          onClick={() => onRedStep(1)}
        >
          <span>▲ {t("movie.twinCrystals.stepRedPlus", { step: DOOR1_RED_STEP })}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-1.5 rounded-2xl border border-[#38BDF8]/45 bg-[#082F49]/70 p-1">
        <button
          type="button"
          className={`${STEP_BTN} bg-[#0369A1] hover:bg-[#0284C7]`}
          disabled={blueVal <= 0}
          aria-label={t("movie.twinCrystals.stepBlueMinus", { step: DOOR1_BLUE_STEP })}
          onClick={() => onBlueStep(-1)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("movie.twinCrystals.stepBlueMinus", { step: DOOR1_BLUE_STEP })}</span>
        </button>
        <button
          type="button"
          className={`${STEP_BTN} bg-[#0284C7] hover:bg-[#0EA5E9]`}
          disabled={blueVal >= BLUE_MAX_STEPS * DOOR1_BLUE_STEP}
          aria-label={t("movie.twinCrystals.stepBluePlus", { step: DOOR1_BLUE_STEP })}
          onClick={() => onBlueStep(1)}
        >
          <span>◆ {t("movie.twinCrystals.stepBluePlus", { step: DOOR1_BLUE_STEP })}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

type TracksState = { run?: number; redSteps: number; blueSteps: number; touched: boolean };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const uid = useId().replace(/:/g, "");
  const [predictState, setPredict] = useState<QuizState>({ wrong: [], at: -9 });
  const [tracksState, setTracks] = useState<TracksState>({ redSteps: 0, blueSteps: 0, touched: false });
  const [door2State, setDoor2] = useState<QuizState>({ wrong: [], at: -9 });

  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  // --- Challenge 1: Predict 15 / 18 / 54 ----------------------------------
  const wrongPredict = predictState.run === runs.predict ? predictState.wrong : [];
  const answerPredict = (value: number) => {
    if (turn !== "predict" || wrongPredict.includes(value)) return;
    if (value === DOOR1_LCM) {
      solve();
      return;
    }
    setPredict({ run: runs.predict, wrong: [...wrongPredict, value], at: wall });
    sfx("oops");
    react(t(value === 15 ? "movie.twinCrystals.hintPredict15" : "movie.twinCrystals.hintPredict54"));
  };

  // --- Challenge 2: Hands-on tracks (6, 12, 18 and 9, 18) -----------------
  const tracksFresh = tracksState.run === runs.tracks;
  const redSteps = at("door1Open") >= 0 ? 3 : tracksFresh ? tracksState.redSteps : 0;
  const blueSteps = at("door1Open") >= 0 ? 2 : tracksFresh ? tracksState.blueSteps : 0;
  const redVal = redSteps * DOOR1_RED_STEP;
  const blueVal = blueSteps * DOOR1_BLUE_STEP;
  const tracksTouched = tracksFresh && tracksState.touched;

  const updateTracks = (nextRed: number, nextBlue: number) => {
    if (turn !== "tracks") return;
    const clampedRed = Math.min(RED_MAX_STEPS, Math.max(0, nextRed));
    const clampedBlue = Math.min(BLUE_MAX_STEPS, Math.max(0, nextBlue));
    setTracks({ run: runs.tracks, redSteps: clampedRed, blueSteps: clampedBlue, touched: true });
    const rVal = clampedRed * DOOR1_RED_STEP;
    const bVal = clampedBlue * DOOR1_BLUE_STEP;
    if (rVal === DOOR1_LCM && bVal === DOOR1_LCM) {
      solve();
      return;
    }
    if (rVal > DOOR1_LCM) {
      sfx("oops");
      react(t("movie.twinCrystals.hintRedPast", { red: rVal }));
      return;
    }
    if (bVal > DOOR1_LCM) {
      sfx("oops");
      react(t("movie.twinCrystals.hintBluePast", { blue: bVal }));
      return;
    }
    const changedTo = clampedRed !== redSteps ? rVal : bVal;
    sfx("zip", clampedRed + clampedBlue);
    speak(String(changedTo));
  };

  // --- Challenge 3: Door 2 alone (4s & 10s -> 20) -------------------------
  const wrongDoor2 = door2State.run === runs.door2 ? door2State.wrong : [];
  const answerDoor2 = (value: number) => {
    if (turn !== "door2" || wrongDoor2.includes(value)) return;
    if (value === DOOR2_LCM) {
      solve();
      return;
    }
    setDoor2({ run: runs.door2, wrong: [...wrongDoor2, value], at: wall });
    sfx("oops");
    if (value === 10) react(t("movie.twinCrystals.hintDoor2_10"));
    else if (value === 14) react(t("movie.twinCrystals.hintDoor2_14"));
    else react(t("movie.twinCrystals.hintDoor2_40"));
  };

  // --- Shared visual timing -----------------------------------------------
  const inDoor2Phase = at("secondDoor") >= 0;
  const inFinale = at("lcmName") >= 0;

  // Cave lighting floods when Door 2 opens!
  const caveLight =
    at("lcmName") >= 0
      ? 1
      : at("door2Open") >= 0
        ? easeInOut(since("door2Open", 5.2, 2.5))
        : 0;

  const door1OpenAmt = at("door1Open") >= 0 && !inDoor2Phase ? easeOut(since("door1Open", 2.8, 1.8)) : 0;
  const door2OpenAmt = at("door2Open") >= 0 ? easeOut(since("door2Open", 5.0, 1.8)) : 0;
  const activeDoorOpen = inDoor2Phase ? door2OpenAmt : door1OpenAmt;

  // Which multiples are visible on the tracks board?
  let redValues: number[] = [];
  let blueValues: number[] = [];
  const trackMax = inDoor2Phase ? 22 : redVal > 18 || blueVal > 18 ? 27 : 20;
  let syncValue: number | null = null;
  let showUnknown = false;

  if (!inDoor2Phase) {
    if (at("flashZero") >= 0 && at("tracks") < 0) {
      redValues = [0];
      blueValues = [0];
      if (now === "flashZero") syncValue = 0;
      if (at("flashSix") >= 0) redValues = [0, 6];
      if (at("flashNine") >= 0) blueValues = [0, 9];
      if (now === "flashNine" || now === "predict") showUnknown = true;
    } else if (at("tracks") >= 0) {
      redValues = Array.from({ length: redSteps + 1 }, (_, i) => i * DOOR1_RED_STEP);
      blueValues = Array.from({ length: blueSteps + 1 }, (_, i) => i * DOOR1_BLUE_STEP);
      if (redVal === DOOR1_LCM && blueVal === DOOR1_LCM) syncValue = DOOR1_LCM;
    }
  } else {
    if (now === "secondDoor" || now === "door2") {
      redValues = [0];
      blueValues = [0];
      if (now === "secondDoor") syncValue = 0;
      showUnknown = true;
    } else if (at("door2Open") >= 0) {
      const rCount = 1 + [0.4, 1.0, 1.6, 2.2, 2.8].filter((d) => since("door2Open", d, 0.25) >= 1).length;
      const bCount = 1 + [4.0, 4.8].filter((d) => since("door2Open", d, 0.25) >= 1).length;
      redValues = Array.from({ length: rCount }, (_, i) => i * DOOR2_RED_STEP);
      blueValues = Array.from({ length: bCount }, (_, i) => i * DOOR2_BLUE_STEP);
      if (rCount === 6 && bCount === 3) syncValue = DOOR2_LCM;
    }
  }

  // Crystal flash states
  const redLit = !inDoor2Phase
    ? (now === "flashZero" && at("flashZero") >= 0.3) ||
      (now === "flashSix" && at("flashSix") >= 1.2) ||
      (now === "tracks" && redVal > 0 && redVal % DOOR1_RED_STEP === 0) ||
      now === "door1Open"
    : (now === "secondDoor" && at("secondDoor") >= 3.2) ||
      (now === "door2Open" && at("door2Open") >= 0.4) ||
      inFinale;

  const blueLit = !inDoor2Phase
    ? (now === "flashZero" && at("flashZero") >= 0.3) ||
      (now === "flashNine" && at("flashNine") >= 1.0) ||
      (now === "tracks" && blueVal > 0 && blueVal % DOOR1_BLUE_STEP === 0) ||
      now === "door1Open"
    : (now === "secondDoor" && at("secondDoor") >= 5.8) ||
      (now === "door2Open" && at("door2Open") >= 4.0) ||
      inFinale;

  const activeRedStep = inDoor2Phase ? DOOR2_RED_STEP : DOOR1_RED_STEP;
  const activeBlueStep = inDoor2Phase ? DOOR2_BLUE_STEP : DOOR1_BLUE_STEP;

  const aliJump = hop("predictRight", 2) + hop("door1Open", 4) + hop("door2Open", 5) + hop("bye", 2);
  const budiJump = calm ? 0 : aliJump * 0.85;
  const aliPose: AliPose = POSES[now] ?? {};
  const aliEnter = calm ? 1 : easeOut(ramp(at("intro"), 0, 1.1));
  const aliWaving = now === "intro" || now === "bye";

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={CAVE_PALETTE} X={X} planet={{ x: 350, y: 40, scale: 0.35 }}>
      <defs>
        <linearGradient id={`${uid}caveWall`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#090D1F" />
          <stop offset="1" stopColor="#1B163C" />
        </linearGradient>
        <linearGradient id={`${uid}caveFloor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2E265B" />
          <stop offset="1" stopColor="#11102B" />
        </linearGradient>
      </defs>

      {/* Full-bleed cave rock backdrop covering tall & wide viewports */}
      <rect x="-1400" y="-600" width="3200" height="1000" fill={`url(#${uid}caveWall)`} />
      {/* Cave arch ceiling & stalactites anchored to top of viewport */}
      <g transform={`translate(0 ${Math.min(0, view.y + 8)})`}>
        <path
          d="M-1400 -600 H1800 V34 L1100 36 L920 22 L650 42 L510 20 L430 46 L355 18 L285 44 L215 16 L145 42 L75 20 L15 40 L-140 22 L-380 38 L-1400 34 Z"
          fill="#0F132E"
        />
        {[-60, 55, 165, 290, 395].map((sx, i) => (
          <polygon
            key={sx}
            points={`${X(sx) - 5},14 ${X(sx)},${36 + (i % 2) * 10} ${X(sx) + 5},14`}
            fill={i % 2 === 0 ? "#6366F1" : "#38BDF8"}
            opacity="0.32"
          />
        ))}
      </g>
      {/* Subtle cave rock ribs */}
      <path
        d="M-800 300 C-400 180 -100 220 200 210 C500 200 800 180 1200 300 V500 H-800 Z"
        fill="#15193D"
        opacity="0.7"
      />
      {/* Cave floor */}
      <rect x="-1400" y={FLOOR_Y - 12} width="3200" height="520" fill={`url(#${uid}caveFloor)`} />
      <line x1="-1400" y1={FLOOR_Y - 12} x2="1800" y2={FLOOR_Y - 12} stroke="#4338CA" strokeOpacity="0.45" strokeWidth="3" />

      {/* Ambient cave crystals in far background */}
      {[-130, -60, 460, 530].map((cx, i) => (
        <polygon
          key={cx}
          points={`${X(cx) - 8},${FLOOR_Y - 10} ${X(cx)},${FLOOR_Y - 48 - (i % 2) * 16} ${X(cx) + 8},${FLOOR_Y - 10}`}
          fill={i % 2 === 0 ? "#4F46E5" : "#0EA5E9"}
          opacity="0.28"
        />
      ))}

      {/* Warm golden daylight streaming from the open doorway when Door 2 opens */}
      {caveLight > 0 ? (
        <g opacity={caveLight}>
          <rect x="-1400" y="-600" width="3200" height="1600" fill="#4338CA" opacity="0.38" />
          <polygon
            points={`${X(322) - 34},${FLOOR_Y - 82} ${X(322) + 34},${FLOOR_Y - 82} ${X(322) + 260},${FLOOR_Y + 240} ${X(322) - 520},${FLOOR_Y + 240}`}
            fill="#FDE68A"
            opacity="0.22"
          />
          <polygon
            points={`${X(322) - 24},${FLOOR_Y - 82} ${X(322) + 24},${FLOOR_Y - 82} ${X(322) + 120},-140 ${X(322) - 420},-140`}
            fill="#FEF08A"
            opacity="0.16"
          />
          <circle cx={X(322)} cy={FLOOR_Y - 56} r="240" fill="#FEF08A" opacity="0.22" />
        </g>
      ) : null}

      {/* Twin Tracks Board (shown from flashZero through tracks, and in Door 2 phase before lcmName) */}
      {at("flashZero") >= 0 && !inFinale ? (
        <TwinTracksBoard
          cx={X(200)}
          y={40}
          redLabel={t("movie.twinCrystals.redTrackLabel", { step: activeRedStep })}
          blueLabel={t("movie.twinCrystals.blueTrackLabel", { step: activeBlueStep })}
          redValues={redValues}
          blueValues={blueValues}
          maxValue={trackMax}
          syncValue={syncValue}
          showUnknown={showUnknown}
          badgeText={
            syncValue !== null && syncValue > 0
              ? t("movie.twinCrystals.syncAt", { value: syncValue })
              : inDoor2Phase
                ? t("movie.twinCrystals.door2Tag")
                : t("movie.twinCrystals.door1Tag")
          }
        />
      ) : null}

      {/* Intro/Rule header tag before tracks appear */}
      {at("flashZero") < 0 ? (
        <Tag
          x={X(200)}
          y={54}
          text={at("rule") >= 0 ? t("movie.twinCrystals.door1Tag") : t("movie.twinCrystals.doorLocked")}
          color={at("rule") >= 0 ? "#22D3EE" : "#FBBF24"}
          scale={backOut(since(at("rule") >= 0 ? "rule" : "intro", 0.3, 0.4))}
        />
      ) : null}

      {/* Cave Exit Door */}
      <CaveDoor
        x={X(322)}
        y={FLOOR_Y}
        open={activeDoorOpen}
        lightFill={caveLight}
        redLit={redLit}
        blueLit={blueLit}
      />

      {/* Twin Crystals */}
      <CaveCrystal
        kind="red"
        x={X(182)}
        y={FLOOR_Y}
        stepText={t("movie.twinCrystals.secValue", { value: activeRedStep })}
        lit={redLit}
        wall={wall}
        calm={calm}
        label={
          turn === "tracks"
            ? t("movie.twinCrystals.crystalButtonLabel", {
                color: t("movie.twinCrystals.redShort"),
                step: DOOR1_RED_STEP,
              })
            : undefined
        }
        onPress={turn === "tracks" ? () => updateTracks(redSteps + 1, blueSteps) : undefined}
      />
      <CaveCrystal
        kind="blue"
        x={X(236)}
        y={FLOOR_Y}
        stepText={t("movie.twinCrystals.secValue", { value: activeBlueStep })}
        lit={blueLit}
        wall={wall}
        calm={calm}
        label={
          turn === "tracks"
            ? t("movie.twinCrystals.crystalButtonLabel", {
                color: t("movie.twinCrystals.blueShort"),
                step: DOOR1_BLUE_STEP,
              })
            : undefined
        }
        onPress={turn === "tracks" ? () => updateTracks(redSteps, blueSteps + 1) : undefined}
      />

      {/* Sync arc connecting the two crystals when they flash together */}
      {syncValue !== null ? (
        <path
          d={`M${X(182)} ${FLOOR_Y - 72} Q${X(209)} ${FLOOR_Y - 104} ${X(236)} ${FLOOR_Y - 72}`}
          fill="none"
          stroke="#FDE047"
          strokeWidth="4"
          strokeLinecap="round"
        />
      ) : null}

      {/* Hand hint during Challenge 2 before first tap */}
      {turn === "tracks" && !tracksTouched && at("tracks") > 1.2 ? (
        <g transform={`translate(${X(182)} ${FLOOR_Y - 54}) scale(0.68)`}>
          <HintHand x={0} y={0} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
        </g>
      ) : null}

      {/* Ali & Budi standing on the left of the cave floor */}
      <g transform={`translate(${X(52) - (1 - aliEnter) * 140} ${FLOOR_Y - aliJump}) scale(0.76)`}>
        <Ali
          pose={aliWaving ? { ...aliPose, right: 145 + (calm ? 0 : Math.sin(wall * 9) * 22) } : aliPose}
          wall={wall}
          talking={talking}
          calm={calm}
        />
        {now === "flashNine" || now === "predict" || now === "door2" ? <PuzzledMarks e={at(now)} wall={wall} /> : null}
        {now === "predictRight" || now === "lcmName" ? <IdeaBulb e={at(now)} wall={wall} /> : null}
      </g>
      <Budi
        x={X(118) - (1 - aliEnter) * 140}
        y={FLOOR_Y - budiJump}
        wall={wall}
        calm={calm}
        happy={now === "door1Open" || now === "door2Open" || now === "lcmName" || now === "bye"}
        waving={aliWaving}
      />

      {/* Status readout during Challenge 2 */}
      {turn === "tracks" ? (
        <g role="status">
          <Tag
            x={X(200)}
            y={356}
            text={t("movie.twinCrystals.tracksStatus", { red: redVal, blue: blueVal })}
            color="#FBBF24"
            scale={0.98}
          />
        </g>
      ) : null}

      {/* Door opened celebration tag */}
      {now === "door1Open" ? (
        <Tag
          x={X(200)}
          y={356}
          text={t("movie.twinCrystals.doorOpen")}
          color="#34D399"
          scale={1.06 * backOut(since("door1Open", 0.2, 0.4))}
        />
      ) : null}

      {/* Finale LCM / KPK Recap Card */}
      {inFinale ? (
        <g transform={`translate(${X(200)} 96) scale(${backOut(since("lcmName", 0.2, 0.5))})`}>
          <rect x="-172" y="-56" width="344" height="114" rx="18" fill="#0B132B" fillOpacity="0.95" stroke="#FBBF24" strokeWidth="3.5" />
          <text x="0" y="-26" textAnchor="middle" fontSize="14.5" fontWeight="900" fill="#FBBF24">
            {t("movie.twinCrystals.lcmBadge")}
          </text>
          <rect x="-152" y="-8" width="142" height="36" rx="10" fill="#1E293B" stroke="#FB7185" strokeWidth="2" />
          <text x="-81" y="15" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
            {t("movie.twinCrystals.lcmExample1")}
          </text>
          <rect x="10" y="-8" width="142" height="36" rx="10" fill="#1E293B" stroke="#38BDF8" strokeWidth="2" />
          <text x="81" y="15" textAnchor="middle" fontSize="15" fontWeight="800" fill="#FFFFFF">
            {t("movie.twinCrystals.lcmExample2")}
          </text>
          {now === "bye" ? (
            <BigText x={0} y={44} size={15} color="#34D399">
              {t("movie.twinCrystals.recap")}
            </BigText>
          ) : null}
        </g>
      ) : null}

      {/* Challenge 1 bubbles: 15, 18, 54 */}
      {turn === "predict" ? (
        <AnswerBubbles
          options={CH1_OPTIONS}
          xs={[84, 200, 316].map(X)}
          y={368}
          r={40}
          e={at("predict")}
          wall={wall}
          calm={calm}
          wrong={wrongPredict}
          wrongAt={predictState.at}
          onAnswer={answerPredict}
        />
      ) : null}

      {/* Challenge 3 bubbles: 10, 14, 20, 40 */}
      {turn === "door2" ? (
        <AnswerBubbles
          options={CH3_OPTIONS}
          xs={[64, 154, 246, 336].map(X)}
          y={370}
          r={35}
          e={at("door2")}
          wall={wall}
          calm={calm}
          wrong={wrongDoor2}
          wrongAt={door2State.at}
          onAnswer={answerDoor2}
        />
      ) : null}

      {/* Portaled accessible controls for Challenge 2 */}
      {turn === "tracks" && controls
        ? createPortal(
            <TrackStepControls
              redVal={redVal}
              blueVal={blueVal}
              onRedStep={(d) => updateTracks(redSteps + d, blueSteps)}
              onBlueStep={(d) => updateTracks(redSteps, blueSteps + d)}
            />,
            controls
          )
        : null}

      <Confetti e={calm ? 0 : at("door1Open") - 0.05} x={X(256)} y={160} />
      <Confetti e={calm ? 0 : at("door2Open") - 5.2} x={X(256)} y={150} />
    </SpaceStage>
  );
}

export const TWIN_CRYSTALS_MOVIE: LessonMovie = {
  cues: CUES,
  Scene,
  poster: { cue: "flashZero", at: 3.0 },
};
