import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Delete, DoorOpen } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, TAP_SLOP } from "./props";
import { AliActor, cameraAt, GROUND, localPoint, PALETTES, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import { backOut, clamp01, easeInOut, lerp, ramp, type MovieCue } from "./timeline";
import { Budi, Cable, Cave, CaveDoor, GEMS, GOLD, INK, LANE_Y, LedCircuit, Stone, Tracks, trackX, WallCrystal, type BudiPose, type Gem } from "./twinCrystalsArt";

/** Two crystals, slowest last, and the first time after zero when they flash together. */
type Pair = { a: number; b: number; match: number };
type Numbers = {
  /**
   * The door Ali and Budi open with the learner. `b` is less than twice `a`, so each crystal flashes alone once.
   * No multiple of `a` is `b`, and `a * b` is not the answer, so multiplying never works.
   */
  first: Pair;
  /** The door the learner opens alone. All its flashes are at least 2 seconds apart. */
  second: Pair;
  /** The answer, `a + b` and `a * b` of the first door. The answer has a different place each time. */
  choices: readonly [number, number, number];
};

/** The first play always has the first numbers. "Watch again" goes on to the next ones. */
export const TWIN_NUMBERS: readonly Numbers[] = [
  { first: { a: 6, b: 9, match: 18 }, second: { a: 4, b: 10, match: 20 }, choices: [15, 18, 54] },
  { first: { a: 4, b: 6, match: 12 }, second: { a: 6, b: 8, match: 24 }, choices: [12, 24, 10] },
  { first: { a: 8, b: 12, match: 24 }, second: { a: 6, b: 10, match: 30 }, choices: [96, 20, 24] },
];

/** The numbers Ali says as words. */
const WORDS: Record<Locale, Record<number, string>> = {
  en: { 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine", 10: "ten", 11: "eleven", 12: "twelve", 18: "eighteen", 24: "twenty-four" },
  id: { 4: "empat", 5: "lima", 6: "enam", 7: "tujuh", 8: "delapan", 9: "sembilan", 10: "sepuluh", 11: "sebelas", 12: "dua belas", 18: "delapan belas", 24: "dua puluh empat" },
};
const word = (locale: Locale, n: number) => WORDS[locale][n]!;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** When the last cues let the crystals flash together. */
const OPEN_FLASH = 0.7;
const RUN_FROM = 1;
/** How many seconds of the lock go by in one second while the second door is tested. */
const RUN_SPEED = 4;
/** Flashes in that test can be half a second apart, so each one must end before the next one starts. */
const SHORT_FLASH = 0.2;
/** When the electricity reaches the LED. */
const LED_ON = 4;

const multiples = (step: number, upTo: number) => Array.from({ length: Math.floor(upTo / step) }, (_, i) => (i + 1) * step);
/** One jump of the faster crystal past the answer, so the end of a track gives nothing away. The slower one cannot pass it. */
const trackEnd = ({ a, match }: Pair) => match + a;
/** Animation times that depend on the numbers. */
const timing = ({ first, second }: Numbers) => {
  const toA = Math.max(2, first.a / 3);
  const toB = (first.b - first.a) * 0.6;
  return { toA, toB, blueAlone: 0.3 + toB, secondFlash: RUN_FROM + second.match / RUN_SPEED };
};

const buildCues = (numbers: Numbers, again: boolean): MovieCue[] => {
  const { first, second } = numbers;
  const { toA, blueAlone, secondFlash } = timing(numbers);
  const list = (step: number, upTo: number) => multiples(step, upTo).join(", ");
  const between = (locale: Locale) => capital(Array.from({ length: first.b - first.a }, (_, i) => word(locale, first.a + i + 1)).join(", "));
  const answer = { en: word("en", first.match), id: word("id", first.match) };
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Budi and I found another cave. Its crystals flash at different times!",
            id: "Halo lagi, ini Ali! Aku dan Budi menemukan gua lain. Waktu menyala kristalnya berbeda!",
          }
        : {
            en: "Hi, it's Ali! Budi and I are exploring a crystal cave on Planet Crystalia.",
            id: "Halo, ini Ali! Aku dan Budi menjelajahi gua kristal di Planet Kristalia.",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "shut",
      say: {
        en: "Uh-oh! The stone door just rolled shut. It's so dark in here!",
        id: "Aduh! Pintu batunya menutup sendiri. Di sini gelap sekali!",
      },
      sfx: [{ at: 0.3, kind: "whoosh" }, { at: 1.4, kind: "thud" }],
    },
    {
      id: "rule",
      say: {
        en: "Look, an old explorers' lock! When a crystal flashes, its shape on the door lights up.",
        id: "Lihat, kunci penjelajah kuno! Saat kristal menyala, bentuknya di pintu ikut menyala.",
      },
      sfx: [{ at: 0.4, kind: "idea" }],
    },
    {
      id: "lock",
      say: {
        en: "The door opens only when both shapes light up together.",
        id: "Pintu terbuka hanya saat kedua bentuk menyala bersama.",
      },
    },
    {
      id: "zero",
      say: {
        en: "Flash! Both together! The door opened for just a blink, and we missed it.",
        id: "Cling! Keduanya menyala bersama! Pintu terbuka sekejap saja, dan kita terlambat.",
      },
      sfx: [{ at: 0.4, kind: "tada" }, { at: 2.1, kind: "thud" }],
    },
    {
      id: "speeds",
      say: {
        en: `We must be ready next time! Red flashes every ${first.a} seconds, and blue flashes every ${first.b}.`,
        id: `Kita harus siap saat berikutnya! Merah menyala tiap ${first.a} detik, dan biru tiap ${first.b} detik.`,
      },
      sfx: [{ at: 2.6, kind: "pop" }, { at: 4.6, kind: "pop", step: 5 }],
    },
    {
      id: "count",
      say: { en: "Let's count from zero.", id: "Ayo hitung dari nol." },
      min: 0.8 + toA,
    },
    {
      id: "six",
      say: {
        en: `${capital(word("en", first.a))}! Only red flashes, so the door stays shut.`,
        id: `${capital(word("id", first.a))}! Hanya merah yang menyala. Pintu tetap tertutup.`,
      },
      sfx: [{ at: 0.05, kind: "pop" }],
    },
    {
      id: "nine",
      say: {
        en: `${between("en")}! Now only blue flashes. Still shut!`,
        id: `${between("id")}! Sekarang hanya biru yang menyala. Masih tertutup!`,
      },
      min: blueAlone + 3.5,
      sfx: [{ at: blueAlone, kind: "pop", step: 5 }],
    },
    {
      id: "predict",
      turn: true,
      say: {
        en: "When will they flash together next? Make your best guess!",
        id: "Kapan keduanya akan menyala bersama lagi? Coba tebak!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "predicted",
      say: {
        en: `${capital(answer.en)} seconds? Good thinking! Let's follow the tracks and make sure.`,
        id: `${capital(answer.id)} detik? Pemikiran bagus! Ayo ikuti jalurnya untuk memastikan.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "jumps",
      say: {
        en: `On the red track, every jump is ${first.a} seconds. On the blue track, every jump is ${first.b}.`,
        id: `Di jalur merah, sekali lompat ${first.a} detik. Di jalur biru, sekali lompat ${first.b} detik.`,
      },
    },
    {
      id: "tracks",
      turn: true,
      say: {
        en: "Make the lights jump until both show the same number. If one is behind, help it catch up!",
        id: "Lompatkan cahayanya sampai angkanya sama. Bantu yang tertinggal menyusul!",
      },
    },
    {
      id: "open",
      say: {
        en: `${capital(answer.en)} and ${answer.en}! They flash together, and the door rolls open!`,
        id: `${capital(answer.id)} dan ${answer.id}! Keduanya menyala bersama, dan pintunya terbuka!`,
      },
      min: 5.4,
      sfx: [{ at: OPEN_FLASH, kind: "tada" }, { at: 1.5, kind: "whoosh" }],
    },
    {
      id: "why",
      say: {
        en: `Red landed on ${list(first.a, first.match)}. Blue landed on ${list(first.b, first.match)}. After zero, ${first.match} is the first number they share!`,
        id: `Merah singgah di ${list(first.a, first.match)}. Biru singgah di ${list(first.b, first.match)}. Setelah nol, ${first.match} adalah angka pertama yang sama!`,
      },
      sfx: [{ at: 4.6, kind: "idea" }],
    },
    {
      id: "second",
      say: {
        en: `Oh, there's one more door! Here green flashes every ${second.a} seconds, and purple every ${second.b}.`,
        id: `Wah, masih ada satu pintu lagi! Di sini hijau menyala tiap ${second.a} detik, dan ungu tiap ${second.b} detik.`,
      },
      min: 6.8,
      sfx: [{ at: 0.2, kind: "whoosh" }, { at: 3, kind: "pop" }, { at: 4.8, kind: "pop", step: 5 }],
    },
    {
      id: "door2",
      turn: true,
      say: {
        en: "This door is all yours! They flashed at zero. When do they next flash together?",
        id: "Pintu ini tugasmu! Keduanya menyala di detik nol. Kapan keduanya menyala bersama lagi?",
      },
    },
    {
      id: "solved",
      say: {
        en: `Let's test ${second.match}! Green: ${list(second.a, second.match)}. Purple: ${list(second.b, second.match)}. Flash! You opened it!`,
        id: `Ayo uji ${second.match}! Hijau: ${list(second.a, second.match)}. Ungu: ${list(second.b, second.match)}. Cling! Kamu berhasil membukanya!`,
      },
      min: secondFlash + 3.2,
      sfx: [
        ...multiples(second.a, second.match - 1).map((n, i) => ({ at: RUN_FROM + n / RUN_SPEED, kind: "pop" as const, step: i * 2 })),
        { at: secondFlash, kind: "tada" },
        { at: secondFlash + 0.8, kind: "whoosh" },
      ],
    },
    {
      id: "light",
      say: {
        en: "Wow! Light fills the whole cave. Every crystal is sparkling!",
        id: "Wah! Cahaya memenuhi seluruh gua. Semua kristal berkilauan!",
      },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "name",
      say: {
        en: "The first number they share after zero is called the lowest common multiple, or LCM.",
        id: "Angka pertama yang sama setelah nol disebut kelipatan persekutuan terkecil, atau KPK.",
      },
      sfx: [{ at: 2.4, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: `The LCM of ${first.a} and ${first.b} is ${first.match}. The LCM of ${second.a} and ${second.b} is ${second.match}.`,
        id: `KPK dari ${first.a} dan ${first.b} adalah ${first.match}. KPK dari ${second.a} dan ${second.b} adalah ${second.match}.`,
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.7, kind: "pop", step: 4 }],
    },
    {
      id: "real",
      say: {
        en: "Real crystals don't blink by themselves. But in an LED light, electricity makes a tiny crystal glow!",
        id: "Kristal asli tidak berkedip sendiri. Tapi di lampu LED, listrik membuat kristal kecil menyala!",
      },
      sfx: [{ at: 0.2, kind: "idea" }, { at: LED_ON, kind: "pop" }],
    },
    {
      id: "blink",
      say: {
        en: "Add a timer, and it can blink, just like a bike light!",
        id: "Dengan pengatur waktu, lampunya berkedip, seperti lampu sepeda!",
      },
      sfx: [{ at: 0.3, kind: "pop", step: 5 }],
    },
    {
      id: "bye",
      say: {
        en: "So follow both tracks and find the first match after zero. Thanks for getting us out! Bye!",
        id: "Jadi, ikuti kedua jalur dan cari angka pertama yang sama setelah nol. Terima kasih! Dadah!",
      },
      sfx: [{ at: 0.4, kind: "tada" }],
    },
  ];
};

const POSES: Record<string, AliPose> = {
  shut: { left: 70, right: 70, mood: "wow", look: { x: 1, y: 0 } },
  rule: { right: 140, look: { x: 0.8, y: -1 } },
  lock: { right: 95, look: { x: 1, y: 0.2 } },
  zero: { left: 120, right: 120, mood: "wow", look: { x: 1, y: -0.4 } },
  speeds: { right: 130, look: { x: 0.8, y: -1 } },
  count: { right: 60, look: { x: 1, y: 0.8 } },
  six: { right: 60, look: { x: 1, y: 0.8 } },
  nine: { right: 60, look: { x: 1, y: 0.8 } },
  predict: { left: 135, mood: "puzzled", look: { x: 1, y: -0.3 } },
  predicted: { right: 130, look: { x: 1, y: 0.4 } },
  jumps: { right: 40, look: { x: 0.8, y: 1 } },
  tracks: { right: 40, look: { x: 0.8, y: 1 } },
  open: { left: 150, right: 150, mood: "wow", look: { x: 1, y: 0 } },
  why: { right: 40, look: { x: 0.8, y: 1 } },
  second: { right: 125, look: { x: 1, y: -0.6 } },
  door2: { right: 75, look: { x: 1, y: 0 } },
  solved: { left: 60, right: 60, look: { x: 1, y: 0.3 } },
  light: { left: 150, right: 150, mood: "wow", look: { x: 0.6, y: -0.8 } },
  name: { right: 140, look: { x: 0.8, y: -1 } },
  recap: { right: 140, look: { x: 0.8, y: -1 } },
  real: { right: 140, look: { x: 0.8, y: -1 } },
  blink: { right: 140, look: { x: 0.8, y: -1 } },
};

const BUDI: Record<string, BudiPose> = {
  hello: { left: 130 },
  shut: { left: 80, right: 80, mood: "wow" },
  rule: { left: 130 },
  zero: { left: 120, right: 120, mood: "wow" },
  predict: { right: 135, mood: "puzzled" },
  open: { left: 150, right: 150, mood: "wow" },
  light: { left: 150, right: 150, mood: "wow" },
  name: { left: 130 },
  recap: { left: 130 },
  real: { left: 130 },
  blink: { left: 130, mood: "wow" },
  bye: { right: 150, mood: "wow" },
};

/** Lights up fast and fades slowly, `e` seconds after a flash starts. */
const glow = (e: number, length = 1.3) => (e < 0 ? 0 : Math.min(ramp(e, 0, 0.12), 1 - ramp(e, 0.25, length)));

/** Picks the hint that fits what the learner probably did at the second door. */
function doorHint({ a: green, b: purple, match }: Pair, value: number, misses: number): string {
  if (value === 0) return "zero";
  if (value % match === 0) return "earlier";
  if (misses % 3 === 0) return "search";
  if (value === green + purple) return "added";
  if (value < purple) return "tooSoon";
  if (value % green === 0) return "notPurple";
  if (value % purple === 0) return "notGreen";
  return "neither";
}

const FOCUS = "cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24]";
const KEY = `inline-flex min-h-12 min-w-11 items-center justify-center rounded-xl bg-[#4F46E5] text-xl font-extrabold text-white hover:bg-[#6366F1] ${FOCUS}`;

function GemIcon({ gem }: { gem: Gem }) {
  return (
    <svg viewBox="-24 -26 48 48" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path d={gem.outline} fill={gem.fill} stroke="#FFFFFF" strokeWidth="3" />
    </svg>
  );
}

function GuessControls({ choices, wrong, onAnswer }: { choices: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto flex max-w-xl justify-center gap-2 px-3 pb-3 short:pb-2 short-wide:flex-col">
      {choices.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            aria-label={t("movie.twins.seconds", { value })}
            onClick={() => onAnswer(value)}
            className={`inline-flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-2xl px-2 text-2xl font-extrabold short:min-h-12 ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300" : "bg-[#FDE68A] text-[#111827] hover:bg-white"}`}
          >
            <span className={off ? "line-through decoration-4" : ""}>{value}</span>
            <span className="text-sm">{t("movie.twins.unit")}</span>
          </button>
        );
      })}
    </div>
  );
}

