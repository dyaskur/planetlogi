import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Check, DoorOpen, Rocket as RocketIcon } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { ROCKET_LIFT_RECORDINGS } from "./rocketLiftRecordings";
import { Countdown, flight, GROUND, LiftoffSmoke, sceneClock, SpaceStage, type Palette } from "./stage";
import { BigText, Confetti, HintHand, noise, SceneButton, StarRock, Tag } from "./props";
import { backOut, clamp01, easeInOut, easeOut, lerp, ramp, type MovieCue } from "./timeline";

type Sum = { start: number; more: number };
/** One ride to the top: 4 → 7 → 12, then 18 and the cockpit on floor 20. */
const FIRST: Sum = { start: 4, more: 3 };
const RIDE: Sum = { start: 7, more: 5 };
/** Written as 5 + 13. The lift may start from either number. */
const CHOICE: Sum = { start: 13, more: 5 };
/** Both starts, in the order of the sum, so nothing hints at the quicker one. */
const STARTS = [CHOICE.more, CHOICE.start];
/** The lift waits down here, out of view, until the learner has chosen a start. */
const PARKED = 1;
/** How long the choice stays on screen while the lift travels to it. */
const PICK_TIME = 1.2;
/** When Ali names each start. */
const NAME_AT = [3, 4.1];
const totalOf = (sum: Sum) => sum.start + sum.more;
const TOP_FLOOR = 20;
/** The cockpit has no battery door, so rides stop one floor below it. */
const LAST_DOOR = TOP_FLOOR - 1;

const numeral = (n: number) => ({ en: String(n), id: String(n) });
/** The windows go dark, because the batteries are empty. */
const POWER_OFF = 2.5;
/** When the three doors with spare batteries open, and when the note shows each floor. */
const DOORS_AT = [1, 1.6, 2.2];
const ROWS_AT = [0.7, 1.2, 1.7];
/** When Ali runs to the lift. */
const BOARDING = 4.4;
/** When the lift leaves for floors 2, 3 and 4. */
const WARM_UP = [1.7, 2.7, 3.7];
/** When Ali points at each floor that counts. */
const POINT_AT = [3.6, 4.5, 5.4];
const LAST_FLOORS = [0.4, 1.5];
const LIFTOFF = 3.4;
/** Both ways to 18, floor by floor at the same speed. */
const WAY_STEP = 0.2;
const LONG_WAY = 0.7;
const SHORT_WAY = 4.2;

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: { en: "Hi, I'm Ali! My rocket has twenty floors!", id: "Halo, aku Ali! Roketku punya dua puluh lantai!" },
    min: 4.6,
    sfx: [{ at: 0.2, kind: "whoosh" }, { at: 1.7, kind: "whoosh" }, { at: 3.6, kind: "pop", step: 9 }],
  },
  {
    id: "stop",
    say: { en: "I want to fly to that purple planet. But my rocket's batteries are empty!", id: "Aku mau terbang ke planet ungu itu. Tapi baterai roketku habis!" },
    min: 5.6,
    sfx: [{ at: 0.6, kind: "whoosh" }, { at: POWER_OFF, kind: "thud" }],
  },
  {
    id: "need",
    say: { en: "There are three spare ones, kept behind doors on different floors.", id: "Ada tiga baterai cadangan di balik pintu, di lantai berbeda." },
    min: 5.6,
    sfx: DOORS_AT.map((at, step) => ({ at, kind: "pop" as const, step: step * 2 })),
  },
  {
    id: "note",
    say: { en: "This note tells us which floors. Let's take the lift and get them all!", id: "Catatan ini petunjuk lantainya. Yuk, naik lift dan ambil semuanya!" },
    min: BOARDING + 1.6,
    sfx: [{ at: 0.1, kind: "zip" }, ...ROWS_AT.map((at, step) => ({ at, kind: "pop" as const, step: step * 2 })), { at: BOARDING, kind: "whoosh" }],
  },
  {
    id: "up",
    say: { en: "We take the lift! Two, three, four.", id: "Kita naik lift! Dua, tiga, empat." },
    min: WARM_UP[2]! + 1.3,
    words: [{ at: 0.05, say: { en: "We take the lift!", id: "Kita naik lift!" } }, ...WARM_UP.map((at, i) => ({ at, say: numeral(i + 2) }))],
    sfx: WARM_UP.map((at, step) => ({ at, kind: "pop" as const, step })),
  },
  { id: "first", turn: true, say: { en: "The first battery is on floor four plus three. Press Up three times!", id: "Baterai pertama di lantai empat tambah tiga. Tekan Naik tiga kali!" } },
  {
    id: "found1",
    say: { en: "Seven! Four plus three makes seven.", id: "Tujuh! Empat tambah tiga sama dengan tujuh." },
    min: 3.8,
    sfx: [{ at: 0.1, kind: "whoosh" }, { at: 0.4, kind: "tada" }, { at: 2.4, kind: "zip" }],
  },
  {
    id: "steps",
    say: { en: "We start on floor four. Then we go up: one, two, three!", id: "Kita mulai di lantai empat. Lalu naik: satu, dua, tiga!" },
    min: POINT_AT[2]! + 1.5,
    words: [
      { at: 0.05, say: { en: "We start on floor four. Then we go up:", id: "Kita mulai di lantai empat. Lalu naik:" } },
      ...POINT_AT.map((at, i) => ({ at, say: numeral(i + 1) })),
    ],
    sfx: [{ at: 0.3, kind: "pop" }, ...POINT_AT.map((at, step) => ({ at, kind: "pop" as const, step }))],
  },
  { id: "ride", turn: true, say: { en: "The second battery is on floor seven plus five. Go up, then press Open!", id: "Baterai kedua di lantai tujuh tambah lima. Naik, lalu tekan Buka!" }, sfx: [{ at: 0.2, kind: "whoosh" }] },
  {
    id: "found2",
    say: { en: "Twelve! Seven plus five makes twelve.", id: "Dua belas! Tujuh tambah lima sama dengan dua belas." },
    min: 3.8,
    sfx: [{ at: 0.1, kind: "whoosh" }, { at: 0.4, kind: "tada" }, { at: 2.4, kind: "zip" }],
  },
  {
    id: "order",
    say: { en: "The last one is on floor five plus thirteen! We can start from five, or from thirteen.", id: "Yang terakhir di lantai lima tambah tiga belas! Kita bisa mulai dari lima, atau dari tiga belas." },
    min: 5.8,
    sfx: [{ at: 0.2, kind: "whoosh" }, ...NAME_AT.map((at) => ({ at, kind: "pop" as const, step: 3 }))],
  },
  { id: "choose", turn: true, say: { en: "Which start gets us there quicker? Choose one!", id: "Mulai dari lantai mana supaya cepat sampai? Pilih satu!" } },
  {
    id: "found3",
    say: { en: "Eighteen! That's all three batteries!", id: "Delapan belas! Tiga baterai sudah lengkap!" },
    min: 3.8,
    sfx: [{ at: 0.1, kind: "whoosh" }, { at: 0.4, kind: "tada" }, { at: 2.4, kind: "zip" }],
  },
  {
    id: "ways",
    say: { en: "From five, it's thirteen floors up. From thirteen, only five! Same floor, less work.", id: "Dari lima, naik tiga belas lantai. Dari tiga belas, cukup lima! Hasilnya sama, tapi lebih cepat." },
    min: 7.4,
    sfx: [
      ...Array.from({ length: CHOICE.start }, (_, step) => ({ at: LONG_WAY + step * WAY_STEP, kind: "pop" as const, step: step % 8 })),
      ...Array.from({ length: CHOICE.more }, (_, step) => ({ at: SHORT_WAY + step * WAY_STEP, kind: "pop" as const, step })),
      { at: SHORT_WAY + CHOICE.more * WAY_STEP + 0.2, kind: "idea" },
    ],
  },
  {
    id: "top",
    say: { en: "Nineteen, twenty. We're in the cockpit!", id: "Sembilan belas, dua puluh. Sampai di kokpit!" },
    min: 5.4,
    words: [...LAST_FLOORS.map((at, i) => ({ at, say: numeral(totalOf(CHOICE) + 1 + i) })), { at: 2.6, say: { en: "We're in the cockpit!", id: "Sampai di kokpit!" } }],
    sfx: [...LAST_FLOORS.map((at, step) => ({ at, kind: "pop" as const, step: step + 6 })), ...[3.5, 3.9, 4.3].map((at) => ({ at, kind: "zip" as const }))],
  },
  { id: "go", turn: true, say: { en: "All three batteries are in. Ready to fly! Press Launch!", id: "Ketiga baterai terpasang. Roketnya siap terbang! Tekan Luncurkan!" } },
  {
    id: "launch",
    say: { en: "Three, two, one... blast off!", id: "Tiga, dua, satu... meluncur!" },
    min: 6,
    words: [
      { at: 0.1, say: { en: "Three", id: "Tiga" } },
      { at: 1.2, say: { en: "Two", id: "Dua" } },
      { at: 2.3, say: { en: "One", id: "Satu" } },
      { at: LIFTOFF, say: { en: "Blast off!", id: "Meluncur!" } },
    ],
    sfx: [{ at: 0.1, kind: "pop" }, { at: 1.2, kind: "pop" }, { at: 2.3, kind: "pop" }, { at: LIFTOFF, kind: "launch" }],
  },
  {
    id: "bye",
    say: { en: "Remember: start with the bigger number, then count on. See you next time!", id: "Ingat ya, mulai dari angka yang lebih besar, lalu hitung maju. Sampai jumpa!" },
    min: 6,
    sfx: [{ at: 0.6, kind: "idea" }, { at: 2.4, kind: "tada" }],
  },
];

