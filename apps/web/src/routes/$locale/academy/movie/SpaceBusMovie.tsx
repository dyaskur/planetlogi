import { useRef, useState, type ComponentType, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, UserPlus } from "lucide-react";
import type { MikoPose } from "./Miko";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import {
  cameraAt, Countdown, flight, GROUND, IdeaBulb, LiftoffSmoke, localPoint, MikoActor, sceneClock, SpaceStage, type CameraShot, type Palette,
} from "./stage";
import { BigText, Confetti, HintHand, Tag } from "./props";
import { backOut, clamp01, easeInOut, easeOut, lerp, type MovieCue } from "./timeline";

/** First bus: eight friends sit already and three get on. */
const FIRST = { seated: 8, more: 3 };
/** Second bus: two groups wait, and the learner chooses which one sits down first. */
const GROUPS = { small: 4, big: 9 };
/** Then five more friends come running. The learner predicts the last seat they will fill. */
const LATE = { seated: GROUPS.small + GROUPS.big, more: 5 };
const LAST = LATE.seated + LATE.more;
const SEATS = 20;

const numeral = (n: number) => ({ en: String(n), id: String(n) });
const LEAVE = 0.9;
const LIFTOFF = 3.4;
const LINE_FROM = 3;
const LINE_STEP = 0.8;
const CHECK_FROM = 1.7;
const CHECK_STEP = 0.95;
/** In "same", the long way shows first. The quick way follows. */
const QUICK_WAY = 4.2;

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: { en: "Hi, I'm Miko! Eight friends are already on this bus.", id: "Halo, aku Miko! Sudah ada delapan teman di bus ini." },
    sfx: [{ at: 0.2, kind: "whoosh" }, { at: 2.4, kind: "pop" }],
  },
  {
    id: "more",
    say: { en: "Three more want to get on. No need to count the sitting ones again!", id: "Tiga teman lagi mau naik. Yang sudah duduk tidak perlu dihitung lagi!" },
    sfx: [{ at: 0.2, kind: "whoosh" }, { at: 2.6, kind: "idea" }],
  },
  { id: "board", turn: true, say: { en: "Your turn! Go on from eight: tap the friends one by one.", id: "Giliranmu! Lanjut dari delapan: sentuh temannya satu per satu." } },
  { id: "sum1", say: { en: "Eleven! Eight plus three makes eleven.", id: "Sebelas! Delapan tambah tiga jadi sebelas." }, min: 4, sfx: [{ at: 0.5, kind: "tada" }] },
  {
    id: "line",
    say: { en: "The roof lights are a number line! From eight, go three steps: nine, ten, eleven!", id: "Lampu di atap ini garis bilangan! Dari delapan, maju tiga: sembilan, sepuluh, sebelas!" },
    min: LINE_FROM + 3 * LINE_STEP + 1.2,
    words: [
      { at: 0.05, say: { en: "The roof lights are a number line!", id: "Lampu di atap ini garis bilangan!" } },
      ...[1, 2, 3].map((n, i) => ({ at: LINE_FROM + i * LINE_STEP, say: numeral(FIRST.seated + n) })),
    ],
    sfx: [{ at: 0.6, kind: "idea" }, ...[0, 1, 2].map((i) => ({ at: LINE_FROM + i * LINE_STEP, kind: "pop" as const, step: i + 8 }))],
  },
  { id: "go", say: { en: "The first bus is off to Star Park! Bye-bye!", id: "Bus pertama berangkat ke Taman Bintang! Dadah!" }, min: LEAVE + 2.6, sfx: [{ at: LEAVE, kind: "launch" }] },
  {
    id: "empty",
    say: { en: "The second bus is empty. A group of four and a group of nine are waiting.", id: "Bus kedua masih kosong. Ada rombongan empat dan rombongan sembilan." },
    min: 5,
    sfx: [{ at: 0.1, kind: "whoosh" }, { at: 1.8, kind: "pop" }, { at: 2.6, kind: "pop", step: 5 }],
  },
  {
    id: "rule",
    say: { en: "One group sits down right away. The others get on one by one, and we count them.", id: "Satu rombongan langsung duduk. Sisanya naik satu per satu, dan kita hitung." },
  },
  {
    id: "choose",
    turn: true,
    say: { en: "Which group goes first, so we have less to count?", id: "Supaya hitungnya sedikit, siapa yang naik duluan?" },
    sfx: [{ at: 0.1, kind: "pop" }],
  },
  {
    id: "same",
    say: { en: "Thirteen! From four, we count nine more. From nine, just four more!", id: "Tiga belas! Dari empat, hitung sembilan lagi. Dari sembilan, cukup empat lagi!" },
    min: 8,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.2, kind: "whoosh" }, { at: QUICK_WAY, kind: "idea" }],
  },
  { id: "late", say: { en: "Wait! Five more friends are running to us!", id: "Tunggu! Lima teman lagi berlari ke sini!" }, min: 4, sfx: [{ at: 0.3, kind: "whoosh" }] },
  {
    id: "flag",
    turn: true,
    say: { en: "Put the flag on their last seat. Go one seat forward for each friend, then press Check!", id: "Taruh bendera di kursi terakhir mereka. Maju satu kursi untuk tiap teman, lalu tekan Periksa!" },
  },
  {
    id: "check",
    say: { en: "Let's see! Fourteen, fifteen, sixteen, seventeen, eighteen!", id: "Ayo kita lihat! Empat belas, lima belas, enam belas, tujuh belas, delapan belas!" },
    min: CHECK_FROM + LATE.more * CHECK_STEP + 0.3,
    words: [
      { at: 0.05, say: { en: "Let's see!", id: "Ayo kita lihat!" } },
      ...Array.from({ length: LATE.more }, (_, i) => ({ at: CHECK_FROM + i * CHECK_STEP, say: numeral(LATE.seated + i + 1) })),
    ],
    sfx: Array.from({ length: LATE.more }, (_, i) => ({ at: CHECK_FROM + i * CHECK_STEP, kind: "pop" as const, step: i + 5 })),
  },
  { id: "sum3", say: { en: "Right at the flag! Thirteen plus five makes eighteen.", id: "Pas di bendera! Tiga belas tambah lima jadi delapan belas." }, min: 4.6, sfx: [{ at: 0.05, kind: "tada" }] },
  {
    id: "launch",
    say: { en: "Everyone is on board. Three, two, one... blast off!", id: "Semua sudah naik. Tiga, dua, satu... meluncur!" },
    min: LIFTOFF + 3.2,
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
    min: 6.6,
    sfx: [{ at: 0.3, kind: "tada" }, { at: 1.4, kind: "pop", step: 4 }, { at: 2.2, kind: "pop", step: 6 }, { at: 2.6, kind: "pop", step: 7 }, { at: 3, kind: "pop", step: 8 }, { at: 3.4, kind: "pop", step: 9 }],
  },
];

