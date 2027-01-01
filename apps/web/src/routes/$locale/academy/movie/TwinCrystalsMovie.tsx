import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Delete, DoorOpen } from "lucide-react";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, TAP_SLOP } from "./props";
import { AliActor, cameraAt, GROUND, localPoint, PALETTES, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import { backOut, clamp01, easeInOut, lerp, ramp, type MovieCue } from "./timeline";
import { Budi, Cable, Cave, CaveDoor, GEMS, GOLD, INK, LANE_Y, LedCircuit, Stone, TRACK_END, Tracks, trackX, WallCrystal, type BudiPose, type Gem } from "./twinCrystalsArt";

/** 15 comes from adding 6 and 9, and 54 from multiplying them. */
const CHOICES = [15, 18, 54];
const FIRST_MATCH = 18;
const SECOND_MATCH = 20;
/** When the last cues let the crystals flash together. */
const OPEN_FLASH = 0.7;
const RUN_FROM = 1;
const RUN_TIME = 5;
const SECOND_FLASH = RUN_FROM + RUN_TIME;
/** The second door replays 8, 10 and 12 half a second apart, so each flash must end before the next one starts. */
const SHORT_FLASH = 0.2;
/** When the electricity reaches the LED. */
const LED_ON = 4;

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: {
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
      en: "We must be ready next time! Red flashes every 6 seconds, and blue flashes every 9.",
      id: "Kita harus siap saat berikutnya! Merah menyala tiap 6 detik, dan biru tiap 9 detik.",
    },
    sfx: [{ at: 2.6, kind: "pop" }, { at: 4.6, kind: "pop", step: 5 }],
  },
  {
    id: "count",
    say: { en: "Let's count from zero.", id: "Ayo hitung dari nol." },
    min: 2.8,
  },
  {
    id: "six",
    say: {
      en: "Six! Only red flashes, so the door stays shut.",
      id: "Enam! Hanya merah yang menyala. Pintu tetap tertutup.",
    },
    sfx: [{ at: 0.05, kind: "pop" }],
  },
  {
    id: "nine",
    say: {
      en: "Seven, eight, nine! Now only blue flashes. Still shut!",
      id: "Tujuh, delapan, sembilan! Sekarang hanya biru yang menyala. Masih tertutup!",
    },
    min: 5.6,
    sfx: [{ at: 2.1, kind: "pop", step: 5 }],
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
      en: "Eighteen seconds? Good thinking! Let's follow the tracks and make sure.",
      id: "Delapan belas detik? Pemikiran bagus! Ayo ikuti jalurnya untuk memastikan.",
    },
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "jumps",
    say: {
      en: "On the red track, every jump is 6 seconds. On the blue track, every jump is 9.",
      id: "Di jalur merah, sekali lompat 6 detik. Di jalur biru, sekali lompat 9 detik.",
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
      en: "Eighteen and eighteen! They flash together, and the door rolls open!",
      id: "Delapan belas dan delapan belas! Keduanya menyala bersama, dan pintunya terbuka!",
    },
    min: 5.4,
    sfx: [{ at: OPEN_FLASH, kind: "tada" }, { at: 1.5, kind: "whoosh" }],
  },
  {
    id: "why",
    say: {
      en: "Red landed on 6, 12, 18. Blue landed on 9, 18. After zero, 18 is the first number they share!",
      id: "Merah singgah di 6, 12, 18. Biru singgah di 9, 18. Setelah nol, 18 adalah angka pertama yang sama!",
    },
    sfx: [{ at: 4.6, kind: "idea" }],
  },
  {
    id: "second",
    say: {
      en: "Oh, there's one more door! Here green flashes every 4 seconds, and purple every 10.",
      id: "Wah, masih ada satu pintu lagi! Di sini hijau menyala tiap 4 detik, dan ungu tiap 10 detik.",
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
      en: "Let's test 20! Green: 4, 8, 12, 16, 20. Purple: 10, 20. Flash! You opened it!",
      id: "Ayo uji 20! Hijau: 4, 8, 12, 16, 20. Ungu: 10, 20. Cling! Kamu berhasil membukanya!",
    },
    min: SECOND_FLASH + 3.2,
    sfx: [
      ...[4, 8, 12, 16].map((n, i) => ({ at: RUN_FROM + (n / SECOND_MATCH) * RUN_TIME, kind: "pop" as const, step: i * 2 })),
      { at: SECOND_FLASH, kind: "tada" },
      { at: SECOND_FLASH + 0.8, kind: "whoosh" },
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
      en: "The LCM of 6 and 9 is 18. The LCM of 4 and 10 is 20.",
      id: "KPK dari 6 dan 9 adalah 18. KPK dari 4 dan 10 adalah 20.",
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

const multiples = (step: number, upTo: number) => Array.from({ length: Math.floor(upTo / step) }, (_, i) => (i + 1) * step);
/** Lights up fast and fades slowly, `e` seconds after a flash starts. */
const glow = (e: number, length = 1.3) => (e < 0 ? 0 : Math.min(ramp(e, 0, 0.12), 1 - ramp(e, 0.25, length)));

/** Picks the hint that fits what the learner probably did at the second door. */
function doorHint(value: number, misses: number): string {
  const [green, purple] = [GEMS.green.step, GEMS.purple.step];
  if (value === 0) return "zero";
  if (value % SECOND_MATCH === 0) return "earlier";
  if (misses % 3 === 0) return "countTens";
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

function GuessControls({ wrong, onAnswer }: { wrong: number[]; onAnswer: (value: number) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto flex max-w-xl justify-center gap-2 px-3 pb-3 short:pb-2 short-wide:flex-col">
      {CHOICES.map((value) => {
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

function JumpControls({ lanes }: { lanes: { gem: Gem; name: string; at: number; move: (direction: 1 | -1) => void }[] }) {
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
            disabled={at + gem.step > TRACK_END}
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
function LaneSlider({ gem, y, at, label, valueText, X, onMove, children }: {
  gem: Gem;
  y: number;
  at: number;
  label: string;
  valueText: string;
  X: (x: number) => number;
  onMove: (direction: 1 | -1) => void;
  children: ReactNode;
}) {
  const down = useRef<{ x: number; dragging: boolean } | null>(null);
  const px = (seconds: number) => X(trackX(seconds));
  const towards = (event: PointerEvent<SVGGElement>) => {
    const point = localPoint(event);
    if (!point) return;
    const gap = ((point.x - px(at)) / (px(TRACK_END) - px(0))) * TRACK_END;
    if (Math.abs(gap) > gem.step / 2) onMove(gap > 0 ? 1 : -1);
  };
  return (
    <g
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={TRACK_END - (TRACK_END % gem.step)}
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
      <rect x={px(0) - 18} y={y - 28.5} width={px(TRACK_END) - px(0) + 38} height="57" rx="12" fill="transparent" />
      {children}
    </g>
  );
}

type Jump = { at: number; from: number; when: number };
type JumpState = { run?: number; red: Jump; blue: Jump; touched: boolean; hinted?: boolean };
type DoorState = { run?: number; typed: string; tried?: number; misses: number };
const START: Jump = { at: 0, from: 0, when: -9 };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [guess, setGuess] = useState<QuizState>({ wrong: [], at: -9 });
  const [jumps, setJumps] = useState<JumpState>({ red: START, blue: START, touched: false });
  const [door, setDoor] = useState<DoorState>({ typed: "", misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const after = (id: string) => at(id) >= 0;

  // Phones held upright have spare room above the cave door, so the scene sits a little higher there.
  const lift = Math.min(84, Math.max(0, -view.y - 30) * 0.45);
  const rest: CameraShot = [1, 200, 220 + lift];
  const near = view.w > 500 ? 1.2 : 1.06;
  const camera = cameraAt({ at, calm }, CUES, {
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
    if (value === FIRST_MATCH) {
      solve();
      return;
    }
    setGuess({ run: runs.predict, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === 15 ? "movie.twins.not15" : "movie.twins.not54"));
  };

  // --- Challenge 2: jump along both tracks ----------------------------------
  const fresh = jumps.run === runs.tracks;
  const red = fresh ? jumps.red : START;
  const blue = fresh ? jumps.blue : START;
  const move = (which: "red" | "blue", direction: 1 | -1) => {
    if (turn !== "tracks") return;
    const mine = which === "red" ? red : blue;
    const other = which === "red" ? blue : red;
    const next = mine.at + direction * GEMS[which].step;
    if (next < 0 || next > TRACK_END) return;
    const [redAt, blueAt] = which === "red" ? [next, other.at] : [other.at, next];
    const stepBack = redAt > FIRST_MATCH && blueAt === FIRST_MATCH;
    const tooFar = redAt > FIRST_MATCH && which === "red";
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
  const tryDoor = () => {
    if (turn !== "door2") return;
    if (mine.typed === "") {
      react(t("movie.twins.empty"));
      return;
    }
    const value = Number(mine.typed);
    if (value === SECOND_MATCH) {
      solve();
      return;
    }
    const misses = mine.misses + 1;
    setDoor({ run: runs.door2, typed: "", tried: value, misses });
    sfx("oops");
    react(t(`movie.twins.door.${doorHint(value, misses)}`, { value }));
  };

  // --- What the world looks like right now ----------------------------------
  const room = calm ? (since("second", 0.2, 0.01) >= 1 ? 1 : 0) : easeInOut(since("second", 0.1, 1.9));
  const walking = room > 0 && room < 1;
  const apart = view.w + 180;
  const roll = (id: string, from: number, length: number) => easeInOut(since(id, from, length));
  const blink = 0.5 * (roll("zero", 0.55, 0.4) - roll("zero", 1.7, 0.4));
  const open1 = after("open") ? roll("open", 1.4, 1.5) : after("shut") ? 1 - roll("shut", 0.3, 1.1) + blink : 1;
  const open2 = roll("solved", SECOND_FLASH + 0.6, 1.5);
  const light = after("solved") ? lerp(0.4 * open2, 1, since("light", 0.1, 1.8)) : room > 0 ? 0.45 * (1 - room) : 0.45 * open1;
  const quake = !calm && ((at("shut") > 0.4 && at("shut") < 1.5) || (at("open") > 1.4 && at("open") < 2.6)) ? 2.5 : 0;

  const clock1 = after("open") ? FIRST_MATCH : lerp(6 * since("count", 0.8, 2), 9, since("nine", 0.3, 1.8));
  const clock2 = SECOND_MATCH * since("solved", RUN_FROM, RUN_TIME);
  const flashes = (gem: Gem) =>
    Math.max(...multiples(gem.step, SECOND_MATCH).map((n) => glow(at("solved") - RUN_FROM - (n / SECOND_MATCH) * RUN_TIME, n === SECOND_MATCH ? 2.6 : SHORT_FLASH)));
  const both = Math.max(glow(at("zero") - 0.4, 2), glow(at("open") - OPEN_FLASH, 3));
  const flash = {
    red: Math.max(both, glow(at("speeds") - 2.6), glow(at("six"), 2.2)),
    blue: Math.max(both, glow(at("speeds") - 4.6), glow(at("nine") - 2.1, 2.2)),
    green: Math.max(glow(at("second") - 3), flashes(GEMS.green)),
    purple: Math.max(glow(at("second") - 4.8), flashes(GEMS.purple)),
  };

  const landed = after("open");
  const lightOn = (jump: Jump) => (calm ? 1 : easeInOut(ramp(wall, jump.when, 0.4)));
  const redStones = landed ? [6, 12, 18] : after("tracks") ? multiples(6, red.at) : after("predict") ? (wrong.includes(15) ? [6, 12] : [6]) : multiples(6, clock1);
  const blueStones = landed ? [9, 18] : after("tracks") ? multiples(9, blue.at) : after("predict") ? [9] : multiples(9, clock1 + 0.001);
  // A try of up to 20 seconds shows what really flashed until then. Later tries would give the answer away.
  const seen = after("solved") ? clock2 + 0.001 : turn !== "door2" ? 0 : mine.misses > 0 && mine.misses % 3 === 0 ? 12 : (mine.tried ?? 99) < SECOND_MATCH ? mine.tried! : 0;
  const popped = (jump: Jump) => (n: number) => (after("tracks") && !landed && n === jump.at ? (jump.from < jump.at ? clamp01(lightOn(jump) * 1.6 - 0.6) : 1) : 1);

  const lane = (which: "red" | "blue", y: number) => {
    const gem = GEMS[which];
    const jump = which === "red" ? red : blue;
    const name = t(`movie.twins.${which}`);
    const next = jump.at + gem.step;
    const k = lightOn(jump);
    const x = lerp(X(trackX(jump.from)), X(trackX(jump.at)), k);
    return (
      <LaneSlider
        gem={gem}
        y={y}
        at={jump.at}
        label={t("movie.twins.lane", { name, step: gem.step })}
        valueText={t("movie.twins.seconds", { value: jump.at })}
        X={X}
        onMove={(direction) => move(which, direction)}
      >
        {next <= TRACK_END ? (
          <g transform={`translate(${X(trackX(next))} ${y})`}>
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
    { gems: [GEMS.red, GEMS.blue], open: open1, x: -room * apart },
    { gems: [GEMS.green, GEMS.purple], open: open2, x: (1 - room) * apart },
  ] as const;
  const jump = Math.min(8, hop("open", 5) + hop("light", 5)) + (walking ? Math.abs(Math.sin(room * Math.PI * 4)) * 8 : 0);
  const panel = after("real") ? 1 - since("real", 0, 0.4) : after("second") ? (after("light") && now === "light" ? 1 : since("second", 2.1, 0.5)) : since("speeds", 0.4, 0.5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} quake={quake}>
      <Cave view={view} floor={GROUND} light={light} X={X} wall={wall} calm={calm} />

      {rooms.map(({ gems, open, x }) =>
        Math.abs(x) < apart ? (
          <g key={gems[0].name} transform={`translate(${x} 0)`}>
            <g opacity={1 - board}>
              {gems.map((gem, i) => (
                <Cable key={gem.name} gem={gem} from={{ x: X(i === 0 ? 116 : 284), y: 100 }} to={{ x: i === 0 ? 142 : 258, y: 172 }} flash={flash[gem.name]} />
              ))}
            </g>
            <CaveDoor x={200} floor={GROUND} open={open} gems={gems} flashes={[flash[gems[0].name], flash[gems[1].name]]} wall={wall} />
            <g opacity={1 - board}>
              {gems.map((gem, i) => (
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

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump} />
      <g transform={`translate(${X(328) + (calm ? 0 : (1 - since("hello", 0, 1.1)) * 190)} ${GROUND + 10 - jump})`}>
        <Budi pose={BUDI[now] ?? {}} wall={wall} calm={calm} dark={after("shut") ? 1 - light : 0} />
      </g>

      {room < 1 ? (
        <Tracks
          X={X}
          opacity={after("second") ? 1 - since("second", 0, 0.3) : panel}
          lanes={[
            { gem: GEMS.red, stones: redStones, grow: popped(red), children: turn === "tracks" ? lane("red", LANE_Y[0]) : null },
            { gem: GEMS.blue, stones: blueStones, grow: popped(blue), children: turn === "tracks" ? lane("blue", LANE_Y[1]) : null },
          ]}
          match={at("open") > OPEN_FLASH ? FIRST_MATCH : undefined}
          cursor={now === "count" || now === "six" || now === "nine" ? clock1 : undefined}
          guess={now === "predict" ? lastWrong : undefined}
        />
      ) : (
        <Tracks
          X={X}
          opacity={panel}
          lanes={[
            { gem: GEMS.green, stones: multiples(4, seen) },
            { gem: GEMS.purple, stones: multiples(10, seen) },
          ]}
          match={at("solved") > SECOND_FLASH ? SECOND_MATCH : undefined}
          cursor={now === "solved" && at("solved") < SECOND_FLASH ? clock2 : undefined}
          guess={now === "door2" ? mine.tried : undefined}
        />
      )}
      {turn === "tracks" && !(fresh && jumps.touched) && at("tracks") > 1.5 ? (
        <HintHand x={X(trackX(6))} y={LANE_Y[0] + 12} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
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
            { a: GEMS.red, b: GEMS.blue, value: FIRST_MATCH, k: since("recap", 0.2, 0.4) },
            { a: GEMS.green, b: GEMS.purple, value: SECOND_MATCH, k: since("recap", 2.6, 0.4) },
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
              <GuessControls wrong={wrong} onAnswer={answer} />
            ) : turn === "tracks" ? (
              <JumpControls
                lanes={[
                  { gem: GEMS.red, name: t("movie.twins.red"), at: red.at, move: (direction) => move("red", direction) },
                  { gem: GEMS.blue, name: t("movie.twins.blue"), at: blue.at, move: (direction) => move("blue", direction) },
                ]}
              />
            ) : (
              <KeypadControls typed={mine.typed} onType={type} onOpen={tryDoor} />
            ),
            controls
          )
        : null}

      <Confetti e={calm ? 0 : at("open") - OPEN_FLASH} x={200} y={140} />
      <Confetti e={calm ? 0 : at("solved") - SECOND_FLASH} x={200} y={140} />
    </SpaceStage>
  );
}

export const TWIN_CRYSTALS_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "zero", at: 0.9 } };