const SKY: Palette = {
  sky: ["#0B1236", "#1D3B78", "#E08A6B"], hill: "#1F6F63", ground: ["#2A9D74", "#0E4F43"], crater: "#0B453B", shine: "#7BE0B0", planet: ["#C4B5FD", "#6D28D9"],
};
const CYAN = "#22D3EE";
const GOLD = "#FBBF24";

const POSES: Record<string, AliPose> = {
  stop: { left: 25, right: 125, look: { x: 1, y: -0.6 } },
  need: { left: 25, right: 150, look: { x: 0.4, y: -1 } },
  note: { left: 150, right: 150, look: { x: 0, y: -1 } },
  up: { right: 60, look: { x: 0, y: -1 } },
  first: { right: 120, look: { x: 0, y: -1 } },
  found1: { left: 140, right: 140, mood: "wow", look: { x: -1, y: 0 } },
  steps: { right: 100, look: { x: 1, y: 0.4 } },
  ride: { right: 60, look: { x: 0, y: -1 } },
  found2: { left: 140, right: 140, mood: "wow", look: { x: -1, y: 0 } },
  order: { left: 130, mood: "puzzled", look: { x: 1, y: -0.4 } },
  choose: { left: 60, look: { x: -1, y: 0 } },
  found3: { left: 140, right: 140, mood: "wow", look: { x: -1, y: 0 } },
  top: { left: 90, look: { x: -1, y: 0 } },
  go: { left: 90, look: { x: -1, y: 0.3 } },
};

// --- The rocket -------------------------------------------------------------
/** At least 48 px on a phone, where the stage is about 343 px wide for 400 units. */
const FLOOR = 62;
const HALF = 92;
const BASE = GROUND - 34;
const ROOF = BASE - TOP_FLOOR * FLOOR;
/** Middle of the lift shaft and of the doors, seen from the middle of the rocket. */
const SHAFT = 54;
const DOOR = -7;
const floorY = (n: number) => BASE - (n - 0.5) * FLOOR;

/** `y` in the scene shows at (`sx`, `sy`) on the stage, `z` times as large. */
type Camera = { z: number; y: number; sx: number; sy: number };
const blend = (a: Camera, b: Camera, k: number): Camera => ({ z: lerp(a.z, b.z, k), y: lerp(a.y, b.y, k), sx: lerp(a.sx, b.sx, k), sy: lerp(a.sy, b.sy, k) });

function Battery({ x, y, scale, wall = 0 }: { x: number; y: number; scale: number; wall?: number }) {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <circle r="21" fill="#FDE68A" opacity={0.3 + 0.12 * Math.sin(wall * 5)} />
      <rect x="-6" y="-19" width="12" height="6" rx="2" fill="#CBD5E1" />
      <rect x="-12" y="-15" width="24" height="31" rx="6" fill="#0E7490" stroke="#A5F3FC" strokeWidth="2.5" />
      <StarRock x={0} y={1} r={9} />
    </g>
  );
}