const POSES: Record<string, MikoPose> = {
  more: { right: 130, look: { x: 0.7, y: -0.8 } },
  board: { right: 80, look: { x: 1, y: 0 } },
  sum1: { left: 150, right: 150 },
  line: { right: 140, look: { x: 0.8, y: -1 } },
  go: { left: 20, right: 150, look: { x: 1, y: -1 } },
  empty: { right: 85, look: { x: 1, y: 0 } },
  rule: { left: 60, right: 100, look: { x: 0.8, y: -0.5 } },
  choose: { left: 70, right: 70, mood: "puzzled", look: { x: 1, y: 0 } },
  same: { left: 150, right: 150, look: { x: 0.8, y: -1 } },
  late: { left: 120, right: 120, mood: "wow", look: { x: 1, y: 0 } },
  flag: { right: 125, look: { x: 0.8, y: -1 } },
  check: { right: 90, look: { x: 1, y: -0.5 } },
  sum3: { left: 150, right: 150 },
  launch: { left: 40, right: 145, mood: "wow", look: { x: 1, y: -1 } },
};

const NIGHT_STOP: Palette = {
  sky: ["#0B1036", "#252A73", "#7A4FA3"], hill: "#3B3A8C", ground: ["#6D5CC6", "#3C2F8F"], crater: "#33287E", shine: "#9385E6", planet: ["#FEF08A", "#FB923C"],
};
const STAR_PARK = { x: 344, y: 50, scale: 0.72 };

/** Suit colours by group, so the parts of each sum stay visible on the seats. */
const SUITS = {
  green: ["#4ADE80", "#A3E635", "#2DD4BF"],
  pink: ["#F472B6", "#FB7185", "#E879F9"],
  blue: ["#38BDF8", "#60A5FA", "#22D3EE"],
  gold: ["#FBBF24", "#FDE047", "#FB923C"],
};
const suitOf = (suit: keyof typeof SUITS, i: number) => SUITS[suit][i % 3]!;
const GOLD = "#FBBF24";

// --- The bus. Local coordinates: (0, 0) is the road under its middle. --------
const BUS_Y = GROUND - 2;
const SEAT_GAP = 34;
const seatSpot = (n: number) => ({ x: -169 + ((n - 1) % 10) * SEAT_GAP, y: n > 10 ? -83 : -129 });
const LAMP_GAP = 17.6;
const lampX = (n: number) => -178 + n * LAMP_GAP;
const ROOF = -180;

/** Head and shoulders of a friend. Like Miko, nobody shows a face. */
function Helmet({ color, wall, i }: { color: string; wall: number; i: number }) {
  return (
    <g>
      <circle r="28" fill="#F4F7FF" />
      <path d="M-28 0 A28 28 0 0 0 28 0 C24 15 12 21 0 21 C-12 21 -24 15 -28 0 Z" fill="#DDE6F7" />
      <rect x="-21" y="-15" width="42" height="31" rx="15" fill="#111A3E" />
      <rect x="-9" y="-2" width="18" height="5" rx="2.5" fill={color} opacity={(wall + i * 1.3) % 4.1 < 0.14 ? 0.4 : 1} />
      <path d="M-16 -4 A10 8 0 0 1 -9 -10" fill="none" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="2.5" strokeLinecap="round" />
    </g>
  );
}

/** A friend standing on (0, 0), 110 tall. */
function Friend({ color, wall, i, arm }: { color: string; wall: number; i: number; arm: number }) {
  const limb = (side: -1 | 1, angle: number) => (
    <g transform={`translate(${side * 14} -47) rotate(${-side * angle})`}>
      <line x1="0" y1="0" x2="0" y2="17" stroke="#DDE6F7" strokeWidth="10" strokeLinecap="round" />
      <circle cx="0" cy="22" r="6" fill={color} />
    </g>
  );
  return (
    <g>
      <ellipse cx="0" cy="1" rx="25" ry="5" fill="#0B1026" opacity="0.35" />
      <rect x="-14" y="-22" width="12" height="20" rx="5" fill="#C3D0EA" />
      <rect x="2" y="-22" width="12" height="20" rx="5" fill="#C3D0EA" />
      <rect x="-16" y="-7" width="15" height="9" rx="4" fill={color} />
      <rect x="1" y="-7" width="15" height="9" rx="4" fill={color} />
      {limb(-1, 14)}
      <rect x="-17" y="-56" width="34" height="40" rx="13" fill="#F4F7FF" />
      <rect x="-17" y="-34" width="34" height="8" fill={color} />
      {limb(1, arm)}
      <g transform="translate(0 -81)">
        <Helmet color={color} wall={wall} i={i} />
      </g>
    </g>
  );
}