function JumpControls({ end, lanes }: { end: number; lanes: { gem: Gem; name: string; at: number; move: (direction: 1 | -1) => void }[] }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-2 gap-3 px-3 pb-3 short:pb-2">
      {lanes.map(({ gem, name, at, move }) => (
        <div key={gem.name} role="group" aria-label={name} className="grid grid-cols-[auto_1fr] gap-1.5">
          <span className="col-span-2 flex items-center justify-center gap-1.5 text-sm font-extrabold">
            <GemIcon gem={gem} />
            {name}: {at}
          </span>
          <button type="button" className={`${KEY} px-2.5 disabled:cursor-not-allowed disabled:opacity-40`} disabled={at === 0} aria-label={t("movie.twins.back", { name, step: gem.step })} onClick={() => move(-1)}>
            <ArrowLeft className="h-6 w-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${KEY} gap-1 px-2 disabled:cursor-not-allowed disabled:opacity-40`}
            disabled={at + gem.step > end}
            aria-label={t("movie.twins.forward", { name, step: gem.step })}
            onClick={() => move(1)}
          >
            +{gem.step}
            <ArrowRight className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Ignores an Enter key that is still held down, until it is pressed again. The right answer takes the number keys away,
 * and without this the held key would go on to press the button that has the focus, such as pause.
 */
function ignoreHeldEnter() {
  const stop = () => {
    document.removeEventListener("keydown", onDown, true);
    document.removeEventListener("keyup", onUp, true);
  };
  const onDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    if (event.repeat) event.preventDefault();
    else stop();
  };
  const onUp = (event: KeyboardEvent) => {
    if (event.key === "Enter") stop();
  };
  document.addEventListener("keydown", onDown, true);
  document.addEventListener("keyup", onUp, true);
}

function KeypadControls({ typed, onType, onOpen }: { typed: string; onType: (next: string) => void; onOpen: () => void }) {
  const { t } = useTranslation("academy");
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ typed, onType, onOpen });
  useEffect(() => {
    latest.current = { typed, onType, onOpen };
  });
  /** Where the focus was when the learner last typed with the number keys or a tap. Empty once the focus moves. */
  const typedAt = useRef<Element | null>(null);
  const tap = (event: MouseEvent, next: string) => {
    // A click made with the keyboard has no detail. Enter must keep pressing that button.
    typedAt.current = event.detail > 0 ? document.activeElement : null;
    onType(next);
  };
  // The number keys, Backspace and Enter of a real keyboard work too, wherever the focus is inside the open movie.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // The player keeps these buttons mounted but hidden while the learner is back on the lesson page.
      if (!box.current || box.current.closest(".hidden")) return;
      if (event.target instanceof Element && event.target.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
      const now = latest.current;
      if (event.key === "Enter") {
        // After typing, Enter opens the door, even when the focus is still on the play button or on a tapped number.
        // Once the learner moves to another button, Enter presses that button as usual.
        const focus = document.activeElement;
        if (focus !== typedAt.current && focus?.closest("button, a, [role=button], [role=slider]")) return;
        event.preventDefault();
        if (event.repeat) return;
        ignoreHeldEnter();
        now.onOpen();
        return;
      }
      if (/^\d$/.test(event.key)) now.onType(now.typed + event.key);
      else if (event.key === "Backspace") now.onType(now.typed.slice(0, -1));
      else return;
      typedAt.current = document.activeElement;
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target !== typedAt.current) typedAt.current = null;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  return (
    <div ref={box} className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
      <div className="grid grid-cols-6 gap-1.5 short-wide:gap-1">
        {["1", "2", "3", "4", "5", "delete", "6", "7", "8", "9", "0", "open"].map((key) =>
          key === "delete" ? (
            <button key={key} type="button" className={KEY} aria-label={t("movie.twins.delete")} onClick={(event) => tap(event, typed.slice(0, -1))}>
              <Delete className="h-6 w-6" aria-hidden="true" />
            </button>
          ) : key === "open" ? (
            <button key={key} type="button" className={`inline-flex min-h-12 min-w-11 items-center justify-center rounded-xl bg-[#FBBF24] text-[#111827] hover:bg-[#FDE68A] ${FOCUS}`} aria-label={t("movie.twins.open")} onClick={onOpen}>
              <DoorOpen className="h-7 w-7" aria-hidden="true" />
            </button>
          ) : (
            <button key={key} type="button" className={KEY} onClick={(event) => tap(event, typed + key)}>
              {key}
            </button>
          )
        )}
      </div>
    </div>
  );
}

/** A whole track that listens to taps, drags and arrow keys. It only ever moves one jump at a time. */
function LaneSlider({ gem, end, y, at, label, valueText, X, onMove, children }: {
  gem: Gem;
  end: number;
  y: number;
  at: number;
  label: string;
  valueText: string;
  X: (x: number) => number;
  onMove: (direction: 1 | -1) => void;
  children: ReactNode;
}) {
  const down = useRef<{ x: number; dragging: boolean } | null>(null);
  const px = (seconds: number) => X(trackX(seconds, end));
  const towards = (event: PointerEvent<SVGGElement>) => {
    const point = localPoint(event);
    if (!point) return;
    const gap = ((point.x - px(at)) / (px(end) - px(0))) * end;
    if (Math.abs(gap) > gem.step / 2) onMove(gap > 0 ? 1 : -1);
  };
  return (
    <g
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={end - (end % gem.step)}
      aria-valuenow={at}
      aria-valuetext={valueText}
      className="cursor-pointer [outline:none] focus-visible:[outline:3px_solid_#FBBF24]"
      onPointerDown={(event) => {
        down.current = { x: event.clientX, dragging: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!down.current) return;
        if (Math.abs(event.clientX - down.current.x) > TAP_SLOP) down.current.dragging = true;
        if (down.current.dragging) towards(event);
      }}
      onPointerUp={(event) => {
        if (down.current && !down.current.dragging) towards(event);
        down.current = null;
      }}
      onPointerCancel={() => {
        down.current = null;
      }}
      onKeyDown={(event) => {
        const direction = ["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowDown"].includes(event.key) ? -1 : 0;
        if (direction === 0) return;
        event.preventDefault();
        onMove(direction);
      }}
    >
      <rect x={px(0) - 18} y={y - 28.5} width={px(end) - px(0) + 38} height="57" rx="12" fill="transparent" />
      {children}
    </g>
  );
}

type Jump = { at: number; from: number; when: number };
type JumpState = { run?: number; red: Jump; blue: Jump; touched: boolean; hinted?: boolean };
type DoorState = { run?: number; typed: string; tried?: number; misses: number };
const START: Jump = { at: 0, from: 0, when: -9 };

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [guess, setGuess] = useState<QuizState>({ wrong: [], at: -9 });
  const [jumps, setJumps] = useState<JumpState>({ red: START, blue: START, touched: false });
  const [door, setDoor] = useState<DoorState>({ typed: "", misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { first, second } = numbers;
  const { toA, toB, blueAlone, secondFlash } = timing(numbers);
  const gems = {
    red: { ...GEMS.red, step: first.a },
    blue: { ...GEMS.blue, step: first.b },
    green: { ...GEMS.green, step: second.a },
    purple: { ...GEMS.purple, step: second.b },
  };
  const end = trackEnd(first);
  const after = (id: string) => at(id) >= 0;

  // Phones held upright have spare room above the cave door, so the scene sits a little higher there.
  const lift = Math.min(84, Math.max(0, -view.y - 30) * 0.45);
  const rest: CameraShot = [1, 200, 220 + lift];
  const near = view.w > 500 ? 1.2 : 1.06;
  const camera = cameraAt({ at, calm }, cues, {
    hello: [near, 200, 206 + lift],
    shut: rest,
    rule: [near, 200, 170 + lift],
    lock: [near, 200, 190 + lift],
    speeds: rest,
  });

  // --- Challenge 1: guess the next flash together ---------------------------
  const wrong = guess.run === runs.predict ? guess.wrong : [];
  const lastWrong = wrong[wrong.length - 1];
  const answer = (value: number) => {
    if (turn !== "predict" || wrong.includes(value)) return;
    if (value === first.match) {
      solve();
      return;
    }
    setGuess({ run: runs.predict, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(value === first.a + first.b ? t("movie.twins.notSum", { value, one: first.a, two: 2 * first.a }) : t("movie.twins.notProduct"));
  };

  // --- Challenge 2: jump along both tracks ----------------------------------
  const fresh = jumps.run === runs.tracks;
  const red = fresh ? jumps.red : START;
  const blue = fresh ? jumps.blue : START;
  const move = (which: "red" | "blue", direction: 1 | -1) => {
    if (turn !== "tracks") return;
    const mine = which === "red" ? red : blue;
    const other = which === "red" ? blue : red;
    const next = mine.at + direction * gems[which].step;
    if (next < 0 || next > end) return;
    const [redAt, blueAt] = which === "red" ? [next, other.at] : [other.at, next];
    const stepBack = redAt > first.match && blueAt === first.match;
    const tooFar = redAt > first.match && which === "red";
    setJumps({ red, blue, run: runs.tracks, touched: true, hinted: stepBack || tooFar || (fresh && jumps.hinted), [which]: { at: next, from: mine.at, when: wall } });
    sfx("zip", next);
    if (next > 0 && next === other.at) {
      solve();
      return;
    }
    if (stepBack) react(t("movie.twins.stepBack"));
    else if (tooFar) react(t("movie.twins.tooFar", { red: redAt, blue: blueAt }));
    // After a hint, every jump updates the subtitle, so it never shows an old position.
    else if (fresh && jumps.hinted) react(t("movie.twins.nowAt", { name: t(`movie.twins.${which}`), value: next }));
    else speak(String(next));
  };

  // --- Challenge 3: the second door -----------------------------------------
  const mine: DoorState = door.run === runs.door2 ? door : { typed: "", misses: 0 };
  const type = (next: string) => {
    if (turn !== "door2") return;
    const typed = next.replace(/^0+(?=\d)/, "");
    if (typed.length > 2) return;
    setDoor({ ...mine, run: runs.door2, typed });
    sfx("pop", typed.length * 3);
  };
  /** Green's first flash after purple's: far enough to see that they miss each other there. */
  const searched = Math.ceil(second.b / second.a) * second.a;
  const tryDoor = () => {
    if (turn !== "door2") return;
    if (mine.typed === "") {
      react(t("movie.twins.empty"));
      return;
    }
    const value = Number(mine.typed);
    if (value === second.match) {
      solve();
      return;
    }
    const misses = mine.misses + 1;
    setDoor({ run: runs.door2, typed: "", tried: value, misses });
    sfx("oops");
    const steps = (step: number) => t(`movie.twins.steps.${step}`);
    react(
      t(`movie.twins.door.${doorHint(second, value, misses)}`, {
        value,
        a: second.a,
        b: second.b,
        inA: steps(second.a),
        inB: steps(second.b),
        greens: multiples(second.a, searched).join(", "),
      })
    );
  };

  // --- What the world looks like right now ----------------------------------
  const room = calm ? (since("second", 0.2, 0.01) >= 1 ? 1 : 0) : easeInOut(since("second", 0.1, 1.9));
  const walking = room > 0 && room < 1;
  const apart = view.w + 180;
  const roll = (id: string, from: number, length: number) => easeInOut(since(id, from, length));
  const blink = 0.5 * (roll("zero", 0.55, 0.4) - roll("zero", 1.7, 0.4));
  const open1 = after("open") ? roll("open", 1.4, 1.5) : after("shut") ? 1 - roll("shut", 0.3, 1.1) + blink : 1;
  const open2 = roll("solved", secondFlash + 0.6, 1.5);
  const light = after("solved") ? lerp(0.4 * open2, 1, since("light", 0.1, 1.8)) : room > 0 ? 0.45 * (1 - room) : 0.45 * open1;
  const quake = !calm && ((at("shut") > 0.4 && at("shut") < 1.5) || (at("open") > 1.4 && at("open") < 2.6)) ? 2.5 : 0;

  const clock1 = after("open") ? first.match : lerp(first.a * since("count", 0.8, toA), first.b, since("nine", 0.3, toB));
  const clock2 = second.match * since("solved", RUN_FROM, second.match / RUN_SPEED);
  const flashes = (gem: Gem) =>
    Math.max(...multiples(gem.step, second.match).map((n) => glow(at("solved") - RUN_FROM - n / RUN_SPEED, n === second.match ? 2.6 : SHORT_FLASH)));
  const both = Math.max(glow(at("zero") - 0.4, 2), glow(at("open") - OPEN_FLASH, 3));
  const flash = {
    red: Math.max(both, glow(at("speeds") - 2.6), glow(at("six"), 2.2)),
    blue: Math.max(both, glow(at("speeds") - 4.6), glow(at("nine") - blueAlone, 2.2)),
    green: Math.max(glow(at("second") - 3), flashes(gems.green)),
    purple: Math.max(glow(at("second") - 4.8), flashes(gems.purple)),
  };

  const landed = after("open");
  const lightOn = (jump: Jump) => (calm ? 1 : easeInOut(ramp(wall, jump.when, 0.4)));
  const redStones = landed ? multiples(first.a, first.match) : after("tracks") ? multiples(first.a, red.at) : after("predict") ? multiples(first.a, wrong.includes(first.a + first.b) ? 2 * first.a : first.a) : multiples(first.a, clock1);
  const blueStones = landed ? multiples(first.b, first.match) : after("tracks") ? multiples(first.b, blue.at) : after("predict") ? [first.b] : multiples(first.b, clock1 + 0.001);
  // A try before the answer shows what really flashed until then. Later tries would give the answer away.
  const seen = after("solved") ? clock2 + 0.001 : turn !== "door2" ? 0 : mine.misses > 0 && mine.misses % 3 === 0 ? searched : (mine.tried ?? 99) < second.match ? mine.tried! : 0;
  const popped = (jump: Jump) => (n: number) => (after("tracks") && !landed && n === jump.at ? (jump.from < jump.at ? clamp01(lightOn(jump) * 1.6 - 0.6) : 1) : 1);

  const lane = (which: "red" | "blue", y: number) => {
    const gem = gems[which];
    const jump = which === "red" ? red : blue;
    const name = t(`movie.twins.${which}`);
    const next = jump.at + gem.step;
    const k = lightOn(jump);
    const x = lerp(X(trackX(jump.from, end)), X(trackX(jump.at, end)), k);
    return (
      <LaneSlider
        gem={gem}
        end={end}
        y={y}
        at={jump.at}
        label={t("movie.twins.lane", { name, step: gem.step })}
        valueText={t("movie.twins.seconds", { value: jump.at })}
        X={X}
        onMove={(direction) => move(which, direction)}
      >
        {next <= end ? (
          <g transform={`translate(${X(trackX(next, end))} ${y})`}>
            <path d={gem.outline} transform="scale(.95)" fill={INK} stroke={gem.fill} strokeWidth="2.5" strokeDasharray="5 4" />
            <text y={which === "red" ? 4 : 7} textAnchor="middle" fontSize="20" fontWeight="800" fill="#FFFFFF">
              ?
            </text>
          </g>
        ) : null}
        <g transform={`translate(${x} ${y - 62 * k * (1 - k)})`}>
          <path d={jump.at === 0 && k >= 1 ? "M0 -17 A17 17 0 0 1 0 17 A17 17 0 0 1 0 -17 Z" : gem.outline} transform="scale(1.12)" fill="#FFFFFF" fillOpacity={k < 1 ? 0.9 : 0} stroke={GOLD} strokeWidth="4" strokeLinejoin="round" />
        </g>
      </LaneSlider>
    );
  };

  // --- The clock above the door also shows what the learner types -----------
  const display = room > 0.5 ? (after("solved") ? String(Math.floor(clock2 + 0.001)) : turn === "door2" ? mine.typed || "?" : "0") : after("tracks") && !landed ? "?" : String(Math.floor(clock1 + 0.001));
  const board = since("name", 0.2, 0.6);
  const science = now === "real" || now === "blink";
  // One slow blink every 1.6 seconds. With reduced motion the light stays on.
  const led = now === "blink" && !calm ? (at("blink") < 0.8 ? 1 : 0.5 + 0.5 * Math.cos(((at("blink") - 0.8) * Math.PI) / 0.8)) : since("real", LED_ON, 0.4);

  const rooms = [
    { pair: [gems.red, gems.blue], open: open1, x: -room * apart },
    { pair: [gems.green, gems.purple], open: open2, x: (1 - room) * apart },
  ] as const;
  const jump = Math.min(8, hop("open", 5) + hop("light", 5)) + (walking ? Math.abs(Math.sin(room * Math.PI * 4)) * 8 : 0);
  const panel = after("real") ? 1 - since("real", 0, 0.4) : after("second") ? (after("light") && now === "light" ? 1 : since("second", 2.1, 0.5)) : since("speeds", 0.4, 0.5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} quake={quake}>
      <Cave view={view} floor={GROUND} light={light} X={X} wall={wall} calm={calm} />

      {rooms.map(({ pair, open, x }) =>
        Math.abs(x) < apart ? (
          <g key={pair[0].name} transform={`translate(${x} 0)`}>
            <g opacity={1 - board}>
              {pair.map((gem, i) => (
                <Cable key={gem.name} gem={gem} from={{ x: X(i === 0 ? 116 : 284), y: 100 }} to={{ x: i === 0 ? 142 : 258, y: 172 }} flash={flash[gem.name]} />
              ))}
            </g>
            <CaveDoor x={200} floor={GROUND} open={open} gems={pair} flashes={[flash[pair[0].name], flash[pair[1].name]]} wall={wall} />
            <g opacity={1 - board}>
              {pair.map((gem, i) => (
                <WallCrystal key={gem.name} gem={gem} x={X(i === 0 ? 116 : 284)} y={75} flash={flash[gem.name]} label={after("speeds") ? t("movie.twins.every", { step: gem.step }) : null} />
              ))}
            </g>
          </g>
        ) : null
      )}

      {after("zero") && board < 1 ? (
        <g transform={`translate(200 95) scale(${backOut(since("zero", 0.4, 0.4))})`} opacity={1 - board}>
          <rect x="-29" y="-25" width="58" height="50" rx="10" fill={INK} stroke={GOLD} strokeWidth="3" />
          <text y="6" textAnchor="middle" fontSize="27" fontWeight="800" fill="#FFFFFF" role={turn === "door2" ? "status" : undefined}>
            {display}
          </text>
          <text y="19" textAnchor="middle" fontSize="13" fontWeight="800" fill={GOLD}>
            {t("movie.twins.unit")}
          </text>
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump} />
      <g transform={`translate(${X(328) + (calm ? 0 : (1 - since("hello", 0, 1.1)) * 190)} ${GROUND + 10 - jump})`}>
        <Budi pose={BUDI[now] ?? {}} wall={wall} calm={calm} dark={after("shut") ? 1 - light : 0} />
      </g>

      {room < 1 ? (
        <Tracks
          X={X}
          end={end}
          opacity={after("second") ? 1 - since("second", 0, 0.3) : panel}
          lanes={[
            { gem: gems.red, stones: redStones, grow: popped(red), children: turn === "tracks" ? lane("red", LANE_Y[0]) : null },
            { gem: gems.blue, stones: blueStones, grow: popped(blue), children: turn === "tracks" ? lane("blue", LANE_Y[1]) : null },
          ]}
          match={at("open") > OPEN_FLASH ? first.match : undefined}
          cursor={now === "count" || now === "six" || now === "nine" ? clock1 : undefined}
          guess={now === "predict" ? lastWrong : undefined}
        />
      ) : (
        <Tracks
          X={X}
          end={trackEnd(second)}
          opacity={panel}
          lanes={[
            { gem: gems.green, stones: multiples(second.a, seen) },
            { gem: gems.purple, stones: multiples(second.b, seen) },
          ]}
          match={at("solved") > secondFlash ? second.match : undefined}
          cursor={now === "solved" && at("solved") < secondFlash ? clock2 : undefined}
          guess={now === "door2" ? mine.tried : undefined}
        />
      )}
      {turn === "tracks" && !(fresh && jumps.touched) && at("tracks") > 1.5 ? (
        <HintHand x={X(trackX(first.a, end))} y={LANE_Y[0] + 12} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
      ) : null}

      {board > 0 ? (
        <g transform={`translate(200 ${68 - (1 - board) * 20})`} opacity={board}>
          <rect x="-184" y="-58" width="368" height="116" rx="18" fill={INK} stroke={GOLD} strokeWidth="3.5" />
          {science ? null : (
            <text y="-29" textAnchor="middle" fontSize="16" fontWeight="800" fill={GOLD}>
              {t("movie.twins.lcmName")}
            </text>
          )}
          {science ? (
            <LedCircuit
              glow={led}
              timer={since("blink", 0.2, 0.5)}
              wall={wall}
              calm={calm}
              labels={{ power: t("movie.twins.led.power"), timer: t("movie.twins.led.timer"), led: t("movie.twins.led.light"), crystal: t("movie.twins.led.crystal") }}
            />
          ) : null}
          {(after("recap") && !science ? [
            { a: gems.red, b: gems.blue, value: first.match, k: since("recap", 0.2, 0.4) },
            { a: gems.green, b: gems.purple, value: second.match, k: since("recap", 2.6, 0.4) },
          ] : []).map(({ a, b, value, k }, i) => (
            <g key={value} transform={`translate(0 ${2 + i * 37})`} opacity={k}>
              <Stone gem={a} x={-158} y={0} text={String(a.step)} scale={0.8} />
              <Stone gem={b} x={-124} y={0} text={String(b.step)} scale={0.8} />
              <text x="38" y="7" textAnchor="middle" fontSize="20" fontWeight="800" fill="#FFFFFF">
                {t("movie.twins.lcmOf", { a: a.step, b: b.step, value })}
              </text>
            </g>
          ))}
          {after("recap") ? null : (
            <BigText x={0} y={18} size={46 * backOut(since("name", 2.2, 0.5))} color="#FFFFFF">
              {t("movie.twins.lcm")}
            </BigText>
          )}
        </g>
      ) : null}

      {turn && controls
        ? createPortal(
            turn === "predict" ? (
              <GuessControls choices={numbers.choices} wrong={wrong} onAnswer={answer} />
            ) : turn === "tracks" ? (
              <JumpControls
                end={end}
                lanes={[
                  { gem: gems.red, name: t("movie.twins.red"), at: red.at, move: (direction) => move("red", direction) },
                  { gem: gems.blue, name: t("movie.twins.blue"), at: blue.at, move: (direction) => move("blue", direction) },
                ]}
              />
            ) : (
              <KeypadControls typed={mine.typed} onType={type} onOpen={tryDoor} />
            ),
            controls
          )
        : null}

      <Confetti e={calm ? 0 : at("open") - OPEN_FLASH} x={200} y={140} />
      <Confetti e={calm ? 0 : at("solved") - secondFlash} x={200} y={140} />
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = TWIN_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "zero", at: 0.9 } };
});

export const TWIN_CRYSTALS_MOVIE: LessonMovie = { ...firstPlay!, replays };