/** The battery that ran out, with a red light. */
function EmptyBattery({ x, y, scale, wall, calm }: { x: number; y: number; scale: number; wall: number; calm: boolean }) {
  if (scale <= 0.01) return null;
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x="-6" y="-19" width="12" height="6" rx="2" fill="#94A3B8" />
      <rect x="-12" y="-15" width="24" height="31" rx="6" fill="#0B1026" stroke="#CBD5E1" strokeWidth="2.5" />
      <rect x="-8" y="8" width="16" height="4" rx="1.5" fill="#EF4444" opacity={calm || wall % 1 < 0.6 ? 1 : 0.25} />
      <path d="M-4 -9 L4 -1 M4 -9 L-4 -1" stroke="#EF4444" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

/** Room behind a door. `open` slides both halves aside. */
function Door({ open, battery, empty, wall }: { open: number; battery: number; empty: boolean; wall: number }) {
  return (
    <g transform={`translate(${DOOR} 0)`}>
      <rect x="-25" y="-24" width="50" height="50" rx="6" fill={open > 0 ? "#1E3A5F" : "#64748B"} />
      {open > 0 ? (
        <>
          <path d="M-25 18 H25 V20 Q25 26 19 26 H-19 Q-25 26 -25 20 Z" fill="#0F2440" />
          {/* An empty room only has a sleepy plant in it. */}
          {empty ? (
            <g>
              <path d="M0 10 Q-13 4 -11 -7 Q-1 -4 0 10 Q1 -8 12 -9 Q13 4 0 10" fill="#4ADE80" />
              <path d="M-8 9 H8 L6 20 H-6 Z" fill="#F97316" />
            </g>
          ) : null}
          <Battery x={0} y={1} scale={battery} wall={wall} />
        </>
      ) : null}
      {[-1, 1].map((side) => (
        <g key={side}>
          <rect x={side < 0 ? -25 : lerp(0, 20, open)} y="-24" width={lerp(25, 5, open)} height="50" rx={3} fill="#94A3C8" stroke="#64748B" strokeWidth="1.5" />
          {open < 0.3 ? <circle cx={side * 5} cy="2" r="2.2" fill="#475569" /> : null}
        </g>
      ))}
    </g>
  );
}

function NumberTile({ n, color, scale = 1 }: { n: number; color?: string; scale?: number }) {
  return (
    <g transform={`translate(-59.5 0) scale(${scale})`}>
      <rect x="-23.5" y="-21" width="47" height="42" rx="10" fill={color ?? "#FFFFFF"} stroke={color ? "#0B1026" : "#94A3C8"} strokeWidth="2.5" />
      <text y="10.5" textAnchor="middle" fontSize="29" fontWeight="800" fill="#0B1026">
        {n}
      </text>
    </g>
  );
}

type Tower = {
  /** Floor of the lift, also between floors. Null while Ali is outside. */
  lift: number | null;
  /** 1 covers the inside with the outer wall. */
  closed: number;
  /** Lit windows in the outer wall. */
  lit: number;
  marked: number[];
  /** Size of the marked number tiles. */
  tile: number;
  /** Darkens every floor but these. */
  only: readonly number[] | null;
  door: { floor: number; open: number; battery: number; empty: boolean } | null;
  /** How many batteries are in the cockpit. */
  power: number;
  flame: number;
  wall: number;
  calm: boolean;
  shows: (floor: number) => boolean;
  children: ReactNode;
};

/** Cutaway rocket around x = 0. Its floors are a number line that stands upright. */
function RocketTower({ lift, closed, lit, marked, tile, only, door, power, flame, wall, calm, shows, children }: Tower) {
  const uid = useId().replace(/:/g, "");
  const hull = `url(#${uid}hull)`;
  const here = lift === null ? null : Math.round(lift);
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}hull`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#BFCBE8" />
        </linearGradient>
      </defs>
      {flame > 0 ? (
        <g transform={`translate(0 ${GROUND - 6}) scale(2.6 ${flame * 3.4 * (calm ? 1 : 0.85 + Math.abs(Math.sin(wall * 40)) * 0.3)})`}>
          <path d="M-26 0 Q-30 44 0 92 Q30 44 26 0 Z" fill="#F97316" />
          <path d="M-14 0 Q-16 30 0 58 Q16 30 14 0 Z" fill="#FDE68A" />
        </g>
      ) : null}
      <path d={`M-84 ${BASE - 170} L-172 ${GROUND} L-84 ${BASE + 6} Z M84 ${BASE - 170} L172 ${GROUND} L84 ${BASE + 6} Z`} fill="#F97316" stroke="#C2410C" strokeWidth="4" strokeLinejoin="round" />
      <path d={`M-62 ${BASE} H62 L74 ${GROUND - 4} H-74 Z`} fill="#475569" />
      <path d={`M${-HALF} ${ROOF} C${-HALF} ${ROOF - 90} -34 ${ROOF - 160} 0 ${ROOF - 182} C34 ${ROOF - 160} ${HALF} ${ROOF - 90} ${HALF} ${ROOF} Z`} fill={hull} />
      <path d={`M-52 ${ROOF - 128} C-36 ${ROOF - 154} -16 ${ROOF - 172} 0 ${ROOF - 182} C16 ${ROOF - 172} 36 ${ROOF - 154} 52 ${ROOF - 128} Q0 ${ROOF - 112} -52 ${ROOF - 128} Z`} fill="#F97316" />
      <circle cy={ROOF - 58} r="27" fill={power >= 3 ? "#FDE68A" : "#1E293B"} stroke="#6366F1" strokeWidth="9" />
      <rect x={-HALF} y={ROOF} width={HALF * 2} height={BASE - ROOF} fill={hull} />

      {closed < 1 ? (
        <>
          <rect x={SHAFT - 31} y={ROOF + 3} width="62" height={BASE - ROOF - 6} fill="#0F1B45" />
          {Array.from({ length: TOP_FLOOR }, (_, i) => i + 1)
            .filter(shows)
            .map((n) => {
              const opened = door?.floor === n ? door : null;
              return (
                <g key={n} transform={`translate(0 ${floorY(n)})`}>
                  <rect x={-HALF + 5} y={-FLOOR / 2 + 2} width={HALF * 2 - 10} height={FLOOR - 4} rx="7" fill={n === TOP_FLOOR ? "#C7D2FE" : n % 2 ? "#E2E8F5" : "#EEF2FB"} />
                  <rect x={SHAFT - 31} y={-FLOOR / 2} width="62" height={FLOOR} fill="#0F1B45" />
                  <path d={`M${SHAFT - 31} ${FLOOR / 2} h9 M${SHAFT + 31} ${FLOOR / 2} h-9`} stroke="#6366F1" strokeWidth="4" />
                  <NumberTile n={n} />
                  {n === TOP_FLOOR ? (
                    <g>
                      <path d="M-32 -20 H18 V6 H-32 Z" fill="#0F1B45" stroke="#6366F1" strokeWidth="2.5" strokeLinejoin="round" />
                      {[-22, -7, 8].map((x, slot) => (
                        <rect key={x} x={x - 6} y="-15" width="12" height="16" rx="3" fill={power > slot ? "#FDE047" : "#334155"} />
                      ))}
                      <path d="M-34 6 H20 L15 26 H-29 Z" fill="#6366F1" />
                    </g>
                  ) : (
                    <Door open={opened?.open ?? 0} battery={opened?.battery ?? 0} empty={opened?.empty ?? false} wall={wall} />
                  )}
                </g>
              );
            })}
          {only
            ? Array.from({ length: TOP_FLOOR }, (_, i) => i + 1)
                .filter((n) => shows(n) && !only.includes(n))
                .map((n) => <rect key={n} x={-HALF} y={floorY(n) - FLOOR / 2} width={HALF * 2} height={FLOOR + 0.5} fill="#0B1026" opacity="0.62" />)
            : null}
          {/* Floors that matter now. They grow when the rocket is far away. */}
          {[...(here === null || marked.includes(here) ? [] : [here]), ...marked].map((n) => (
            <g key={n} transform={`translate(0 ${floorY(n)})`}>
              <NumberTile n={n} color={n === here ? GOLD : CYAN} scale={marked.includes(n) ? tile : 1} />
            </g>
          ))}
          {lift !== null ? (
            <g>
              <line x1={SHAFT} y1={ROOF + 3} x2={SHAFT} y2={floorY(lift) - 28} stroke="#94A3C8" strokeWidth="3" />
              <g transform={`translate(${SHAFT} ${floorY(lift)})`}>
                <rect x="-28" y="-29" width="56" height="58" rx="9" fill="#38BDF8" stroke={GOLD} strokeWidth="3" />
                <path d="M-24 27 H24" stroke="#0369A1" strokeWidth="4" strokeLinecap="round" />
                {children}
              </g>
            </g>
          ) : null}
        </>
      ) : null}
      {closed > 0 ? (
        <g opacity={closed}>
          <rect x={-HALF} y={ROOF} width={HALF * 2} height={BASE - ROOF + 1} fill={hull} />
          {[5, 10, 15].map((n) => (
            <rect key={n} x={-HALF} y={BASE - n * FLOOR - 5} width={HALF * 2} height="10" fill="#6366F1" />
          ))}
          {Array.from({ length: TOP_FLOOR }, (_, i) => (
            <circle key={i} cy={floorY(i + 1)} r="20" fill={lit > i ? "#FDE047" : "#1E293B"} stroke="#94A3C8" strokeWidth="6" />
          ))}
        </g>
      ) : null}
      <path d={`M${-HALF} ${BASE} V${ROOF} M${HALF} ${BASE} V${ROOF}`} stroke="#94A3C8" strokeWidth="4" />
    </g>
  );
}

/** One arrow for each floor the lift goes up. The start floor has none. */
function StepArrow({ from, side = 1, label, scale = 1 }: { from: number; side?: 1 | -1; label?: number; scale?: number }) {
  const y = floorY(from) - 9;
  const top = floorY(from + 1) + 11;
  const x = side * (HALF + 4);
  return (
    <g>
      {[{ color: "#0B1026", width: 9 }, { color: GOLD, width: 5 }].map(({ color, width }) => (
        <path
          key={color}
          d={`M${x} ${y} C${x + side * 30} ${y - 5} ${x + side * 30} ${top + 5} ${x + side * 3} ${top} M${x + side * 13} ${top - 7} L${x + side * 2} ${top} L${x + side * 11} ${top + 10}`}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {label === undefined ? null : <BigText x={x + side * 38} y={(y + top) / 2} size={(label > 9 ? 21 : 25) * scale} color={GOLD}>{label}</BigText>}
    </g>
  );
}

const BUTTON =
  "relative inline-flex min-h-14 short:min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-2xl px-2 text-lg font-extrabold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]";
const LIVE = "cursor-pointer";
const IDLE = "cursor-default opacity-40";

/** A hand on the button to press next. */
function PointAt() {
  return (
    <svg viewBox="-28 -26 62 84" className="pointer-events-none absolute top-[20%] -right-1 z-10 h-16 w-12 motion-safe:animate-bounce" aria-hidden="true">
      <HintHand x={0} y={0} press={0.6} />
    </svg>
  );
}

/** The two start floors as one question. Both look the same, so the learner has to think. */
function StartCards({ picked, nudge, onChoose }: { picked: number | null; nudge: boolean; onChoose: (start: number) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="relative grid h-full grid-cols-2 gap-3">
      {STARTS.map((value) => {
        const chosen = picked === value;
        const look = chosen ? "bg-[#FBBF24]" : picked === null ? `${LIVE} bg-[#22D3EE] hover:bg-[#67E8F9]` : "bg-[#22D3EE] opacity-30";
        return (
          <button
            key={value}
            type="button"
            aria-label={t("movie.lift.startFrom", { value })}
            aria-disabled={picked !== null}
            className={`flex h-full min-w-12 flex-col items-center justify-center rounded-3xl border-4 border-white leading-none font-extrabold text-[#0B1026] transition-colors focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24] ${look} ${nudge && picked === null ? "motion-safe:animate-pulse" : ""}`}
            onClick={() => onChoose(value)}
          >
            <span className="text-base">{t("movie.lift.floorWord")}</span>
            <span className="mt-1 inline-flex items-center gap-1.5 text-4xl">
              {chosen ? <Check className="h-8 w-8 stroke-[4]" aria-hidden="true" /> : null}
              {value}
            </span>
          </button>
        );
      })}
      {picked === null ? (
        <span className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#0B1026] bg-white px-2.5 py-1 text-sm leading-none font-extrabold text-[#0B1026]" aria-hidden="true">
          {t("movie.lift.or")}
        </span>
      ) : null}
    </div>
  );
}

