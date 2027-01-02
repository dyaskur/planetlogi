import { useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Play, RotateCcw, RotateCw } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { Ali, type AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import { ControlTower, Plane, Runway, TownAirport } from "./airportArt";
import { ClockFace, ClockGears, ClockTower, HAND_COLORS, handTip, LooseSprings, SteamPuff } from "./clockArt";
import { handAt, nearestPlace, onDial, sectorPath, type Hand } from "./clockMath";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { word } from "./numberWords";
import { DaySky, FarTrees } from "./outdoorArt";
import { Confetti, HintHand, Tag } from "./props";
import { AliActor, cameraAt, Countdown, GROUND, localPoint, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { backOut, easeInOut, easeOut, lerp, ramp, type MovieCue } from "./timeline";

/** An o'clock or half-past time. */
type Time = { hour: number; half: boolean };
type Numbers = {
  /** The clock Ali explains. It goes from this hour to half past. */
  example: number;
  /** The plane leaves at half past this hour. */
  leaves: number;
  /** Where the loose short hand starts when the learner sets the clock. The long hand starts on 12. */
  loose: number;
  /** The clock the learner reads alone. */
  town: Time;
  /** Times to choose from. The right one has a different place each time. */
  choices: readonly Time[];
};

const time = (hour: number, half = false): Time => ({ hour, half });
/** 12 comes before 1 on a clock. */
export const nextHour = (hour: number) => (hour % 12) + 1;
export const clockText = ({ hour, half }: Time) => `${hour}:${half ? "30" : "00"}`;
const sameTime = (a: Time, b: Time) => a.hour === b.hour && a.half === b.half;
/** The number the long hand points to. */
const longPlace = ({ half }: Time) => (half ? 6 : 12);

/**
 * The first play always has the first numbers. "Watch again" goes on to the next ones. The second town shows an
 * o'clock time, so a child who watches again cannot always answer "half past".
 */
export const AIRPORT_NUMBERS: readonly Numbers[] = [
  { example: 3, leaves: 6, loose: 4, town: time(9, true), choices: [time(10, true), time(9), time(9, true), time(6)] },
  { example: 1, leaves: 8, loose: 5, town: time(4), choices: [time(4), time(12), time(4, true), time(5)] },
  { example: 10, leaves: 2, loose: 5, town: time(11, true), choices: [time(6), time(11, true), time(11), time(12, true)] },
];

/** In Indonesian, half past six is "setengah tujuh": half an hour before seven. */
const halfPast = (locale: Locale, hour: number) => (locale === "en" ? `half past ${word("en", hour)}` : `setengah ${word("id", nextHour(hour))}`);
const HalfPast = (locale: Locale, hour: number) => halfPast(locale, hour).replace(/^./, (c) => c.toUpperCase());

const SWEEP_FROM = 1.3;
const SWEEP = 3.2;
/** When the countdown starts, after Ali has run to the plane. */
const COUNT_FROM = 1.4;
const LANDED = 3;

const buildCues = ({ example, leaves, town }: Numbers, again: boolean): MovieCue[] => {
  const en = (n: number) => word("en", n);
  const id = (n: number) => word("id", n);
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! Another plane is leaving today, at a new time!", id: "Assalamualaikum, ini Ali lagi! Hari ini ada pesawat lain yang berangkat, waktunya juga baru!" }
        : { en: "Hi, it's Ali! Today I'm flying to Grandma's town!", id: "Assalamualaikum, ini Ali! Hari ini aku naik pesawat ke kota Nenek!" },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "stopped",
      say: {
        en: `My plane leaves at ${halfPast("en", leaves)}. But oh no, the airport clock is broken!`,
        id: `Pesawatku berangkat pukul ${halfPast("id", leaves)}. Tapi, aduh, jam bandaranya rusak!`,
      },
      sfx: [{ at: 2.2, kind: "oops" }],
    },
    {
      id: "short",
      say: {
        en: `The short hand shows the hour. Here it points right at ${en(example)}.`,
        id: `Jarum pendek menunjukkan jam. Di sini, ia tepat di angka ${id(example)}.`,
      },
      sfx: [{ at: 0.4, kind: "pop" }],
    },
    {
      id: "long",
      say: {
        en: `The long hand shows the minutes. When it points to twelve, we say o'clock. It's ${en(example)} o'clock!`,
        id: `Jarum panjang menunjukkan menit. Kalau ia di angka dua belas, artinya jam tepat. Ini pukul ${id(example)} tepat!`,
      },
      sfx: [{ at: 0.4, kind: "pop", step: 4 }],
    },
    {
      id: "half",
      say: {
        en: "Puff! Steam hides the short hand. Now the long hand goes halfway around, from twelve to six.",
        id: "Puf! Uap menutupi jarum pendek. Sekarang jarum panjang berputar setengah lingkaran, dari dua belas ke enam.",
      },
      min: SWEEP_FROM + SWEEP + 0.8,
      sfx: [{ at: 0.1, kind: "whoosh" }, { at: SWEEP_FROM, kind: "zip" }],
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: "Half an hour has gone by. Where is the short hand now? Make a guess!",
        id: "Setengah jam sudah berlalu. Sekarang jarum pendeknya ada di mana? Coba tebak!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "reveal",
      say: {
        en: `Yes! The short hand moved too. It is halfway from ${en(example)} to ${en(nextHour(example))}. That's ${halfPast("en", example)}!`,
        id: `Betul! Jarum pendek ikut bergerak. Ia di tengah, antara ${id(example)} dan ${id(nextHour(example))}. Ini pukul ${halfPast("id", example)}!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "write",
      say: {
        en: `${HalfPast("en", example)} means half an hour after ${en(example)}. We can write it as ${example}:30.`,
        id: `${HalfPast("id", example)} artinya setengah jam lagi pukul ${id(nextHour(example))}. Kita bisa menulisnya ${example}:30.`,
      },
      sfx: [{ at: 2.6, kind: "pop" }],
    },
    {
      id: "loose",
      say: {
        en: "Now let's fix the airport clock, so nobody is late! Pop! Both hands can move.",
        id: "Sekarang, ayo perbaiki jam bandara supaya tidak ada yang terlambat! Klik! Kedua jarumnya bisa digeser.",
      },
      sfx: [{ at: 1.2, kind: "zip" }],
    },
    {
      id: "set",
      turn: true,
      say: {
        en: `Your turn! Set both hands to ${halfPast("en", leaves)}. Then start the clock!`,
        id: `Giliranmu! Atur kedua jarum ke pukul ${halfPast("id", leaves)}. Lalu jalankan jamnya!`,
      },
    },
    {
      id: "works",
      say: {
        en: `Tick tock! Long hand on six, short hand halfway from ${en(leaves)} to ${en(nextHour(leaves))}. It's ${halfPast("en", leaves)}!`,
        id: `Tik tok! Jarum panjang di enam, jarum pendek di tengah, antara ${id(leaves)} dan ${id(nextHour(leaves))}. Ini pukul ${halfPast("id", leaves)}!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "count",
      say: { en: "Time to go! Three, two, one...", id: "Waktunya berangkat! Tiga, dua, satu..." },
      min: COUNT_FROM + 3.5,
      sfx: [0, 1, 2].map((i) => ({ at: COUNT_FROM + 0.1 + i * 1.1, kind: "pop" as const, step: i * 2 })),
    },
    {
      id: "launch",
      say: { en: "Up we go! We didn't miss it!", id: "Terbang! Kita tidak terlambat!" },
      min: 3.6,
      sfx: [{ at: 0.05, kind: "launch" }],
    },
    {
      id: "arrive",
      say: { en: "Here we are, in Grandma's town! This airport has a big clock too.", id: "Kita sampai di kota Nenek! Bandara ini juga punya jam besar." },
      min: LANDED + 2.2,
      sfx: [{ at: 0.2, kind: "whoosh" }, { at: LANDED, kind: "thud" }],
    },
    {
      id: "read",
      turn: true,
      say: { en: "This clock is all yours! What time is it here?", id: "Jam yang ini tugasmu sendiri! Pukul berapa di sini?" },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "readYes",
      say: town.half
        ? {
            en: `Yes! Long hand on six, and the short hand has just passed ${en(town.hour)}. It's ${halfPast("en", town.hour)}!`,
            id: `Betul! Jarum panjang di enam, dan jarum pendek sudah melewati ${id(town.hour)}. Pukul ${halfPast("id", town.hour)}!`,
          }
        : {
            en: `Yes! Long hand on twelve, and the short hand is right on ${en(town.hour)}. It's ${en(town.hour)} o'clock!`,
            id: `Betul! Jarum panjang di dua belas, dan jarum pendek tepat di ${id(town.hour)}. Pukul ${id(town.hour)} tepat!`,
          },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "onTwelve",
      say: {
        en: "So remember: long hand on twelve means o'clock. The short hand is right on a number.",
        id: "Jadi ingat ya: jarum panjang di dua belas artinya tepat. Jarum pendek tepat di satu angka.",
      },
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "onSix",
      say: {
        en: "Long hand on six means half past. The short hand is halfway to the next number!",
        id: "Jarum panjang di enam artinya setengah. Jarum pendek di tengah, menuju angka berikutnya!",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop", step: 5 }],
    },
    {
      id: "real",
      say: {
        en: "Inside a real clock, little wheels join the two hands. That's why they always move together!",
        id: "Di dalam jam sungguhan, ada roda kecil yang menghubungkan kedua jarum. Karena itu, keduanya selalu bergerak bersama!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "bye",
      say: {
        en: "Find a clock at home or at school, and tell someone the time. Bye!",
        id: "Cari jam di rumah atau di sekolah, lalu beri tahu seseorang pukul berapa. Dadah!",
      },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const DIAL_X = 262;
const DIAL_Y = 150;
const DIAL_R = 106;
/** How near a finger must be to the knob of a hand to take it. */
const REACH = 36;
/** The knob on a loose hand. It sits a little before the tip, so it covers no number. */
const knob = (hand: Hand, place: number) => handTip(hand, place, DIAL_R * 0.86);
const PLANE_X = 300;
const PLANE_Y = 424;
const SIGN = { x: 128, y: 334 };

const CAMERA: Record<string, CameraShot> = {
  short: [1.1, 210, 196],
  works: [1, 200, 220],
  arrive: [1, 200, 220],
  read: [1.1, 210, 196],
  readYes: [1, 200, 220],
  bye: [1, 200, 220],
};

const TO_CLOCK = { x: 1, y: -0.5 };
const POSES: Record<string, AliPose> = {
  stopped: { left: 150, right: 30, mood: "puzzled", look: TO_CLOCK },
  short: { right: 105, look: TO_CLOCK },
  long: { right: 130, look: { x: 1, y: -0.8 } },
  half: { left: 110, right: 110, mood: "wow", look: TO_CLOCK },
  guess: { left: 140, mood: "puzzled", look: TO_CLOCK },
  reveal: { left: 145, right: 145, mood: "wow", look: TO_CLOCK },
  write: { right: 70, look: { x: 1, y: 0.5 } },
  loose: { right: 120, look: TO_CLOCK },
  set: { right: 80, look: TO_CLOCK },
  works: { left: 150, right: 150, mood: "wow", look: TO_CLOCK },
  count: { left: 60, right: 60, look: { x: 1, y: 0.3 } },
  arrive: { left: 140, right: 140, mood: "wow", look: TO_CLOCK },
  read: { right: 75, look: TO_CLOCK },
  readYes: { left: 150, right: 150, mood: "wow", look: TO_CLOCK },
  onTwelve: { right: 130, look: { x: 1, y: -0.8 } },
  onSix: { right: 95, look: TO_CLOCK },
  real: { right: 110, look: TO_CLOCK },
};

/** What the learner did with the short hand, as a place from the hour before to the hour after. */
type Guess = "before" | "between" | "after";
const GUESSES: readonly Guess[] = ["before", "between", "after"];

/** Picks the hint for a clock that is not at half past `leaves` yet. Places count half hours, so 13 is halfway from 6 to 7. */
export function setHint(short: number, long: number, leaves: number) {
  const gap = (((short - leaves * 2) % 24) + 24) % 24;
  if (long === 0) return gap === 0 ? "oclock" : "longOnTwelve";
  if (long !== 6) return "longElsewhere";
  if (gap === 0) return "shortOnHour";
  if (gap === 2) return "shortOnNext";
  if (gap === 3) return "hourLate";
  return "shortElsewhere";
}

/** Picks the hint for a wrong reading of the town clock. */
export function readHint(value: Time, town: Time) {
  if (value.hour === longPlace(town) && !value.half) return "longIsMinutes";
  if (value.hour === town.hour) return town.half ? "notOclock" : "notHalf";
  return town.half ? "notThereYet" : "otherHour";
}

type Tries<T> = { run?: number; wrong: T[] };
type Dial = { run?: number; short: number; long: number; touched: boolean; shortMisses: number };

const KEY = `inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[#4F46E5] text-white hover:bg-[#6366F1] ${FOCUS}`;
const choiceLook = (off: boolean) => (off ? "border-2 border-slate-500 bg-slate-800 text-slate-300" : "bg-[#FDE68A] text-[#111827] hover:bg-white");

function GuessControls({ hour, wrong, onGuess }: { hour: number; wrong: Guess[]; onGuess: (guess: Guess) => void }) {
  const { t } = useTranslation("academy");
  const next = nextHour(hour);
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-2 px-3 pb-3 short:pb-2 short-wide:gap-1.5">
      <TapHere />
      {GUESSES.map((guess, i) => {
        const off = wrong.includes(guess);
        const tip = handTip("short", hour + i / 2, 24);
        return (
          <button
            key={guess}
            type="button"
            aria-disabled={off}
            aria-label={t(`movie.airportClock.place.${guess}`, { hour, next })}
            onClick={() => onGuess(guess)}
            className={`flex min-h-20 min-w-12 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-sm font-extrabold leading-tight ${FOCUS} ${choiceLook(off)}`}
          >
            <svg viewBox="-25 -25 50 50" className="h-11 w-11 shrink-0" aria-hidden="true">
              <circle r="23.5" fill="#FFFDF5" stroke="#B45309" strokeWidth="2.5" />
              {[hour, next].map((n) => {
                const p = onDial(n * 5, 16.5);
                return (
                  <text key={n} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize="9.5" fontWeight="800" fill="#1E293B">
                    {n}
                  </text>
                );
              })}
              <line x1="0" y1="0" x2={tip.x} y2={tip.y} stroke={HAND_COLORS.short} strokeWidth="3.5" strokeLinecap="round" />
              {off ? <path d="M-17 -17 L17 17" stroke="#475569" strokeWidth="4" strokeLinecap="round" /> : null}
            </svg>
            <span className={off ? "line-through decoration-2" : ""}>{t(`movie.airportClock.place.${guess}`, { hour, next })}</span>
          </button>
        );
      })}
    </div>
  );
}

function SetControls({ status, onTurn, onStart }: { status: string; onTurn: (hand: Hand, step: 1 | -1) => void; onStart: () => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-2 gap-x-3 gap-y-1.5 px-3 pb-3 short:pb-2 short-wide:grid-cols-1">
      <p className="sr-only" role="status">{status}</p>
      {(["short", "long"] as const).map((hand) => {
        const name = t(`movie.airportClock.${hand}`);
        return (
          <div key={hand} role="group" aria-label={name} className="grid grid-cols-[3rem_1fr_3rem] items-center gap-1">
            <button type="button" className={KEY} aria-label={t("movie.airportClock.back", { hand: name })} onClick={() => onTurn(hand, -1)}>
              <RotateCcw className="h-6 w-6" aria-hidden="true" />
            </button>
            <span className="flex flex-col items-center gap-1 text-center text-sm font-extrabold leading-tight">
              <span className={`rounded-full border-2 border-white ${hand === "short" ? "h-3 w-7" : "h-2.5 w-12 max-w-full"}`} style={{ background: HAND_COLORS[hand] }} aria-hidden="true" />
              {name}
            </span>
            <button type="button" className={KEY} aria-label={t("movie.airportClock.forward", { hand: name })} onClick={() => onTurn(hand, 1)}>
              <RotateCw className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <button type="button" onClick={onStart} className={`col-span-full inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#FBBF24] text-lg font-extrabold text-[#111827] hover:bg-[#FDE68A] ${FOCUS}`}>
        <Play className="h-5 w-5 fill-current" aria-hidden="true" />
        {t("movie.airportClock.start")}
      </button>
    </div>
  );
}

function TimeControls({ choices, wrong, onPick }: { choices: readonly Time[]; wrong: Time[]; onPick: (value: Time) => void }) {
  return (
    <div className="mx-auto grid max-w-xl grid-cols-4 gap-2 px-3 pb-3 short:pb-2 short-wide:grid-cols-2 short-wide:gap-1.5">
      <TapHere />
      {choices.map((value) => {
        const off = wrong.some((tried) => sameTime(tried, value));
        return (
          <button
            key={clockText(value)}
            type="button"
            aria-disabled={off}
            onClick={() => onPick(value)}
            className={`min-h-14 min-w-12 rounded-2xl text-xl font-extrabold short:min-h-12 ${FOCUS} ${choiceLook(off)} ${off ? "line-through decoration-4" : ""}`}
          >
            {clockText(value)}
          </button>
        );
      })}
    </div>
  );
}

/** Board that says when the plane leaves. */
function DepartureSign({ x, y, lines }: { x: number; y: number; lines: string[] }) {
  const width = Math.max(...lines.map((line) => line.length)) * 10.5 + 46;
  const height = lines.length * 24 + 14;
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M-22 ${height / 2} V${height / 2 + 20} M22 ${height / 2} V${height / 2 + 20}`} stroke="#C4B5FD" strokeWidth="5" strokeLinecap="round" />
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx="10" fill="#0B1026" stroke="#FBBF24" strokeWidth="3" />
      <path d="M0 -11 L2.5 -3 L11 3 V5 L2 3 L1.5 8 L4 10 V11 H-4 V10 L-1.5 8 L-2 3 L-11 5 V3 L-2.5 -3 Z" fill="#F97316" stroke="#F97316" strokeWidth="1.5" strokeLinejoin="round" transform={`translate(${-width / 2 + 19} 0)`} />
      {lines.map((line, i) => (
        <text key={line} x="13" y={(i - (lines.length - 1) / 2) * 24 + 1} textAnchor="middle" dominantBaseline="central" fontSize="18" fontWeight="800" fill={i === 0 ? "#FDE68A" : "#FFFFFF"}>
          {line}
        </text>
      ))}
    </g>
  );
}

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps & { version: Version }) {
  const { t, i18n } = useTranslation("academy");
  const { example, leaves, loose, town, choices } = numbers;
  const [guessed, setGuessed] = useState<Tries<Guess>>({ wrong: [] });
  const [dial, setDial] = useState<Dial>({ short: 0, long: 0, touched: false, shortMisses: 0 });
  const [dragging, setDragging] = useState<Hand | null>(null);
  const [readTries, setReadTries] = useState<Tries<Time>>({ wrong: [] });
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const camera = cameraAt({ at, calm }, cues, CAMERA);
  const after = (id: string) => at(id) >= 0;
  /** A movement that ends at once with reduced motion. */
  const glide = (id: string, from: number, length: number) => (calm ? (at(id) >= from ? 1 : 0) : easeInOut(since(id, from, length)));
  const clockX = X(DIAL_X);

  // English names the hour that has passed, Indonesian the one that comes: 6:30 is "half past 6" and "setengah 7".
  const halfText = (hour: number) => t("movie.airportClock.halfPast", { named: i18n.language?.startsWith("id") ? nextHour(hour) : hour });
  const timeText = (value: Time) => (value.half ? halfText(value.hour) : t("movie.airportClock.oclock", { hour: value.hour }));
  const equal = (value: Time) => `${timeText(value)} = ${clockText(value)}`;
  const shortText = (place: number) => {
    const hour = Math.floor(place) % 12 || 12;
    return place % 1 === 0 ? t("movie.airportClock.at.on", { hour }) : t("movie.airportClock.at.between", { hour, next: nextHour(hour) });
  };
  const handsText = (place: number, long: number) => t("movie.airportClock.hands", { short: shortText(place), long: t("movie.airportClock.at.on", { hour: long % 12 || 12 }) });

  // --- Challenge 1: where did the short hand go? -----------------------------
  const wrongGuesses = guessed.run === runs.guess ? guessed.wrong : [];
  const guess = (value: Guess) => {
    if (turn !== "guess") return;
    if (value === "between") {
      solve();
      return;
    }
    if (!wrongGuesses.includes(value)) setGuessed({ run: runs.guess, wrong: [...wrongGuesses, value] });
    sfx("oops");
    react(t(`movie.airportClock.guess.${value}`, { hour: example, next: nextHour(example) }));
  };

  // --- Challenge 2: set both hands -------------------------------------------
  const mine: Dial = dial.run === runs.set ? dial : { run: runs.set, short: (loose * 2) % 24, long: 0, touched: false, shortMisses: 0 };
  const turnHand = (hand: Hand, place: number) => {
    if (turn !== "set") return;
    const places = hand === "short" ? 24 : 12;
    const next = ((place % places) + places) % places;
    if (next === mine[hand]) return;
    setDial({ ...mine, touched: true, [hand]: next });
    sfx("pop", hand === "short" ? next / 2 : next);
  };
  const start = () => {
    if (turn !== "set") return;
    if (mine.long === 6 && mine.short === leaves * 2 + 1) {
      solve();
      return;
    }
    const hint = setHint(mine.short, mine.long, leaves);
    setDial({ ...mine, touched: true, shortMisses: mine.shortMisses + (mine.long === 6 ? 1 : 0) });
    sfx("oops");
    react(t(`movie.airportClock.set.${hint}`, { hour: leaves, next: nextHour(leaves), target: halfText(leaves), late: halfText(nextHour(leaves)), long: mine.long }));
  };
  const follow = (hand: Hand, event: PointerEvent<SVGGraphicsElement>) => {
    const p = localPoint(event);
    if (p) turnHand(hand, nearestPlace(p.x, p.y, hand === "short" ? 24 : 12));
  };

  // --- Challenge 3: read the town clock -----------------------------------
  const wrongTimes = readTries.run === runs.read ? readTries.wrong : [];
  const pick = (value: Time) => {
    if (turn !== "read") return;
    if (sameTime(value, town)) {
      solve();
      return;
    }
    if (!wrongTimes.some((tried) => sameTime(tried, value))) setReadTries({ run: runs.read, wrong: [...wrongTimes, value] });
    sfx("oops");
    react(t(`movie.airportClock.read.${readHint(value, town)}`, { value: clockText(value), hour: value.hour, long: longPlace(town) }));
  };

  // --- What the airport clock shows ---------------------------------------------
  const sweep = glide("half", SWEEP_FROM, SWEEP);
  const popped = glide("loose", 1.2, 0.8);
  let clock = { short: example + sweep / 2, long: 6 * sweep };
  if (after("loose")) clock = { short: lerp(example + 0.5, loose, popped), long: lerp(6, 12, popped) };
  if (after("set")) clock = { short: mine.short / 2, long: mine.long };
  if (after("works")) clock = { short: leaves + 0.5, long: 6 };
  const steam = after("reveal") ? 1 - glide("reveal", 0.1, 0.9) : glide("half", 0.1, 0.5);
  // The short hand goes before the steam is thick enough to hide it, so it never shines through.
  const hidden = after("half") && !after("reveal") ? steam > 0.6 : false;
  const setting = turn === "set";
  const fixed = after("works");
  const wave = calm ? 1 : Math.abs(Math.sin(wall * 4));
  const helpZone = setting && mine.shortMisses >= 2;

  // --- The plane and the trip ------------------------------------------------
  const boarding = after("count");
  /** The plane rolls a little way, then it goes up before it leaves the picture. */
  const roll = calm ? (after("launch") ? 1 : 0) : since("launch", 0.1, 2.8);
  const lift = ramp(roll, 0.15, 0.85);
  const travel = glide("arrive", 0.1, 1.8);
  const apart = view.w + 220;
  const landing = calm ? (after("arrive") ? 1 : 0) : easeOut(since("arrive", 1.4, LANDED - 1.4));
  const parkedX = X(PLANE_X);
  const plane = after("arrive")
    ? { x: parkedX - (1 - landing) * view.w, y: PLANE_Y - (1 - landing) ** 1.6 * 300, tilt: (1 - landing) * 9 }
    : { x: parkedX + roll ** 2 * view.w * 0.55, y: PLANE_Y - lift ** 1.6 * 470, tilt: -18 * ramp(lift, 0, 0.4) };
  const run = calm ? (boarding ? 1 : 0) : easeInOut(since("count", 0, 1));
  const out = calm ? landing : easeInOut(since("arrive", LANDED + 0.2, 0.9));
  const aboard = (boarding && run >= 1 && !after("arrive")) || (after("arrive") && out <= 0);
  const walk = boarding && !after("arrive") ? run : after("arrive") ? 1 - out : 0;
  const jump = hop("reveal", 3) + hop("works", 4) + hop("readYes", 4) + (walk > 0 && walk < 1 ? Math.abs(Math.sin(walk * Math.PI * 4)) * 10 : 0);

  // --- What the town clock shows ------------------------------------------
  const recap = after("onSix") ? glide("onSix", 0.2, 2.2) : 0;
  const open = after("bye") ? 1 - glide("bye", 0.1, 0.6) : glide("real", 0.2, 0.6);
  // The two hands turn together for the rest of the cue, an hour every four seconds.
  const spin = now === "real" && !calm ? Math.max(0, at("real") - 0.8) / 4 : 0;
  const board = after("onTwelve")
    ? { short: town.hour + 0.5 * recap + spin, long: 12 + 6 * recap + 12 * spin }
    : { short: town.hour + (town.half ? 0.5 : 0), long: longPlace(town) };
  const boardLabel = handsText(Math.round(board.short * 2) / 2, Math.round(board.long));

  const caption = { text: "", scale: 0 };
  if (now === "long") Object.assign(caption, { text: timeText(time(example)), scale: backOut(since("long", 5, 0.4)) });
  if (now === "reveal") Object.assign(caption, { text: halfText(example), scale: backOut(since("reveal", 5, 0.4)) });
  if (now === "write") Object.assign(caption, { text: at("write") > 2.6 ? equal(time(example, true)) : halfText(example), scale: 1 });
  if (now === "works") Object.assign(caption, { text: equal(time(leaves, true)), scale: backOut(since("works", 0.3, 0.4)) });
  if (now === "readYes") Object.assign(caption, { text: equal(town), scale: backOut(since("readYes", 0.3, 0.4)) });
  if (now === "onTwelve") Object.assign(caption, { text: equal(time(town.hour)), scale: backOut(since("onTwelve", 0.3, 0.4)) });
  if (now === "onSix") Object.assign(caption, { text: equal(time(town.hour, recap > 0.9)), scale: 1 });

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.day} X={X} sky={<DaySky view={view} wall={calm ? 0 : wall} sun={56} />}>
      <FarTrees />
      <Runway />
      {travel < 1 ? (
        <g transform={`translate(${clockX - travel * apart} 0)`}>
          <g transform={`translate(${X(8) - clockX} ${GROUND + 6})`}>
            <ControlTower />
          </g>
          <ClockTower y={DIAL_Y + 88} ground={GROUND} />
          <g transform={`translate(0 ${DIAL_Y})`}>
            <LooseSprings r={DIAL_R} k={fixed ? 0 : backOut(since("stopped", 1.8, 0.5))} wall={wall} calm={calm} />
            <ClockFace
              r={DIAL_R}
              short={hidden ? undefined : clock.short}
              long={clock.long}
              frame={fixed ? "#34D399" : "#F59E0B"}
              pulse={now === "short" || now === "long" ? { hand: now, k: wave } : undefined}
              lit={now === "short" ? [example] : now === "long" ? [12] : now === "reveal" ? [example, nextHour(example)] : now === "works" ? [leaves, nextHour(leaves)] : []}
              label={hidden ? t("movie.airportClock.hiddenHands", { long: t("movie.airportClock.at.on", { hour: Math.round(clock.long) || 12 }) }) : handsText(Math.round(clock.short * 2) / 2, Math.round(clock.long))}
              between={
                <>
                  {helpZone ? <path data-testid="help-zone" d={sectorPath((leaves % 12) * 5, (leaves % 12) * 5 + 5, DIAL_R * 0.64)} fill="#22D3EE" opacity="0.45" /> : null}
                  <SteamPuff from={example} r={DIAL_R} k={steam} wall={wall} calm={calm} />
                </>
              }
            />
            {setting ? (
              <>
                {(["short", "long"] as const).map((hand) => {
                  const tip = knob(hand, clock[hand]);
                  return <circle key={hand} cx={tip.x} cy={tip.y} r={dragging === hand ? 15 : 12 + (calm ? 0 : Math.sin(wall * 5) * 1.5)} fill={HAND_COLORS[hand]} stroke="#FFFFFF" strokeWidth="3.5" />;
                })}
                <circle
                  r={DIAL_R}
                  fill="transparent"
                  data-testid="loose-dial"
                  className="cursor-grab"
                  onPointerDown={(event) => {
                    const p = localPoint(event);
                    const hand = p && handAt(p, { short: knob("short", clock.short), long: knob("long", clock.long) }, REACH);
                    if (!hand) return;
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                    setDragging(hand);
                  }}
                  onPointerMove={(event) => {
                    if (dragging) follow(dragging, event);
                  }}
                  onPointerUp={() => setDragging(null)}
                  onPointerCancel={() => setDragging(null)}
                />
                {!mine.touched && !dragging && at("set") > 1.5 ? <HintHand {...knob("long", clock.long + (calm ? 0 : 2 * easeInOut((wall % 2.4) / 2.4)))} press={1} /> : null}
              </>
            ) : null}
          </g>
        </g>
      ) : null}

      {travel > 0 ? (
        <g transform={`translate(${clockX + (1 - travel) * apart} ${DIAL_Y})`}>
          <TownAirport ground={GROUND - DIAL_Y} r={DIAL_R} />
          <ClockFace
            r={DIAL_R}
            short={board.short}
            long={board.long}
            frame="#818CF8"
            face={1 - open}
            lit={now === "onTwelve" ? [12] : now === "onSix" && recap > 0.9 ? [6] : []}
            label={boardLabel}
            behind={open > 0 ? <ClockGears r={DIAL_R * 0.9} turn={spin * 180} /> : null}
          />
        </g>
      ) : null}

      {after("stopped") && !boarding ? (
        <g opacity={calm ? 1 : since("stopped", 0.2, 0.4)}>
          {caption.scale > 0.01 ? null : <DepartureSign x={X(SIGN.x)} y={SIGN.y} lines={after("loose") ? [halfText(leaves), `${leaves}:30`] : [halfText(leaves)]} />}
        </g>
      ) : null}
      {caption.scale > 0.01 ? <Tag x={X(SIGN.x)} y={SIGN.y} text={caption.text} color="#FDE047" scale={1.15 * (calm ? 1 : caption.scale)} /> : null}

      {/* Plane in front of the clock. Ali looks out of its big window. */}
      {after("arrive") || roll < 1 ? (
        <g transform={`translate(${plane.x} ${plane.y}) rotate(${plane.tilt}) scale(.85)`}>
          <Plane>
            {aboard ? (
              <g transform="translate(43 -5) scale(.27)">
                <Ali pose={{ mood: "wow" }} wall={wall} talking={talking} calm={calm} outdoor />
              </g>
            ) : null}
          </Plane>
        </g>
      ) : null}

      {aboard ? null : (
        <g transform={`translate(${walk * (parkedX - X(72))} ${walk * (PLANE_Y - GROUND - 10)})`}>
          <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump} outdoor>
            {now === "stopped" && at("stopped") > 2.2 ? <PuzzledMarks e={at("stopped") - 2.2} wall={calm ? 0 : wall} /> : null}
          </AliActor>
        </g>
      )}
      {now === "count" ? <Countdown e={at("count") - COUNT_FROM} x={X(150)} y={340} calm={calm} /> : null}

      <Confetti e={calm ? 0 : at("reveal") - 0.05} x={clockX} y={DIAL_Y} />
      <Confetti e={calm ? 0 : at("works") - 0.05} x={clockX} y={DIAL_Y} />
      <Confetti e={calm ? 0 : at("readYes") - 0.05} x={clockX} y={DIAL_Y} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <GuessControls hour={example} wrong={wrongGuesses} onGuess={guess} />
            ) : turn === "set" ? (
              <SetControls status={handsText(mine.short / 2, mine.long)} onTurn={(hand, step) => turnHand(hand, mine[hand] + step)} onStart={start} />
            ) : (
              <TimeControls choices={choices} wrong={wrongTimes} onPick={pick} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = AIRPORT_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows the broken clock at the example hour. No challenge asks for that time.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "stopped", at: 3.4 }, ambience: "airport" };
});

export const AIRPORT_CLOCK_MOVIE: LessonMovie = { ...firstPlay!, replays };