type SeatLook = { color?: string; tone?: "next" | "path" | "extra" };

function Seat({ n, look, wall }: { n: number; look: SeatLook; wall: number }) {
  const { x, y } = seatSpot(n);
  const fill = look.color ?? (look.tone === "path" ? "#FEF3C7" : look.tone === "extra" ? "#FECACA" : "#431407");
  const open = !look.color && look.tone !== "path" && look.tone !== "extra";
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-15.5" y="-21" width="31" height="42" rx="7" fill={fill} stroke={look.tone === "next" ? GOLD : "#7C2D12"} strokeWidth={look.tone === "next" ? 3.5 : 1.5} />
      {look.color ? (
        <g transform="translate(0 -7) scale(.42)">
          <Helmet color={look.color} wall={wall} i={n} />
        </g>
      ) : null}
      <text y={look.color ? 18.5 : 6.5} textAnchor="middle" fontSize={look.color ? 13.5 : 18} fontWeight="800" fill={open ? (look.tone === "next" ? GOLD : "#FED7AA") : "#1C1917"}>
        {n}
      </text>
    </g>
  );
}

/** Bus with seats 1 to 20. The lights on its roof are the same numbers in one straight line. */
function Bus({ look, lit, numbers, sign, solved, flame, wall, children }: {
  look: (n: number) => SeatLook;
  lit: number;
  /** 0 hides the numbers on the roof lights, 1 shows them. */
  numbers: number;
  sign: string;
  solved: boolean;
  flame: number;
  wall: number;
  children?: ReactNode;
}) {
  return (
    <g>
      <ellipse cx="0" cy="2" rx="186" ry="8" fill="#0B1026" opacity="0.4" />
      {flame > 0 ? (
        <g transform={`translate(-188 -46) scale(${flame * (0.85 + Math.abs(Math.sin(wall * 40)) * 0.3)} 1)`}>
          <path d="M0 -20 Q-48 -24 -96 0 Q-48 24 0 20 Z" fill="#F97316" />
          <path d="M0 -11 Q-32 -13 -62 0 Q-32 13 0 11 Z" fill="#FDE68A" />
        </g>
      ) : null}
      <rect x="-198" y="-62" width="18" height="32" rx="6" fill="#475569" />
      <path d={`M-168 ${ROOF} H150 C178 ${ROOF} 192 -150 192 -118 V-34 Q192 -16 174 -16 H-174 Q-192 -16 -192 -34 V-156 Q-192 ${ROOF} -168 ${ROOF} Z`} fill="#F97316" />
      <path d="M-192 -58 H192 V-34 Q192 -16 174 -16 H-174 Q-192 -16 -192 -34 Z" fill="#C2410C" />
      <path d="M157 -148 H163 C176 -148 184 -134 184 -114 V-76 H157 Z" fill="#BAE6FD" stroke="#7C2D12" strokeWidth="2" strokeLinejoin="round" />
      <rect x="180" y="-52" width="12" height="13" rx="4" fill="#FEF08A" />
      {Array.from({ length: SEATS }, (_, i) => (
        <Seat key={i} n={i + 1} look={look(i + 1)} wall={wall} />
      ))}

      <rect x="-186" y={ROOF + 2} width="368" height="20" rx="9" fill="#1E1B4B" />
      <rect x={lampX(0) - 1} y={ROOF + 7} width="2" height="10" fill="#A5B4FC" />
      {Array.from({ length: SEATS }, (_, i) => {
        const n = i + 1;
        const on = n <= lit;
        return (
          <g key={n} transform={`translate(${lampX(n)} ${ROOF + 12})`}>
            <circle r={numbers > 0 ? 7.8 : 5} fill={on ? GOLD : "#3F3D7A"} />
            {numbers > 0 ? (
              <text y="3.6" textAnchor="middle" fontSize="10" fontWeight="800" fill={on ? "#1C1917" : "#E0E7FF"} opacity={numbers}>
                {n}
              </text>
            ) : null}
          </g>
        );
      })}

      {[-132, 132].map((x) => (
        <g key={x} transform={`translate(${x} -17)`}>
          <circle r="18" fill="#0F172A" />
          <circle r="7.5" fill="#94A3B8" />
        </g>
      ))}
      <rect x="-74" y="-54" width="148" height="34" rx="10" fill="#0B1026" stroke={solved ? "#34D399" : "#FDBA74"} strokeWidth="2.5" />
      <text y="-28" textAnchor="middle" fontSize="25" fontWeight="800" fill={solved ? "#34D399" : GOLD}>
        {sign}
      </text>
      {children}
    </g>
  );
}

/** Steps along the roof lights. `k` from 0 to 1 draws them one after another. */
function RoofSteps({ from, to, k = 1, color }: { from: number; to: number; k?: number; color: string }) {
  const steps = to - from;
  const shown = k * steps;
  if (steps <= 0) return null;
  return (
    <g fill="none" strokeLinecap="round">
      {Array.from({ length: steps }, (_, i) => {
        const drawn = clamp01(shown - i);
        const x = lampX(from + i);
        const arc = `M${x + 1.5} ${ROOF - 3} q${LAMP_GAP / 2 - 1.5} -21 ${LAMP_GAP - 3} 0`;
        return drawn > 0 ? (
          <g key={i} opacity={drawn}>
            <path d={arc} stroke="#0B1026" strokeWidth="6" />
            <path d={arc} stroke={color} strokeWidth="3" />
          </g>
        ) : null;
      })}
      <circle cx={lampX(from)} cy={ROOF + 12} r="9.5" stroke="#FFFFFF" strokeWidth="2.5" />
      {shown >= steps ? <circle cx={lampX(to)} cy={ROOF + 12} r="9.5" stroke={color} strokeWidth="3" /> : null}
    </g>
  );
}