/** The buttons of the lift. They stay in place all movie long. Only the choice of a start floor takes their place. */
function LiftPanel({ up, down, open, point, nudge, launch, choosing, picked, onChoose, onMove, onOpen, onLaunch }: {
  up: boolean;
  down: boolean;
  open: boolean;
  /** Puts a hand on the button that comes next, to show how the lift works. */
  point: "up" | "open" | null;
  /** Lights up what to press next when the learner waits. */
  nudge: boolean;
  launch: boolean;
  choosing: boolean;
  /** The start that was just chosen, while the lift travels there. */
  picked: number | null;
  onChoose: (start: number) => void;
  onMove: (by: 1 | -1) => void;
  onOpen: () => void;
  onLaunch: () => void;
}) {
  const { t } = useTranslation("academy");
  const upRef = useRef<HTMLButtonElement>(null);
  const chose = useRef(false);
  // The card that was pressed is gone now, so the keyboard goes on from the button that comes next.
  useEffect(() => {
    if (choosing || !chose.current) return;
    chose.current = false;
    upRef.current?.focus({ preventScroll: true });
  }, [choosing]);

  // aria-disabled keeps the keyboard focus on a button that rests for a moment.
  return (
    <div className="px-3 pb-3 short:pb-2">
      <div className={`mx-auto max-w-md motion-safe:transition-[height] motion-safe:duration-300 ${choosing ? "h-24" : "h-14 short:h-12"}`}>
        {choosing ? (
          <StartCards
            picked={picked}
            nudge={nudge}
            onChoose={(start) => {
              chose.current = true;
              onChoose(start);
            }}
          />
        ) : launch ? (
          <button type="button" className={`${BUTTON} ${LIVE} w-full bg-[#DC2626] text-white hover:bg-[#EF4444]`} onClick={onLaunch}>
            <RocketIcon className="h-6 w-6 shrink-0" aria-hidden="true" />
            {t("movie.lift.launch")}
          </button>
        ) : (
          <div className="grid grid-cols-[1fr_1.35fr_1fr] gap-2">
            <button type="button" aria-disabled={!down} className={`${BUTTON} ${down ? `${LIVE} hover:bg-white/25` : IDLE} bg-white/15`} onClick={() => onMove(-1)}>
              <ArrowDown className="h-5 w-5 shrink-0" aria-hidden="true" />
              {t("movie.lift.down")}
            </button>
            <button ref={upRef} type="button" aria-disabled={!up} className={`${BUTTON} ${up ? `${LIVE} hover:bg-[#67E8F9]` : IDLE} ${point === "up" ? "ring-4 ring-white" : ""} bg-[#22D3EE] text-[#0B1026]`} onClick={() => onMove(1)}>
              <ArrowUp className="h-6 w-6 shrink-0" aria-hidden="true" />
              {t("movie.lift.up")}
              {point === "up" ? <PointAt /> : null}
            </button>
            <button type="button" aria-disabled={!open} className={`${BUTTON} ${open ? `${LIVE} hover:bg-[#FCD34D]` : IDLE} ${point === "open" ? "ring-4 ring-white" : open && nudge ? "ring-4 ring-white motion-safe:animate-pulse" : ""} bg-[#FBBF24] text-[#111827]`} onClick={onOpen}>
              <DoorOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
              {t("movie.lift.open")}
              {point === "open" ? <PointAt /> : null}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

type RideId = "first" | "ride" | "choose";
type Ride = {
  run?: number;
  /** Null until the learner chooses where the lift starts. */
  start: number | null;
  /** When the learner chose the start, if they did. */
  picked: number | null;
  pos: number;
  /** Where the lift and the camera were when the learner last moved. */
  from: number;
  shot: Camera | null;
  at: number;
  misses: number;
  /** When the door on this floor opened, if it did. */
  opened: number | null;
};
const RIDES: Record<RideId, { sum: Sum; next: string; before: number }> = {
  first: { sum: FIRST, next: "found1", before: FIRST.start },
  ride: { sum: RIDE, next: "found2", before: RIDE.start },
  choose: { sum: CHOICE, next: "found3", before: PARKED },
};

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [rides, setRides] = useState<Partial<Record<RideId, Ride>>>({});
  const { X, now, since } = sceneClock({ at, calm }, CUES, view);
  const spread = X(201) - X(200);
  /** Middle of the rocket, in the scene and on the stage. */
  const rocketX = X(252);

  // --- Shots ------------------------------------------------------------------
  const wholeRocket: Camera = { z: 0.27, y: GROUND, sx: X(236), sy: 412 };
  const inside = (lowest: number, z = 1): Camera => ({ z, y: BASE - (lowest - 1) * FLOOR, sx: rocketX, sy: 430 });
  const bothStarts = inside(4, 0.42);
  const cockpit = (z: number): Camera => ({ z, y: floorY(TOP_FLOOR), sx: rocketX, sy: 250 });

  // --- The learner's rides ----------------------------------------------------
  const rideOf = (id: RideId): Ride => {
    const { sum, next, before } = RIDES[id];
    // Jumping back to before a challenge shows it unplayed.
    const saved = at(id) >= 0 ? rides[id] : undefined;
    const ride: Ride = saved && saved.run === runs[id]
      ? saved
      : { run: runs[id], start: id === "choose" ? null : sum.start, picked: null, pos: before, from: before, shot: null, at: -9, misses: 0, opened: null };
    return at(next) >= 0 && ride.pos !== totalOf(sum) ? { ...ride, start: sum.start, picked: null, pos: totalOf(sum), from: totalOf(sum), shot: null, at: -9 } : ride;
  };
  const liftOf = (ride: Ride) => lerp(ride.from, ride.pos, calm ? 1 : easeInOut(clamp01((wall - ride.at) / (Math.abs(ride.pos - ride.from) > 1.5 ? 0.9 : 0.4))));
  /** The start floor stays in view for five floors, so every arrow can be counted. */
  const shotOf = (ride: Ride): Camera => {
    const goal = ride.start === null ? bothStarts : inside(Math.max(ride.start, ride.pos - 5));
    // After a choice, both starts stay in view until the lift has arrived.
    const wait = ride.picked === ride.at ? PICK_TIME - 0.3 : 0;
    return ride.shot ? blend(ride.shot, goal, calm ? Number(wall - ride.at >= wait) : easeInOut(clamp01((wall - ride.at - wait) / 0.8))) : goal;
  };

  const current: RideId = at("order") >= 0 ? "choose" : at("ride") >= 0 ? "ride" : "first";
  const ride = rideOf(current);
  /** The learner is choosing where the lift starts, or the lift is on its way to that floor. */
  const picking = ride.start !== null && ride.picked !== null && wall - ride.picked < PICK_TIME;
  const choosing = turn === "choose" && (ride.start === null || picking);
  const riding = turn === current && !choosing;
  const sum = RIDES[current].sum;
  const total = totalOf(sum);
  const need = ride.start === null ? 0 : total - ride.start;
  const climbed = ride.start === null ? 0 : ride.pos - ride.start;

  // --- Camera -----------------------------------------------------------------
  const shotFor = (cue: string): Camera => {
    switch (cue) {
      case "hello":
        return blend({ z: 1.3, y: GROUND, sx: X(275), sy: 300 }, wholeRocket, calm ? Number(at("hello") > 1.7) : easeInOut(since("hello", 1.7, 1.3)));
      case "stop": case "need": case "note": case "launch":
        return wholeRocket;
      case "up":
        return inside(0.7);
      case "first": case "found1": case "steps":
        return shotOf(rideOf("first"));
      case "ride": case "found2":
        return shotOf(rideOf("ride"));
      case "order": case "ways":
        return bothStarts;
      case "choose": case "found3":
        return shotOf(rideOf("choose"));
      case "top":
        return inside(15.4);
      case "go":
        return cockpit(1.45);
      default:
        return { ...cockpit(0.95), sx: X(288) };
    }
  };
  const cueIdx = CUES.findIndex((cue) => cue.id === now);
  const settled = shotFor(now);
  // The last scene starts in space, so there is no trip from the ground.
  const camera = cueIdx === 0 || now === "bye" ? settled : blend(shotFor(CUES[cueIdx - 1]!.id), settled, calm ? 1 : easeInOut(since(now, 0, 1.1)));
  const midY = view.y + view.h / 2;
  const onStage = (x: number, y: number) => ({ x: camera.sx + camera.z * x, y: camera.sy + camera.z * (y - camera.y) });
  const sceneCamera: [number, number, number] = [camera.z, 200 + (rocketX - (camera.sx - 200) / camera.z - 200) / spread, camera.y + 220 - midY - (camera.sy - midY) / camera.z];
  const shows = (floor: number) => {
    const { y } = onStage(0, floorY(floor));
    return y > view.y - FLOOR * camera.z && y < view.y + view.h + FLOOR * camera.z;
  };

  // --- Where the lift is --------------------------------------------------------
  const liftNow = () => {
    if (at("top") >= 0) return LAST_FLOORS.reduce((floor, delay) => floor + (calm ? Number(at("top") >= delay) : easeInOut(since("top", delay, 0.7))), totalOf(CHOICE));
    if (now === "order") return lerp(totalOf(RIDE), PARKED, calm ? 1 : easeInOut(since("order", 0.2, 1.3)));
    if (at("first") >= 0) return liftOf(ride);
    return WARM_UP.reduce((floor, delay) => floor + (calm ? Number(at("up") >= delay) : easeInOut(since("up", delay, 0.6))), 1);
  };
  const lift = liftNow();

  // --- What the learner does ----------------------------------------------------
  /** The first ride is over once the door opens. The lift waits for that on the right floor. */
  const arrived = riding && current === "first" && ride.pos === total;
  const canOpen = riding && ride.start !== null && (current !== "first" || arrived);
  const save = (change: Partial<Ride>) => setRides({ ...rides, [current]: { ...ride, run: runs[current], ...change } });
  const chooseStart = (value: number) => {
    if (!choosing || ride.start !== null) return;
    save({ start: value, picked: wall, pos: value, from: lift, shot: shotOf(ride), at: wall, misses: 0, opened: null });
    sfx("whoosh");
    const more = total - value;
    react(t(more < value ? "movie.lift.quick" : "movie.lift.slow", { start: value, count: more }), t("movie.lift.goUp"));
  };
  const chooseAgain = () => {
    if (!riding) return;
    save({ start: null, picked: null, pos: PARKED, from: lift, shot: shotOf(ride), at: wall, misses: 0, opened: null });
    sfx("whoosh");
    react(t("movie.lift.whichStart"), t("movie.lift.whichStart"));
  };
  const move = (by: 1 | -1) => {
    if (!riding || ride.start === null) return;
    const pos = ride.pos + by;
    if (arrived || pos < ride.start || pos > LAST_DOOR) return;
    save({ pos, from: lift, shot: shotOf(ride), at: wall, opened: null });
    sfx("pop", pos - ride.start);
    // The first ride shows how the lift works, so it stops by itself and Ali says what comes next.
    if (current === "first" && pos === total) react(t("movie.lift.pressOpen", { floor: pos }), t("movie.lift.pressOpen", { floor: pos }));
    else speak(String(pos));
  };
  const open = () => {
    if (!canOpen) return;
    if (ride.pos === total) {
      solve();
      return;
    }
    const start = ride.start!;
    const misses = ride.misses + 1;
    save({ misses, opened: wall });
    sfx("oops");
    if (climbed === 0) react(t("movie.lift.notMoved", { start }));
    else if (climbed === need - 1) react(t("movie.lift.startNotCounted", { start }));
    else if (climbed > need) react(t("movie.lift.tooFar", { count: climbed - need, start, need }));
    else if (misses < 3) react(t("movie.lift.tooFew", { count: climbed, start, need }));
    else react(need > start ? t("movie.lift.switchStart", { big: sum.start, count: sum.more }) : t("movie.lift.countArrows", { need }));
  };

  // --- Things on their way --------------------------------------------------------
  const found = (["found1", "found2", "found3"] as const).map((id) => ({ id, floor: totalOf(RIDES[id === "found1" ? "first" : id === "found2" ? "ride" : "choose"].sum) }));
  const finding = found.find(({ id }) => id === now);
  const door = finding
    ? { floor: finding.floor, open: calm ? 1 : easeOut(since(finding.id, 0.05, 0.4)), battery: at(finding.id) < 1.5 ? 0.9 * backOut(since(finding.id, 0.3, 0.45)) : 0, empty: false }
    : ride.opened !== null && riding
      ? { floor: ride.pos, open: calm ? 1 : easeOut(clamp01((wall - ride.opened) / 0.35)), battery: 0, empty: true }
      : null;
  const socket = (i: number) => ({ x: Math.min(X(200) + 160 * Math.min(spread, 1.5) - 32, view.x + view.w - 85) + i * 28, y: view.y + 30 });
  const loaded = [3.4, 3.8, 4.2].map((delay) => since("top", delay, 0.6));
  const power = at("go") >= 0 ? 3 : loaded.filter((k) => k >= 1).length;

  const climb = since("launch", LIFTOFF, 2.4) ** 2;
  const rise = now === "launch" ? climb * 1900 : 0;
  const flame = now === "launch" && at("launch") > LIFTOFF - 0.6 ? 1.2 : now === "bye" ? 1 : 0;
  const closed = at("up") < 0 ? 1 : at("launch") >= 0 ? (now === "bye" ? 0 : since("launch", 0, 0.7)) : 1 - since("up", 0, 0.7);
  const boarded = since("note", BOARDING, 1.4);
  const lit = () => {
    if (at("launch") >= 0) return TOP_FLOOR;
    if (at("stop") < 0) return Math.floor(since("hello", 2.2, 1.4) * TOP_FLOOR);
    const off = at("stop") - POWER_OFF;
    return off < 0 || (!calm && off > 0.2 && off < 0.4) ? TOP_FLOOR : 0;
  };
  const quake = !calm && now === "launch" && at("launch") > LIFTOFF && at("launch") < LIFTOFF + 1.8 ? 4 : 0;

  // --- Labels ---------------------------------------------------------------------
  const inRide = at("first") >= 0 && at("top") < 0 && now !== "ways" && now !== "order" && ride.start !== null && !picking;
  const solvedSum = turn !== current && at(RIDES[current].next) >= 0;
  const helped = solvedSum || current === "first" || ride.misses > 0 || need > 5;
  const label = (i: number) => (now === "steps" ? (at("steps") >= POINT_AT[i]! ? i + 1 : undefined) : helped ? i + 1 : undefined);
  const boardCue = at("ways") >= 0 ? "ways" : current === "choose" ? "order" : current;
  const board = now === "ways" || (at("first") >= 0 && at("top") < 0) ? backOut(since(boardCue, 0.2, 0.45)) : 0;
  const shown = current === "choose" ? `${sum.more} + ${sum.start}` : `${sum.start} + ${sum.more}`;
  const boardX = X(78);
  const boardScale = spread > 1.4 ? 1.2 : 1;
  /** The sum hangs below the "your turn" sign, wherever the top of the stage is. */
  const boardY = view.y + (spread > 1.4 ? 56 : 66) + 43 * boardScale;
  const startSpot = ride.start === null ? null : onStage(-HALF, floorY(ride.start));
  const idle = wall - ride.at;
  const doorSpot = onStage(DOOR, floorY(ride.pos));
  /** Which start floors are named so far. */
  const named = choosing ? STARTS : now === "order" ? STARTS.filter((_, i) => at("order") >= NAME_AT[i]!) : [];
  const thinking = now === "order" ? backOut(since("order", 0.9, 0.5)) : choosing ? 1 - (ride.picked === null ? 0 : clamp01((wall - ride.picked) / 0.3)) : 0;
  const pose = POSES[now] ?? {};
  const waving = now === "hello" || now === "bye" ? { ...pose, right: 145 + (calm ? 0 : Math.sin(wall * 9) * 22) } : pose;
  const cheer = finding && !calm && at(finding.id) < 1.6 ? Math.abs(Math.sin(at(finding.id) * 6.3)) * 3 : 0;
  const walkIn = calm ? 1 : easeOut(ramp(at("hello"), 0, 1.1));
  const strolling = !calm && walkIn > 0 && walkIn < 1;
  /** Ali steps up to the learner to tell why the lift ride is needed, then runs to the rocket. */
  const near = calm ? Number(boarded <= 0) : easeInOut(since("stop", 0, 0.7)) * (1 - easeInOut(boarded));
  const storyX = X(92);
  /** Middle of the free space above Ali. */
  const storyY = (view.y + 286) / 2;
  const planet = { x: X(338) - (sceneCamera[1] - 200) * 0.25, y: 54 - (sceneCamera[2] - 220) * 0.2 };
  const nose = { x: camera.sx + 8, y: camera.sy - 393 };

  return (
    <g>
      <SpaceStage
        view={view}
        wall={wall}
        camera={sceneCamera}
        palette={SKY}
        X={X}
        quake={quake}
      >
        {now === "bye" ? (
          <g>
            <rect x="-2600" y="-3000" width="5600" height="6000" fill="#0B1236" opacity="0.8" />
            {Array.from({ length: 26 }, (_, i) => {
              const fall = calm ? 0 : wall * (150 + noise(i, 21) * 160);
              const y = floorY(TOP_FLOOR) - 260 + ((noise(i, 22) * 620 + fall) % 620);
              return <line key={i} x1={200 + (noise(i, 23) - 0.5) * 620} x2={200 + (noise(i, 23) - 0.5) * 620} y1={y} y2={y + (calm ? 2 : 22)} stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="2.5" strokeLinecap="round" />;
            })}
          </g>
        ) : null}
        <g transform={`translate(${rocketX + (rise > 0 && !calm ? Math.sin(wall * 60) * 4 : 0)} ${-rise})`}>
          <RocketTower
            lift={at("up") >= 0 ? lift : null}
            closed={closed}
            lit={lit()}
            marked={ride.start !== null && inRide ? [ride.start] : now === "ways" ? [sum.more, sum.start, total] : []}
            tile={lerp(1.9, 1, clamp01((camera.z - 0.42) / 0.5))}
            only={now === "order" && at("order") > 0.8 ? named : choosing ? STARTS : null}
            door={door}
            power={power}
            flame={flame}
            wall={wall}
            calm={calm}
            shows={shows}
          >
            <g transform={`translate(0 ${26 - cheer}) scale(.36)`}>
              <Ali pose={waving} wall={wall} talking={talking} calm={calm} />
            </g>
          </RocketTower>
          {inRide && ride.start !== null
            ? Array.from({ length: climbed }, (_, i) =>
                lift >= ride.start! + i + 0.6 ? <StepArrow key={i} from={ride.start! + i} label={label(i)} scale={now === "steps" ? backOut(since("steps", POINT_AT[i]!, 0.4)) : 1} /> : null
              )
            : null}
          {now === "ways"
            ? ([[-1, sum.more, LONG_WAY], [1, sum.start, SHORT_WAY]] as const).map(([side, start, delay]) =>
                Array.from({ length: total - start }, (_, i) => (at("ways") >= delay + i * WAY_STEP ? <StepArrow key={`${side}${i}`} from={start + i} side={side} /> : null))
              )
            : null}
        </g>
        {at("stop") < 0 ? (
          <g transform={`translate(${rocketX - 150 - (1 - walkIn) * 190} ${GROUND + 14 - (strolling ? Math.abs(Math.sin(wall * 9)) * 12 : 0)})`}>
            <Ali pose={waving} wall={wall} talking={talking} calm={calm} />
          </g>
        ) : null}
        <LiftoffSmoke e={at("launch") - LIFTOFF} x={rocketX} y={GROUND} size={2.6} />
      </SpaceStage>

      {/* Tap above the lift to go up and below it to go down. The buttons do the same with a name. */}
      {riding && ride.start !== null ? (
        <rect
          x={rocketX - HALF}
          y={view.y}
          width={HALF * 2 + 50}
          height={view.h}
          fill="transparent"
          className="cursor-pointer"
          data-testid="lift-shaft"
          aria-hidden="true"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const y = view.y + ((event.clientY - box.top) / (box.height || 1)) * view.h;
            move(y > onStage(0, floorY(lift) + FLOOR / 2).y ? -1 : 1);
          }}
        />
      ) : null}

      {/* The door next to the lift opens with a tap too, like the Open button */}
      {canOpen ? (
        <g transform={`translate(${doorSpot.x} ${doorSpot.y})`} aria-hidden="true">
          {arrived ? <rect x="-30" y="-29" width="60" height="60" rx="10" fill={GOLD} fillOpacity={calm ? 0.25 : 0.18 + 0.14 * Math.sin(wall * 5)} stroke={GOLD} strokeWidth="5" /> : null}
          <rect x="-31" y="-31" width="62" height="62" fill="transparent" className="cursor-pointer" data-testid="lift-door" onClick={open} />
        </g>
      ) : null}

      {/* The sum */}
      {board > 0 ? (
        <g transform={`translate(${boardX} ${boardY}) scale(${board * boardScale})`}>
          <rect x="-67" y="-43" width="134" height="86" rx="18" fill="#0B1026" stroke={solvedSum ? "#34D399" : "#6366F1"} strokeWidth="3.5" />
          <BigText x={0} y={-17} size={now === "ways" ? 21 : 33}>{now === "ways" ? `${shown} = ${total}` : shown}</BigText>
          {now === "ways" ? (
            <BigText x={0} y={18} size={21 * backOut(since("ways", SHORT_WAY - 0.3, 0.4))} color={GOLD}>{`${sum.start} + ${sum.more} = ${total}`}</BigText>
          ) : (
            <BigText x={0} y={20} size={33} color={solvedSum ? "#34D399" : GOLD}>{`= ${solvedSum ? total : "?"}`}</BigText>
          )}
          {/* The sum is the floor of a battery, like on the note */}
          {now === "ways" ? null : <Battery x={60} y={-38} scale={0.8} />}
        </g>
      ) : null}

      {/* The floor display, also read out by screen readers */}
      {at("up") >= 0.6 && at("go") < 0 && now !== "ways" && now !== "order" && !choosing ? (
        <g transform={`translate(${boardX} ${boardY + 43 * boardScale + 21})`} role="status">
          <rect x="-58" y="-17" width="116" height="34" rx="10" fill="#0B1026" />
          <text y="7" textAnchor="middle" fontSize="20" fontWeight="800" fill={CYAN}>
            {t("movie.lift.floor", { value: Math.round(lift) })}
          </text>
        </g>
      ) : null}

      {/* The start floor is a place, not a step */}
      {startSpot && inRide ? (
        <Tag x={startSpot.x - 44} y={startSpot.y} text={t("movie.lift.startTag")} color={CYAN} scale={now === "steps" ? backOut(since("steps", 0.3, 0.45)) : 1} />
      ) : null}

      {/* Batteries */}
      {at("stop") >= POWER_OFF + 0.2 && at("go") < 0 ? (
        <g>
          <rect x={socket(0).x - 19} y={socket(0).y - 21} width="94" height="42" rx="21" fill="#0B1026" stroke="#6366F1" strokeWidth="2.5" opacity="0.92" />
          {[0, 1, 2].map((i) => {
            const spot = socket(i);
            const find = found[i]!;
            const fly = calm ? Number(at(find.id) >= 1.5) : since(find.id, 1.5, 0.9);
            const leave = calm ? Math.floor(loaded[i]!) : loaded[i]!;
            const p = leave > 0 ? flight(leave, spot, onStage(-22 + i * 15, floorY(TOP_FLOOR) - 7), 10) : flight(fly, onStage(DOOR, floorY(find.floor)), spot, 30);
            return (
              <g key={find.id}>
                <rect x={spot.x - 8} y={spot.y - 11} width="16" height="23" rx="5" fill="none" stroke="#94A3C8" strokeWidth="2" strokeDasharray="4 3" opacity={backOut(since("stop", POWER_OFF + 0.3 + i * 0.2, 0.3))} />
                {fly > 0 && leave < 1 ? <Battery x={p.x} y={p.y} scale={lerp(0.9, 0.7, fly)} wall={wall} /> : null}
              </g>
            );
          })}
        </g>
      ) : null}

      {/* Why Ali needs the lift: the batteries are empty, the spare ones are behind doors, and a note says where */}
      {now === "stop"
        ? Array.from({ length: 9 }, (_, i) => {
            const spot = flight((i + 1) / 10, nose, planet, 26);
            return at("stop") > 0.5 + i * 0.09 ? <circle key={i} cx={spot.x} cy={spot.y} r="3.2" fill={GOLD} /> : null;
          })
        : null}
      {now === "stop" ? <EmptyBattery x={storyX} y={storyY} scale={3 * backOut(since("stop", POWER_OFF + 0.3, 0.45))} wall={wall} calm={calm} /> : null}
      {now === "need"
        ? DOORS_AT.map((delay, i) => (
            <g key={delay} transform={`translate(${storyX + (i - 1) * 58} ${storyY}) scale(${backOut(since("need", 0.1 + i * 0.12, 0.4))})`}>
              <rect x="-27" y="-60" width="54" height="92" rx="9" fill="#E2E8F5" stroke="#6366F1" strokeWidth="2.5" />
              <text y="-35" textAnchor="middle" fontSize="23" fontWeight="800" fill="#0B1026">?</text>
              <g transform={`translate(${-DOOR * 0.92} 3) scale(.92)`}>
                <Door open={calm ? Number(at("need") >= delay) : easeOut(since("need", delay, 0.4))} battery={0.95 * backOut(since("need", delay + 0.15, 0.4))} empty={false} wall={wall} />
              </g>
            </g>
          ))
        : null}
      {now === "note" && boarded < 1 ? (
        <g transform={`translate(${storyX} ${storyY}) scale(${backOut(since("note", 0.1, 0.45)) * (1 - boarded)}) rotate(-3)`}>
          <rect x="-66" y="-72" width="132" height="144" rx="10" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="3" />
          <rect x="-20" y="-81" width="40" height="16" rx="3" fill="#F472B6" />
          <text y="-44" textAnchor="middle" fontSize="18" fontWeight="800" fill="#92400E">
            {t("movie.lift.floorWord")}
          </text>
          {[`${FIRST.start} + ${FIRST.more}`, `${RIDE.start} + ${RIDE.more}`, `${CHOICE.more} + ${CHOICE.start}`].map((floors, i) => (
            <g key={floors} transform={`translate(0 ${-18 + i * 35}) scale(${backOut(since("note", ROWS_AT[i]!, 0.35))})`}>
              <Battery x={-42} y={0} scale={0.72} />
              <text x="16" y="8.5" textAnchor="middle" fontSize="25" fontWeight="800" fill="#0B1026">
                {floors}
              </text>
            </g>
          ))}
        </g>
      ) : null}
      {at("stop") >= 0 && at("up") < 0 && boarded < 1 ? (
        <g
          transform={`translate(${lerp(camera.sx - lerp(150, 40, boarded) * camera.z, storyX - 14, near)} ${lerp(camera.sy + 14 * camera.z, 430, near)}) scale(${lerp(camera.z, 0.95, near)})`}
          opacity={1 - ramp(boarded, 0.85, 0.15)}
        >
          <Ali pose={now === "stop" && at("stop") > POWER_OFF ? { left: 30, right: 60, mood: "puzzled", look: { x: 1, y: -0.4 } } : waving} wall={wall} talking={talking} calm={calm} />
        </g>
      ) : null}

      {/* Where may the lift start? The cards in the panel ask the same. */}
      {named.map((value) => {
        const spot = onStage(-HALF, floorY(value));
        const pop = backOut(since("order", NAME_AT[STARTS.indexOf(value)]!, 0.4));
        const bob = calm || !choosing || picking ? 0 : Math.sin(wall * 3.2) * 3;
        return (
          <g key={value} opacity={picking && ride.start !== value ? 0.3 : 1}>
            <g transform={`translate(${spot.x + bob} ${spot.y}) scale(${pop})`}>
              <StartFlag value={value} chosen={picking && ride.start === value} />
            </g>
            {/* Tapping a floor chooses it too. The cards do the same with a name. */}
            {choosing && ride.start === null ? (
              <rect x={spot.x - 78} y={spot.y - 34} width={78 + HALF * 2 * camera.z} height="68" fill="transparent" className="cursor-pointer" data-testid={`start-${value}`} aria-hidden="true" onClick={() => chooseStart(value)} />
            ) : null}
          </g>
        );
      })}
      {thinking > 0 ? (
        <g transform={`translate(${boardX - 8} ${428 + (calm ? 0 : Math.sin(wall * 2) * 4)}) scale(${0.95 * thinking})`}>
          <ellipse cy="4" rx="38" ry="8" fill={CYAN} opacity="0.45" />
          <Ali pose={POSES.order!} wall={wall} talking={talking} calm={calm} />
        </g>
      ) : null}
      {current === "choose" && riding ? (
        <g transform={`translate(${boardX} ${boardY + 43 * boardScale + 78})`}>
          <SceneButton label={t("movie.lift.changeStart")} onPress={chooseAgain}>
            {/* Big enough for a finger on a phone held sideways, where the stage is small */}
            <rect x="-66" y="-36" width="132" height="72" fill="transparent" />
            <rect x="-62" y="-28" width="124" height="56" rx="18" fill="#312E81" stroke="#A5B4FC" strokeWidth="2.5" />
            <path d="M-43 -6 A10 10 0 1 1 -46 4 M-45 -14 V-5 H-36" fill="none" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <text x="15" y="6.5" textAnchor="middle" fontSize="18" fontWeight="800" fill="#FFFFFF">
              {t("movie.lift.change")}
            </text>
          </SceneButton>
        </g>
      ) : null}
      {/* Two ways to the same floor */}
      {now === "ways"
        ? ([[-1, sum.more, LONG_WAY], [1, sum.start, SHORT_WAY]] as const).map(([side, start, delay]) => {
            const steps = total - start;
            const { y } = onStage(0, (floorY(start) + floorY(total)) / 2);
            const x = camera.sx + side * (HALF * camera.z + 58);
            const count = Math.min(steps, Math.floor((at("ways") - delay) / WAY_STEP) + 1);
            return count > 0 ? (
              <g key={side}>
                <BigText x={x} y={y} size={count === steps ? 42 : 34} color={GOLD}>{count}</BigText>
                <BigText x={x} y={y + 29} size={17}>{t("movie.lift.floors", { count })}</BigText>
              </g>
            ) : null;
          })
        : null}

      {found.map(({ id, floor }) => {
        const spot = onStage(DOOR, floorY(floor));
        return <Confetti key={id} e={calm ? 0 : at(id) - 0.4} x={spot.x} y={spot.y} />;
      })}
      {now === "hello" && at("hello") > 3.4 ? <BigText x={wholeRocket.sx + 62} y={86} size={46 * backOut(since("hello", 3.5, 0.4))} color={GOLD}>{TOP_FLOOR}</BigText> : null}
      {now === "launch" ? <Countdown e={at("launch")} x={X(110)} y={190} /> : null}
      {now === "bye" ? (
        <g>
          {/* The planet Ali wanted to fly to */}
          <g transform={`translate(${X(76)} ${calm ? 372 : lerp(520, 372, easeOut(ramp(at("bye"), 0.2, 4)))})`}>
            <circle r="66" fill="#7C3AED" />
            <path d="M-46 -47 A66 66 0 0 1 56 -34 Q0 -12 -46 -47 Z" fill="#A78BFA" />
            <path d="M-62 -10 C-128 26 -60 44 10 22 C84 -2 128 -46 60 -28" fill="none" stroke="#FDE68A" strokeWidth="9" strokeLinecap="round" />
          </g>
          <Tag x={X(108)} y={62} text={t("movie.lift.recap")} color={GOLD} scale={1.05 * backOut(since("bye", 0.5, 0.45))} />
          <BigText x={X(108)} y={112} size={33 * backOut(since("bye", 1.3, 0.45))}>{`${sum.start} + ${sum.more} = ${total}`}</BigText>
          <Confetti e={calm ? 0 : at("bye") - 2.4} x={X(150)} y={130} />
        </g>
      ) : null}

      {controls
        ? createPortal(
            <LiftPanel
              up={riding && !arrived && ride.pos < LAST_DOOR}
              down={riding && !arrived && climbed > 0}
              open={canOpen}
              point={arrived ? "open" : riding && at(current) > 0.8 && (current === "first" || (climbed === 0 && idle > 2)) ? "up" : null}
              nudge={choosing ? at("choose") > 4 && idle > 4 : climbed > 0 && idle > 6}
              launch={turn === "go"}
              choosing={choosing}
              picked={ride.start}
              onChoose={chooseStart}
              onMove={move}
              onOpen={open}
              onLaunch={solve}
            />,
            controls
          )
        : null}
    </g>
  );
}

/** Sign that points at a start floor, with its tip at (0, 0). */
function StartFlag({ value, chosen }: { value: number; chosen: boolean }) {
  return (
    <g>
      <path d="M-72 -26 Q-72 -30 -68 -30 H-20 Q-16 -30 -14 -26 L0 0 L-14 26 Q-16 30 -20 30 H-68 Q-72 30 -72 26 Z" fill={chosen ? GOLD : CYAN} stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round" />
      <text x="-42" y="12" textAnchor="middle" fontSize="35" fontWeight="800" fill="#0B1026">
        {value}
      </text>
    </g>
  );
}

export const ROCKET_LIFT_MOVIE: LessonMovie = {
  cues: CUES,
  Scene,
  poster: { cue: "found1", at: 1.2 },
  recordings: ROCKET_LIFT_RECORDINGS,
};