const BUTTON =
  "inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-1 font-extrabold leading-tight sm:px-5 disabled:cursor-default disabled:opacity-40 focus-visible:outline-3 focus-visible:outline-white";
const TONES = { plain: "bg-white/15 hover:bg-white/25", cyan: "bg-[#22D3EE] text-[#0B1026] hover:bg-[#67E8F9]", gold: "bg-[#FBBF24] text-[#111827] hover:bg-[#FCD34D]" };
type Control = { label: string; tone: keyof typeof TONES; Icon?: ComponentType<{ className?: string }>; onPress: () => void; disabled?: boolean };

/** The same actions as touching the scene, for keyboards, screen readers and small fingers. */
function BusButtons({ list }: { list: Control[] }) {
  const box = useRef<HTMLDivElement>(null);
  const press = (action: () => void) => {
    action();
    // The pressed button can be gone or disabled now. Keep keyboard focus here, on the next useful button.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) box.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    });
  };
  return (
    // Always as tall as its buttons, so the picture keeps its size between the challenges.
    <div ref={box} className={`flex min-h-15 justify-center gap-2 px-3 pb-3 sm:gap-3 ${list.length > 2 ? "short-wide:grid short-wide:grid-cols-2" : ""}`}>
      {list.map(({ label, tone, Icon, onPress, disabled }) => (
        <button key={label} type="button" className={`${BUTTON} ${TONES[tone]} flex-1 sm:flex-none short-wide:flex-1 ${list.length > 2 ? "short-wide:last:col-span-2" : ""}`} disabled={disabled} onClick={() => press(onPress)}>
          {Icon ? <Icon className="h-5 w-5 shrink-0 short-wide:hidden" aria-hidden="true" /> : null}
          {label}
        </button>
      ))}
    </div>
  );
}

type Boarded = { who: number; at: number };
type BoardState = { run?: number; aboard: Boarded[]; at: number };
type ChooseState = BoardState & { first: number | null };
type FlagState = { run?: number; seat: number; misses: number; at: number };
type Spot = { x: number; y: number; s: number };
type Guest = {
  color: string;
  spot: Spot;
  seat: number;
  /** 0 at the stop, 1 on the seat. */
  k: number;
  onPress?: () => void;
  /** Seat number above the head, as a hint. */
  tag?: number;
};

const LONG_AGO = -99;
const everyone = (count: number): Boarded[] => Array.from({ length: count }, (_, who) => ({ who, at: LONG_AGO }));

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [boardState, setBoard] = useState<BoardState>({ aboard: [], at: 0 });
  const [chooseState, setChoose] = useState<ChooseState>({ first: null, aboard: [], at: 0 });
  const [flagState, setFlag] = useState<FlagState>({ seat: LATE.seated, misses: 0, at: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const spread = X(201) - X(200);
  const size = Math.min(1.2, view.w / 400);
  const second = at("empty") >= 0;

  // --- Where friends wait ---------------------------------------------------
  /** Spreads friends over the free ground, in one row of up to five or in two rows. */
  const waitingSpot = (i: number, count: number): Spot => {
    const front = count > 5 ? 5 : count;
    const row = i < front ? 0 : 1;
    const inRow = row === 0 ? front : count - front;
    const col = row === 0 ? i : i - front;
    return { x: X(244 + (col - (inRow - 1) / 2) * 60), y: count > 5 ? 352 + row * 70 : 408, s: (count > 5 ? 0.48 : 0.62) * size };
  };
  const pads = [
    { count: GROUPS.small, suit: "blue" as const, x: X(140), cols: 2, w: 88 * size },
    { count: GROUPS.big, suit: "gold" as const, x: X(296), cols: 5, w: 186 * size },
  ];
  const padSpot = (pad: (typeof pads)[number], i: number): Spot => {
    const row = Math.floor(i / pad.cols);
    const inRow = Math.min(pad.cols, pad.count - row * pad.cols);
    return { x: pad.x + ((i % pad.cols) - (inRow - 1) / 2) * 35 * size, y: 360 + row * 58, s: 0.44 * Math.min(size, 1.06) };
  };

  // --- Challenge 1: go on from eight ------------------------------------------
  const boardDone = at("sum1") >= 0;
  let aboard = boardState.run === runs.board ? boardState.aboard : [];
  if (boardDone && aboard.length < FIRST.more) aboard = everyone(FIRST.more);
  if (at("board") < 0) aboard = [];

  // --- Challenge 2: which group first? ------------------------------------------
  const chooseDone = at("same") >= 0;
  let choice: ChooseState = chooseState.run === runs.choose && at("choose") >= 0 ? chooseState : { first: null, aboard: [], at: 0 };
  const restOf = (first: number) => LATE.seated - first;
  if (chooseDone && (choice.first === null || choice.aboard.length < restOf(choice.first))) {
    choice = { first: GROUPS.big, aboard: everyone(GROUPS.small), at: LONG_AGO };
  }

  const boardNext = (who?: number) => {
    const list = turn === "board" ? aboard : choice.aboard;
    const start = turn === "board" ? FIRST.seated : choice.first;
    if ((turn !== "board" && turn !== "choose") || start === null) return;
    // A double tap on a group must not board a friend too.
    if (turn === "choose" && who !== undefined && wall - choice.at < 0.6) return;
    const total = turn === "board" ? FIRST.more : restOf(start);
    const waiting = Array.from({ length: total }, (_, i) => i).filter((i) => !list.some((b) => b.who === i));
    const next = who ?? waiting[0];
    if (next === undefined || !waiting.includes(next)) return;
    const full = [...list, { who: next, at: wall }];
    if (turn === "board") setBoard({ run: runs.board, aboard: full, at: wall });
    else setChoose({ ...choice, aboard: full });
    sfx("pop", full.length + 3);
    speak(String(start + full.length));
    if (full.length === total) solve();
  };
  const sendFirst = (first: number) => {
    if (turn !== "choose" || choice.first === first) return;
    setChoose({ run: runs.choose, first, aboard: [], at: wall });
    const quick = first === GROUPS.big;
    sfx(quick ? "idea" : "whoosh");
    react(t(quick ? "movie.spaceBus.bigFirst" : "movie.spaceBus.smallFirst", { first, rest: restOf(first) }));
  };

  // --- Challenge 3: predict the last seat ----------------------------------------
  let flag: FlagState = flagState.run === runs.flag && at("flag") >= 0 ? flagState : { seat: LATE.seated, misses: 0, at: 0 };
  if (at("check") >= 0) flag = { ...flag, seat: LAST, misses: 0 };
  const steps = flag.seat - LATE.seated;

  const moveFlag = (to: number) => {
    const seat = Math.min(SEATS, Math.max(LATE.seated, to));
    if (turn !== "flag" || seat === flag.seat) return;
    setFlag({ ...flag, run: runs.flag, seat, at: wall });
    sfx("pop", seat - LATE.seated + 4);
    speak(String(seat));
  };
  const dragFlag = (event: PointerEvent<SVGGraphicsElement>) => {
    if (event.type === "pointermove" && event.buttons === 0) return;
    const p = localPoint(event);
    if (p) moveFlag(11 + Math.min(9, Math.max(0, Math.round((p.x - seatSpot(11).x) / SEAT_GAP))));
  };
  const checkFlag = () => {
    if (turn !== "flag") return;
    if (flag.seat === LAST) {
      solve();
      return;
    }
    sfx("oops");
    const words = { start: LATE.seated, next: LATE.seated + 1, count: steps, need: LATE.more };
    // Pressing Check without moving the flag is not an answer yet.
    if (steps === 0) {
      react(t("movie.spaceBus.notMoved", words));
      return;
    }
    const misses = flag.misses + 1;
    setFlag({ ...flag, run: runs.flag, misses, at: wall });
    if (misses >= 3) react(t("movie.spaceBus.fingers", { ...words, count: LATE.more }));
    else if (steps === LATE.more - 1) react(t("movie.spaceBus.startIsTaken", words));
    else react(t(steps < LATE.more ? "movie.spaceBus.tooFew" : "movie.spaceBus.tooFar", words));
  };

  // --- Who is where -----------------------------------------------------------------
  const sitting = (b: Boarded | undefined) => (b ? (calm ? 1 : clamp01((wall - b.at) / 0.55)) : 0);
  const runIn = (cue: string, i: number, spot: Spot): Spot => {
    const k = calm ? 1 : easeOut(since(cue, 0.3 + i * 0.14, 0.9));
    return { ...spot, x: lerp(view.x + view.w + 50, spot.x, k), y: spot.y - (k < 1 ? Math.abs(Math.sin(k * 9)) * 10 : 0) };
  };
  const guests: Guest[] = [];
  if (!second) {
    for (let i = 0; i < FIRST.seated; i++) guests.push({ color: suitOf("green", i), spot: { x: 0, y: 0, s: 0 }, seat: i + 1, k: 1 });
    if (at("more") >= 0) {
      for (let i = 0; i < FIRST.more; i++) {
        const order = aboard.findIndex((b) => b.who === i);
        guests.push({
          color: suitOf("pink", i), spot: runIn("more", i, waitingSpot(i, FIRST.more)), seat: FIRST.seated + order + 1, k: sitting(aboard[order]),
          onPress: turn === "board" && order < 0 ? () => boardNext(i) : undefined,
        });
      }
    }
  } else {
    pads.forEach((pad, p) => {
      const goesFirst = choice.first === pad.count;
      for (let i = 0; i < pad.count; i++) {
        const home = padSpot(pad, i);
        const shown = calm ? 1 : backOut(since("empty", 1.4 + p * 0.8 + i * 0.05, 0.4));
        const spot = { ...home, s: home.s * shown };
        if (choice.first === null) guests.push({ color: suitOf(pad.suit, i), spot, seat: 0, k: 0 });
        else if (goesFirst) guests.push({ color: suitOf(pad.suit, i), spot, seat: i + 1, k: sitting({ who: i, at: choice.at + i * 0.06 }) });
        else {
          const order = choice.aboard.findIndex((b) => b.who === i);
          const walk = calm ? 1 : easeInOut(clamp01((wall - choice.at) / 0.6));
          const to = waitingSpot(i, pad.count);
          guests.push({
            color: suitOf(pad.suit, i), spot: { x: lerp(home.x, to.x, walk), y: lerp(home.y, to.y, walk), s: lerp(home.s, to.s, walk) },
            seat: choice.first + order + 1, k: sitting(choice.aboard[order]),
            onPress: turn === "choose" && order < 0 ? () => boardNext(i) : undefined,
          });
        }
      }
    });
    if (at("late") >= 0) {
      for (let i = 0; i < LATE.more; i++) {
        const reached = since("check", CHECK_FROM + i * CHECK_STEP - 0.45, 0.55);
        guests.push({
          color: suitOf("pink", i), spot: runIn("late", i, waitingSpot(i, LATE.more)), seat: LATE.seated + i + 1, k: calm ? Math.floor(reached) : reached,
          tag: turn === "flag" && flag.misses > 0 && i < steps ? LATE.seated + i + 1 : undefined,
        });
      }
    }
  }
  const seated = new Map(guests.filter((g) => g.k >= 1).map((g) => [g.seat, g.color]));
  const outside = guests.filter((g) => g.k < 1);

  // --- Bus ------------------------------------------------------------------------------
  const arrive = calm ? 1 : easeOut(second ? since("empty", 0.1, 1.3) : since("hello", 0.1, 1.6));
  const gone = second ? since("launch", LIFTOFF, 2.7) : since("go", LEAVE, 2.2);
  const flying = calm ? 0 : gone ** 2;
  const bus = {
    x: lerp(200 - (1 - arrive) * (view.w / 2 + 210 * size), X(STAR_PARK.x), flying),
    y: lerp(BUS_Y, STAR_PARK.y, flying),
    s: size * lerp(1, 0.06, flying),
    tilt: calm ? 0 : -15 * Math.sin(clamp01(gone * 2.5) * (Math.PI / 2)),
  };
  const seatAt = (n: number) => ({ x: 200 + seatSpot(n).x * size, y: BUS_Y + seatSpot(n).y * size });
  const pulse = calm ? 1 : 0.55 + 0.45 * Math.sin(wall * 5);

  /** Points out seat eight, where counting goes on. */
  const lastSeat = now === "more" || (turn === "board" && aboard.length === 0) ? 1 : now === "hello" ? since("hello", 2.3, 0.4) : 0;
  const start = turn === "board" ? FIRST.seated : turn === "choose" ? choice.first : null;
  const reached = start === null ? 0 : start + (turn === "board" ? aboard : choice.aboard).length;
  const look = (n: number): SeatLook => {
    const color = seated.get(n);
    if (color) return { color };
    if (start !== null && n === reached + 1) return { tone: "next" };
    if ((turn === "flag" || now === "check") && n > LATE.seated && n <= flag.seat) return { tone: flag.misses > 0 && n > LAST ? "extra" : "path" };
    return {};
  };

  const quickWay = at("same") >= QUICK_WAY;
  const sums: Record<string, string> = {
    more: "8 + 3", board: "8 + 3 = ?", sum1: "8 + 3 = 11", line: "8 + 3 = 11", go: "8 + 3 = 11",
    choose: choice.first === null ? "4 + 9 = ?" : `${choice.first} + ${restOf(choice.first)} = ?`,
    same: quickWay ? "9 + 4 = 13" : "4 + 9 = 13", late: "13", flag: "13 + 5 = ?", check: "13 + 5 = ?",
  };
  const sign = sums[now] ?? (second ? (at("sum3") >= 0 ? "13 + 5 = 18" : "0") : String(FIRST.seated));

  // --- Camera ---------------------------------------------------------------------------
  const wide = view.w > 700;
  /** Close to the roof lights, so their numbers are easy to read. A wide screen has room for the whole bus. */
  const roofShot = (lamp: number): CameraShot => (view.w > 500 ? [Math.min(1.45, view.w / (400 * size)), 200, BUS_Y - 88 * size] : [1.7, 200 + (lampX(lamp) * size) / spread, BUS_Y - 150 * size]);
  const wholeStage: CameraShot = [1, 200, 220];
  const camera = cameraAt({ at, calm }, CUES, {
    hello: wholeStage, line: roofShot(9.5), go: wholeStage, same: roofShot(8.5), late: wholeStage,
  });
  const quake = calm ? 0 : gone > 0 && gone < 0.5 ? 3 : 0;

  const roofTop = BUS_Y + ROOF * size;
  /** Free spot for the running count: beside the bus on wide screens, above it on phones. */
  const countSpot = wide ? { x: 516, y: 150, size: 84 } : { x: 200, y: roofTop / 2 + 2, size: Math.min(52, roofTop * 0.62) };
  const jump = hop("sum1", 5) + hop("same", 4) + hop("sum3", 6);
  const lastMove = turn === "board" ? (aboard[aboard.length - 1]?.at ?? LONG_AGO) : (choice.aboard[choice.aboard.length - 1]?.at ?? choice.at);
  const firstWaiting = outside.find((g) => g.onPress);
  const running = start !== null || turn === "flag";
  const count = turn === "flag" ? flag.seat : reached;

  const boardOne: Control = { label: t("movie.spaceBus.boardOne"), tone: "cyan", Icon: UserPlus, onPress: () => boardNext() };
  const groupFirst = (count: number, tone: Control["tone"]): Control => ({ label: t("movie.spaceBus.groupFirst", { count }), tone, onPress: () => sendFirst(count) });
  let buttons: Control[] = [];
  if (turn === "board" || (turn === "choose" && choice.first === GROUPS.big)) buttons = [boardOne];
  else if (turn === "choose" && choice.first === null) buttons = [groupFirst(GROUPS.small, "cyan"), groupFirst(GROUPS.big, "gold")];
  else if (turn === "choose") {
    buttons = [{ label: t("movie.spaceBus.swap"), tone: "plain", Icon: ArrowLeftRight, onPress: () => sendFirst(GROUPS.big) }, boardOne];
  } else if (turn === "flag") {
    buttons = [
      { label: t("movie.spaceBus.back"), tone: "plain", Icon: ArrowLeft, onPress: () => moveFlag(flag.seat - 1), disabled: steps === 0 },
      { label: t("movie.spaceBus.forward"), tone: "cyan", Icon: ArrowRight, onPress: () => moveFlag(flag.seat + 1), disabled: flag.seat === SEATS },
      { label: t("movie.spaceBus.check"), tone: "gold", Icon: Check, onPress: checkFlag },
    ];
  }

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={NIGHT_STOP} X={X} quake={quake} planet={STAR_PARK}>
      <rect x={view.x - 300} y={GROUND - 16} width={view.w + 600} height="26" fill="#1E1B4B" />
      <path d={`M${view.x - 300} ${GROUND + 12} H${view.x + view.w + 300}`} stroke="#FDE68A" strokeWidth="4" strokeDasharray="22 14" />

      {bus.s > size * 0.07 && (!calm || gone < 1) ? (
        <g transform={`translate(${bus.x} ${bus.y}) rotate(${bus.tilt}) scale(${bus.s})`} opacity={calm ? 1 - gone : 1}>
          <Bus look={look} lit={seated.size} numbers={second ? 1 : clamp01(since("line", 0.5, 0.6))} sign={sign} solved={sign.includes("=") && !sign.includes("?")} flame={gone > 0 && !calm ? 1 : 0} wall={calm ? 1 : wall}>
            {lastSeat > 0 ? (
              <g transform={`translate(${seatSpot(FIRST.seated).x} ${seatSpot(FIRST.seated).y})`} opacity={lastSeat}>
                <rect x="-18" y="-24" width="36" height="48" rx="9" fill="none" stroke="#FFFFFF" strokeWidth={3 + pulse * 2} />
              </g>
            ) : null}
            {now === "line" ? <RoofSteps from={FIRST.seated} to={FIRST.seated + FIRST.more} k={clamp01((at("line") - LINE_FROM) / (3 * LINE_STEP))} color={SUITS.pink[0]!} /> : null}
            {now === "same" ? (
              quickWay
                ? <RoofSteps from={GROUPS.big} to={LATE.seated} k={since("same", QUICK_WAY, 1.2)} color={GOLD} />
                : <RoofSteps from={GROUPS.small} to={LATE.seated} k={since("same", 1.3, 2.2)} color={SUITS.blue[0]!} />
            ) : null}
            {turn === "flag" || now === "check" || now === "sum3" ? <RoofSteps from={LATE.seated} to={flag.seat} color={SUITS.pink[0]!} /> : null}
            {turn === "flag" || now === "check" || now === "sum3" ? (
              <g transform={`translate(${seatSpot(flag.seat).x} ${seatSpot(flag.seat).y}) scale(${1 + 0.12 * (1 - clamp01((wall - flag.at) / 0.3))})`}>
                <rect x="-19" y="-25" width="38" height="50" rx="9" fill={now === "sum3" ? "none" : "#FFFFFF"} stroke="#EF4444" strokeWidth="4" />
                {now === "sum3" ? null : (
                  <>
                    <path d="M-9 2 V-20" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
                    <path d="M-8 -20 L13 -13 L-8 -6 Z" fill="#EF4444" stroke="#EF4444" strokeWidth="2" strokeLinejoin="round" />
                    <text y="20" textAnchor="middle" fontSize="18" fontWeight="800" fill="#1C1917">{flag.seat}</text>
                  </>
                )}
              </g>
            ) : null}
            {turn === "flag" ? (
              <rect
                x="-192" y="-108" width="384" height="92" fill="transparent" className="cursor-pointer" data-testid="flag-seats"
                onPointerDown={dragFlag} onPointerMove={dragFlag}
              />
            ) : null}
          </Bus>
        </g>
      ) : null}
      <LiftoffSmoke e={calm ? 0 : second ? at("launch") - LIFTOFF : at("go") - LEAVE} x={200 - 150 * size} y={BUS_Y} size={1.2} />

      <g transform={`translate(${X(44) - 0.66 * X(72)} ${402 - 0.66 * (GROUND + 10)}) scale(.66)`}>
        <MikoActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={choice.first !== null && turn === "choose" ? "board" : now} X={X} jump={jump}>
          {at("more") > 2.4 && now === "more" ? <IdeaBulb e={at("more") - 2.4} wall={calm ? 0 : wall} /> : null}
        </MikoActor>
      </g>

      {/* Two groups to choose from */}
      {second && choice.first === null
        ? pads.map((pad, i) => {
            const shown = calm ? 1 : clamp01(since("empty", 1.4 + i * 0.8, 0.4));
            const ready = turn === "choose";
            return (
              <g key={pad.count} opacity={shown}>
                <rect
                  x={pad.x - pad.w / 2} y="296" width={pad.w} height="136" rx="18" fill={suitOf(pad.suit, 0)} fillOpacity={ready ? 0.16 + pulse * 0.14 : 0.16}
                  stroke={suitOf(pad.suit, 0)} strokeWidth={ready ? 4 : 2.5}
                />
              </g>
            );
          })
        : null}

      {/* Friends at the stop, and on their way to a seat */}
      {outside.map((guest, i) => {
        const bob = calm || guest.k > 0 ? 0 : Math.abs(Math.sin(wall * 3.2 + i * 1.1)) * 4;
        const seat = guest.k > 0 ? seatAt(guest.seat) : guest.spot;
        const p = guest.k > 0 ? flight(guest.k, guest.spot, { x: seat.x, y: seat.y + 14 }, 34) : guest.spot;
        const wave = calm ? 14 : guest.onPress ? 135 + Math.sin(wall * 8 + i) * 18 : 14;
        return (
          <g
            key={guest.color + i} transform={`translate(${p.x} ${p.y - bob}) scale(${lerp(guest.spot.s, 0.34 * size, guest.k)})`}
            className={guest.onPress ? "cursor-pointer" : undefined} onPointerDown={guest.onPress} aria-hidden="true" data-testid={guest.onPress ? "waiting-friend" : undefined}
          >
            {guest.onPress ? <rect x="-60" y="-128" width="120" height="146" fill="transparent" /> : null}
            <Friend color={guest.color} wall={calm ? 1 : wall} i={i} arm={wave} />
            {guest.tag ? <Tag x={0} y={-130} text={String(guest.tag)} color={GOLD} scale={1.7} /> : null}
          </g>
        );
      })}
      {turn === "choose" && choice.first === null
        ? pads.map((pad) => (
            <rect
              key={pad.count} x={pad.x - pad.w / 2} y="280" width={pad.w} height="160" fill="transparent" className="cursor-pointer" aria-hidden="true"
              onPointerDown={() => sendFirst(pad.count)}
            />
          ))
        : null}
      {second && choice.first === null
        ? pads.map((pad, i) => <Tag key={pad.count} x={pad.x} y={288} text={String(pad.count)} color={suitOf(pad.suit, 0)} scale={1.15 * backOut(since("empty", 1.4 + i * 0.8, 0.4))} />)
        : null}

      {/* Where to touch */}
      {turn === "choose" && choice.first === null && at("choose") > 2 ? (
        <HintHand x={lerp(pads[0]!.x, pads[1]!.x, calm ? 0 : easeInOut(Math.abs(((wall / 3) % 2) - 1)))} y={384} press={1} />
      ) : null}
      {firstWaiting && wall - lastMove > (lastMove === LONG_AGO ? 0 : 4) && at(now) > 1 ? <HintHand x={firstWaiting.spot.x} y={firstWaiting.spot.y - 34} press={1} /> : null}
      {turn === "flag" && steps === 0 && at("flag") > 1 ? (
        <g transform={`translate(${lerp(seatAt(LATE.seated).x, seatAt(SEATS).x, calm ? 0.5 : easeInOut(clamp01((wall % 3) / 2.2)))} ${seatAt(LAST).y + 12}) scale(.75)`}>
          <HintHand x={0} y={0} press={1} />
        </g>
      ) : null}

      {running ? (
        <g role="status">
          <BigText x={countSpot.x} y={countSpot.y} size={countSpot.size * (1 + 0.2 * (1 - clamp01((wall - (turn === "flag" ? flag.at : lastMove)) / 0.3)))} color={GOLD}>{count}</BigText>
        </g>
      ) : null}
      {now === "check" ? (
        <BigText x={countSpot.x} y={countSpot.y} size={countSpot.size} color={GOLD}>{LATE.seated + Array.from({ length: LATE.more }).filter((_, i) => at("check") >= CHECK_FROM + i * CHECK_STEP).length}</BigText>
      ) : null}
      {now === "sum1" || now === "sum3" ? (
        <BigText x={countSpot.x} y={countSpot.y} size={countSpot.size * 1.15 * backOut(since(now, 0, 0.4))} color="#34D399">{now === "sum1" ? FIRST.seated + FIRST.more : LAST}</BigText>
      ) : null}
      <Confetti e={calm ? 0 : at("sum1") - 0.4} x={200} y={130} />
      <Confetti e={calm ? 0 : at("same") - 0.05} x={200} y={130} />
      <Confetti e={calm ? 0 : at("sum3") - 0.05} x={200} y={130} />

      {now === "launch" ? <Countdown e={at("launch")} x={X(230)} y={356} /> : null}

      {now === "bye" ? (
        <g>
          {calm ? null : [0.3, 1.5, 2.7, 3.9, 5.1].map((delay, i) => (
            <g key={delay} transform={`translate(${X(STAR_PARK.x) + [0, -46, 14, -30, 0][i]!} ${STAR_PARK.y + [0, 34, 54, 6, 26][i]!}) scale(.45)`}>
              <Confetti e={at("bye") - delay} x={0} y={0} />
            </g>
          ))}
          <g transform={`translate(204 206) scale(${size})`}>
            {[9, 10, 11, 12, 13].map((n, i) => {
              const s = backOut(since("bye", i === 0 ? 1.4 : 1.8 + i * 0.4, 0.4));
              const x = i === 0 ? -132 : -98 + i * 58;
              return s > 0 ? (
                <g key={n} transform={`translate(${x} 0) scale(${s})`}>
                  <circle r={i === 0 ? 46 : 25} fill={i === 0 ? GOLD : SUITS.blue[0]} stroke="#FFFFFF" strokeWidth="4" />
                  <text y={i === 0 ? 18 : 9} textAnchor="middle" fontSize={i === 0 ? 52 : 26} fontWeight="800" fill="#0B1026">{n}</text>
                </g>
              ) : null;
            })}
          </g>
          <Tag x={204} y={206 - 76 * size} text={t("movie.spaceBus.recap")} color={GOLD} scale={1.1 * backOut(since("bye", 0.6, 0.4))} />
        </g>
      ) : null}

      {controls ? createPortal(<BusButtons list={buttons} />, controls) : null}
    </SpaceStage>
  );
}

export const SPACE_BUS_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "more", at: 3 } };
