import { useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Equal, Minus, Plus } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import { Block, BLOCK_H, ExtraBracket, GapMark, INK, Lifter, MeasureLine, Ruler, ToyRocket, ToySatellite, ZAP, ZIP } from "./blocksArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { listed, Word, word } from "./numberWords";
import { BigText, Confetti, HintHand } from "./props";
import { AliActor, GROUND, localPoint, PALETTES, sceneClock, SpaceStage } from "./stage";
import { backOut, bounce, clamp01, easeInOut, lerp, ramp, type MovieCue } from "./timeline";

type Numbers = {
  /** Zip's length in blocks. Ali measures Zip. */
  zip: number;
  /** How many blocks reach from one end of Zip to the other when Ali leaves gaps. */
  gappy: number;
  /** Zap's length in blocks. The learner measures Zap. */
  zap: number;
  /** Answers to "how many blocks longer": the right one, both lengths, and one too many. */
  choices: readonly [number, number, number, number];
  /** Two toy rockets for the last question, top and bottom, already measured. */
  rockets: readonly [number, number];
  /** The right answer, both lengths, and both lengths together. */
  rocketChoices: readonly [number, number, number, number];
};

/**
 * The first play always has the first numbers. "Watch again" goes on to the next ones, where Zap can be the longer one.
 * The difference is never one of the two lengths, so reading one number off the blocks never works.
 */
export const TOY_NUMBERS: readonly Numbers[] = [
  { zip: 8, gappy: 6, zap: 5, choices: [5, 3, 8, 4], rockets: [9, 4], rocketChoices: [9, 4, 13, 5] },
  { zip: 5, gappy: 4, zap: 7, choices: [7, 3, 5, 2], rockets: [6, 10], rocketChoices: [4, 16, 6, 10] },
  { zip: 10, gappy: 7, zap: 6, choices: [4, 10, 5, 6], rockets: [9, 7], rocketChoices: [16, 2, 7, 9] },
];

const gapOf = (a: number, b: number) => Math.abs(a - b);
const blocks = (locale: Locale, n: number) => `${word(locale, n)} ${locale === "id" ? "balok" : n === 1 ? "block" : "blocks"}`;

const LAND_FROM = 2.2;
const LAND_STEP = 0.5;
const ROOM_FROM = 1.4;
const ROOM_STEP = 0.6;

const buildCues = ({ zip, gappy, zap, rockets }: Numbers, again: boolean): MovieCue[] => {
  const [long, short] = [Math.max(zip, zap), Math.min(zip, zap)];
  const [longName, shortName] = zip > zap ? ["Zip", "Zap"] : ["Zap", "Zip"];
  const extra = long - short;
  const room = zip - gappy;
  const [longRocket, shortRocket] = [Math.max(...rockets), Math.min(...rockets)];
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! I built new parts for Zip and Zap. Now they have new lengths!", id: "Assalamualaikum, ini Ali lagi! Zip dan Zap kuberi bagian baru. Sekarang panjangnya berubah!" }
        : { en: "Hi, it's Ali! These are my toy satellites, Zip and Zap.", id: "Assalamualaikum, ini Ali! Ini satelit mainanku, Zip dan Zap." },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "argue",
      say: { en: "“I'm longer!” says Zip. “No, I am!” says Zap. Let's measure them!", id: "“Aku lebih panjang!” kata Zip. “Bukan, aku!” kata Zap. Ayo kita ukur!" },
      sfx: [{ at: 0.4, kind: "pop" }, { at: 2.2, kind: "pop", step: 4 }],
    },
    {
      id: "same",
      say: { en: "I use blocks that are all the same size. I start at one end of Zip.", id: "Aku pakai balok yang semuanya sama panjang. Aku mulai dari satu ujung Zip." },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "gaps",
      say: { en: `${listed("en", gappy)}! ${Word("en", gappy)} blocks. But wait, there are gaps between them!`, id: `${listed("id", gappy)}! ${Word("id", gappy)} balok. Tapi, eh, ada celah di antaranya!` },
      min: LAND_FROM + gappy * LAND_STEP + 1.6,
      sfx: Array.from({ length: gappy }, (_, i) => ({ at: LAND_FROM - 1.8 + i * LAND_STEP, kind: "pop" as const, step: i })),
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: "If I push the blocks together, how many will Zip need? More, fewer, or the same?",
        id: "Kalau baloknya dirapatkan, Zip butuh berapa balok? Lebih banyak, lebih sedikit, atau sama?",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "push",
      say: {
        en: `Yes, more! No gaps now, so there is room for ${word("en", room)} more. Zip is ${blocks("en", zip)} long!`,
        id: `Betul, lebih banyak! Tanpa celah, masih muat ${word("id", room)} balok lagi. Panjang Zip ${blocks("id", zip)}!`,
      },
      min: ROOM_FROM + room * ROOM_STEP + 3,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 0.4, kind: "zip" }, ...Array.from({ length: room }, (_, i) => ({ at: ROOM_FROM + 0.3 + i * ROOM_STEP, kind: "pop" as const, step: gappy + i }))],
    },
    {
      id: "lay",
      turn: true,
      say: { en: "Your turn! Measure Zap. Start right at the end, and leave no gaps!", id: "Giliranmu! Ukur Zap. Mulai tepat dari ujungnya, dan jangan ada celah!" },
    },
    {
      id: "laid",
      say: { en: `Great measuring! Zap is ${blocks("en", zap)} long.`, id: `Hebat, ukuranmu tepat! Panjang Zap ${blocks("id", zap)}.` },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "diff",
      turn: true,
      say: {
        en: `${Word("en", zip)} blocks and ${blocks("en", zap)}. ${longName} is longer! How many blocks longer?`,
        id: `${Word("id", zip)} balok dan ${blocks("id", zap)}. ${longName} lebih panjang! Berapa balok lebihnya?`,
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "diffYes",
      say: {
        en: `Yes! ${Word("en", short)} match, and ${word("en", extra)} stick out. ${Word("en", long)} take away ${word("en", short)} is ${word("en", extra)}!`,
        id: `Betul! ${Word("id", short)} balok berpasangan, lebihnya ${word("id", extra)}. ${Word("id", long)} dikurangi ${word("id", short)} sama dengan ${word("id", extra)}!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "friends",
      say: {
        en: `So ${longName} is ${blocks("en", extra)} longer. But ${shortName} fits into small places. Friends again!`,
        id: `Jadi, ${longName} lebih panjang ${blocks("id", extra)}. Tapi ${shortName} muat di tempat sempit. Mereka akur lagi!`,
      },
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "rockets",
      say: { en: "Look, two toy rockets! Their blocks are ready, end to end.", id: "Lihat, dua roket mainan! Baloknya sudah tersusun rapat." },
      min: 4.4,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "This one is all yours! How many blocks longer is the long rocket?", id: "Yang ini tugasmu sendiri! Berapa balok lebihnya roket yang panjang?" },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "aloneYes",
      say: {
        en: `Yes! ${Word("en", longRocket)} take away ${word("en", shortRocket)} is ${word("en", longRocket - shortRocket)}. It is ${blocks("en", longRocket - shortRocket)} longer!`,
        id: `Betul! ${Word("id", longRocket)} dikurangi ${word("id", shortRocket)} sama dengan ${word("id", longRocket - shortRocket)}. Lebih panjang ${blocks("id", longRocket - shortRocket)}!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "rule",
      say: { en: "So remember: blocks of the same size, start at the end, and no gaps!", id: "Jadi ingat ya: balok sama panjang, mulai dari ujung, dan tanpa celah!" },
      min: 5.6,
      sfx: [0.6, 2.2, 3.6].map((at, i) => ({ at, kind: "pop" as const, step: i * 2 })),
    },
    {
      id: "real",
      say: { en: "A ruler works the same way! All its centimetres are the same size, with no gaps.", id: "Penggaris juga begitu! Semua sentimeternya sama panjang, tanpa celah." },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "bye",
      say: { en: "Try it at home! How many spoons long is your table? Bye!", id: "Coba di rumah! Berapa sendok panjang mejamu? Dadah!" },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const START_X = 126;
const ROWS = { top: { toy: 92, row: 140 }, bottom: { toy: 214, row: 262 } } as const;
/** Where the lifter holds the next block. */
const HELD_Y = 304;
const LIFTER_GROUND = 372;
/** A dragged block jumps to the last one when it is this near, in blocks. */
const MAGNET = 0.4;

const TO_BOARD = { x: 1, y: -0.3 };
const POSES: Record<string, AliPose> = {
  argue: { left: 120, right: 120, mood: "puzzled", look: TO_BOARD },
  same: { right: 110, look: TO_BOARD },
  gaps: { right: 100, look: TO_BOARD },
  guess: { left: 140, mood: "puzzled", look: TO_BOARD },
  push: { left: 145, right: 145, mood: "wow", look: TO_BOARD },
  lay: { right: 70, look: { x: 1, y: 0.5 } },
  laid: { left: 145, right: 145, mood: "wow", look: { x: 1, y: 0.3 } },
  diff: { left: 140, mood: "puzzled", look: TO_BOARD },
  diffYes: { left: 150, right: 150, mood: "wow", look: TO_BOARD },
  friends: { right: 100, look: TO_BOARD },
  rockets: { right: 115, look: TO_BOARD },
  alone: { right: 75, look: TO_BOARD },
  aloneYes: { left: 150, right: 150, mood: "wow", look: TO_BOARD },
  rule: { right: 135, look: { x: 1, y: -0.7 } },
  real: { right: 115, look: TO_BOARD },
};

type More = "more" | "same" | "fewer";
const MORE: readonly More[] = ["more", "same", "fewer"];
const MORE_ICONS = { more: Plus, same: Equal, fewer: Minus };

/** Picks the hint for a wrong "how many blocks longer". */
export function longerHint(value: number, a: number, b: number) {
  if (value === Math.max(a, b)) return "longOne";
  if (value === Math.min(a, b)) return "shortOne";
  if (value === a + b) return "together";
  return "count";
}

type Tries<T> = { run?: number; wrong: T[] };
/** `held` is where the next block waits, in half blocks from the end of Zap. `gap` is where a block last left one. */
type Laying = { run?: number; count: number; held: number; gap: boolean; touched: boolean; hinted?: boolean };

/** The first blocks wait half a block too far, so the learner closes the gap. Later ones already touch. */
const PRACTICE = 3;
const waitAt = (count: number) => count * 2 + (count < PRACTICE ? 1 : 0);

const KEY = `inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[#4F46E5] text-white hover:bg-[#6366F1] ${FOCUS}`;
const choiceLook = (off: boolean) => (off ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-2" : "bg-[#FDE68A] text-[#111827] hover:bg-white");

function GuessControls({ wrong, onGuess }: { wrong: More[]; onGuess: (guess: More) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-2 px-3 pb-3 short:pb-2 short-wide:gap-1.5">
      <TapHere />
      {MORE.map((guess) => {
        const off = wrong.includes(guess);
        const Icon = MORE_ICONS[guess];
        return (
          <button
            key={guess}
            type="button"
            aria-disabled={off}
            onClick={() => onGuess(guess)}
            className={`flex min-h-16 min-w-12 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-base font-extrabold leading-tight short-wide:text-sm ${FOCUS} ${choiceLook(off)}`}
          >
            <Icon className="h-6 w-6" strokeWidth={4} aria-hidden="true" />
            {t(`movie.toySatellites.guess.${guess}`)}
          </button>
        );
      })}
    </div>
  );
}

function LayControls({ status, onSlide, onPut, onDone }: { status: string; onSlide: (step: 1 | -1) => void; onPut: () => void; onDone: () => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-[3.5rem_1fr_3.5rem] gap-1.5 px-3 pb-3 short:pb-2">
      <p className="sr-only" role="status">{status}</p>
      <button type="button" className={KEY} aria-label={t("movie.toySatellites.slideLeft")} onClick={() => onSlide(-1)}>
        <ArrowLeft className="h-7 w-7" aria-hidden="true" />
      </button>
      <button type="button" onClick={onPut} className={`min-h-12 rounded-xl bg-[#FDE68A] px-2 text-lg font-extrabold text-[#111827] hover:bg-white ${FOCUS}`}>
        {t("movie.toySatellites.put")}
      </button>
      <button type="button" className={KEY} aria-label={t("movie.toySatellites.slideRight")} onClick={() => onSlide(1)}>
        <ArrowRight className="h-7 w-7" aria-hidden="true" />
      </button>
      <button type="button" onClick={onDone} className={`col-span-3 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#FBBF24] text-lg font-extrabold text-[#111827] hover:bg-[#FDE68A] ${FOCUS}`}>
        <Check className="h-6 w-6" strokeWidth={4} aria-hidden="true" />
        {t("movie.toySatellites.done")}
      </button>
    </div>
  );
}

function CountControls({ choices, wrong, onPick }: { choices: readonly number[]; wrong: number[]; onPick: (value: number) => void }) {
  return (
    <div className="mx-auto grid max-w-xl grid-cols-4 gap-2 px-3 pb-3 short:pb-2">
      <TapHere />
      {choices.map((value) => {
        const off = wrong.includes(value);
        return (
          <button key={value} type="button" aria-disabled={off} onClick={() => onPick(value)} className={`min-h-14 min-w-12 rounded-2xl text-2xl font-extrabold short:min-h-12 ${FOCUS} ${choiceLook(off)}`}>
            {value}
          </button>
        );
      })}
    </div>
  );
}

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { zip, gappy, zap, choices, rockets, rocketChoices } = numbers;
  const [guessed, setGuessed] = useState<Tries<More>>({ wrong: [] });
  const [laying, setLaying] = useState<Laying>({ count: 0, held: waitAt(0), gap: false, touched: false });
  const [dragging, setDragging] = useState(false);
  const [diffTries, setDiffTries] = useState<Tries<number>>({ wrong: [] });
  const [aloneTries, setAloneTries] = useState<Tries<number>>({ wrong: [] });
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const after = (id: string) => at(id) >= 0;
  /** A movement that ends at once with reduced motion. */
  const glide = (id: string, from: number, length: number) => (calm ? (at(id) >= from ? 1 : 0) : easeInOut(since(id, from, length)));
  /** How far a block has fallen into place, from 0 to 1. */
  const land = (id: string, from: number) => (calm ? (at(id) >= from ? 1 : 0) : ramp(at(id), from, 0.45));

  const start = X(START_X);
  const unit = 24.6 * Math.min(1.45, Math.max(1, view.w / 400));
  const px = (place: number) => start + place * unit;

  // --- Challenge 1: more, the same or fewer blocks? --------------------------
  const wrongGuesses = guessed.run === runs.guess ? guessed.wrong : [];
  const guess = (value: More) => {
    if (turn !== "guess") return;
    if (value === "more") {
      solve();
      return;
    }
    if (!wrongGuesses.includes(value)) setGuessed({ run: runs.guess, wrong: [...wrongGuesses, value] });
    sfx("oops");
    react(t(`movie.toySatellites.guessHint.${value}`));
  };

  // --- Challenge 2: lay the blocks under Zap ---------------------------------
  const mine: Laying = laying.run === runs.lay ? laying : { run: runs.lay, count: 0, held: waitAt(0), gap: false, touched: false };
  const end = mine.count * 2;
  const slideTo = (held: number) => {
    if (turn !== "lay") return;
    const next = Math.min(zap * 2 + 2, Math.max(0, held));
    if (next === mine.held) return;
    setLaying({ ...mine, held: next, gap: false, touched: true });
    sfx("pop", next);
  };
  const put = () => {
    if (turn !== "lay") return;
    const hint = mine.count === zap ? "past" : mine.held > end ? (mine.count === 0 ? "start" : "gap") : mine.held < end ? "onTop" : null;
    if (hint) {
      setLaying({ ...mine, gap: hint === "start" || hint === "gap", touched: true, hinted: true });
      sfx("oops");
      react(t(`movie.toySatellites.lay.${hint}`));
      return;
    }
    const count = mine.count + 1;
    setLaying({ run: runs.lay, count, held: waitAt(count), gap: false, touched: true });
    sfx("thud");
    // After a hint, a new line takes its place, so the old advice does not stay on screen.
    if (mine.hinted) react(t("movie.toySatellites.fits", { count }));
    else speak(String(count));
  };
  const done = () => {
    if (turn !== "lay") return;
    if (mine.count === zap) {
      solve();
      return;
    }
    sfx("oops");
    react(t(`movie.toySatellites.lay.${mine.count === 0 ? "none" : "short"}`));
  };
  const follow = (event: PointerEvent<SVGGraphicsElement>) => {
    const p = localPoint(event);
    if (!p) return;
    const place = (p.x - start) / unit - 0.5;
    slideTo(Math.abs(place - mine.count) < MAGNET ? end : Math.round(place * 2));
  };

  // --- Challenges 3 and 4: how many blocks longer? ---------------------------
  const pick = (id: "diff" | "alone", value: number) => {
    if (turn !== id) return;
    const [a, b] = id === "diff" ? [zip, zap] : rockets;
    if (value === gapOf(a, b)) {
      solve();
      return;
    }
    const [tries, set] = id === "diff" ? ([diffTries, setDiffTries] as const) : ([aloneTries, setAloneTries] as const);
    const wrong = tries.run === runs[id] ? tries.wrong : [];
    if (!wrong.includes(value)) set({ run: runs[id], wrong: [...wrong, value] });
    sfx("oops");
    react(t(`movie.toySatellites.longer.${longerHint(value, a, b)}`, { value }));
  };
  const wrongOf = (id: "diff" | "alone") => {
    const tries = id === "diff" ? diffTries : aloneTries;
    return tries.run === runs[id] ? tries.wrong : [];
  };

  // --- What lies on the board ------------------------------------------------
  const onRockets = after("rockets") && !after("rule");
  const swap = glide("rockets", 0.1, 1.2);
  const leave = glide("rule", 0, 0.4);
  const ready = glide("same", 0.1, 1);
  const zapReady = glide("lay", 0, 0.8);
  const float = (k: number, phase: number) => (calm ? 0 : Math.sin(wall * 1.8 + phase) * 5 * (1 - k));
  const closed = glide("push", 0.3, 0.8);
  const gapWidth = (zip - gappy) / (gappy - 1);
  const zipRow = Array.from({ length: after("push") ? zip : after("gaps") ? gappy : 0 }, (_, i) => {
    const added = i >= gappy;
    return { place: added ? i : i * (1 + gapWidth * (1 - closed)), k: added ? land("push", ROOM_FROM + (i - gappy) * ROOM_STEP) : land("gaps", LAND_FROM - 1.8 + i * LAND_STEP - 0.3) };
  }).filter(({ k }) => k > 0);
  const zapCount = after("laid") ? zap : after("lay") ? mine.count : 0;
  const compare = after("diff") && !after("rockets");
  const extraK = calm ? 1 : since("diff", 0.5, 0.5);
  const jump = hop("push", 3) + hop("laid", 2) + hop("diffYes", 4) + hop("aloneYes", 4);
  const argueTurn = now === "argue" && !calm ? (at("argue") < 2 ? 1 : 2) : 0;
  const blink = !calm && wall % 3.1 < 0.12 ? 0.15 : 1;

  const extraPart = (a: number, b: number, value: string, k: number) => {
    const longOnTop = a > b;
    const [low, high] = [Math.min(a, b), Math.max(a, b)];
    const row = longOnTop ? ROWS.top.row : ROWS.bottom.row;
    return (
      <g opacity={k}>
        <path d={`M${px(low)} ${ROWS.top.row + BLOCK_H / 2 + 4} V${ROWS.bottom.row + BLOCK_H / 2}`} stroke="#F472B6" strokeWidth="2.5" strokeDasharray="5 4" />
        <rect x={px(low)} y={row - BLOCK_H / 2 - 2} width={(high - low) * unit} height={BLOCK_H + 4} rx="5" fill="none" stroke="#F472B6" strokeWidth="3.5" />
        <ExtraBracket x={px(low)} y={row + BLOCK_H / 2 + 6} width={(high - low) * unit} text={value} />
      </g>
    );
  };

  const boardX = start - 16;
  const boardW = unit * 10 + 32;
  const rules = ["size", "end", "gaps"] as const;

  return (
    <SpaceStage view={view} wall={wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 52, y: 58, scale: 0.62 }}>
      {/* Measuring board */}
      <rect x={boardX} y="42" width={boardW} height="246" rx="16" fill={INK} fillOpacity="0.82" stroke="#818CF8" strokeWidth="3" />
      <path d={`M${boardX + 40} 290 L${boardX + 28} 330 M${boardX + boardW - 40} 290 L${boardX + boardW - 28} 330`} stroke="#6366F1" strokeWidth="8" strokeLinecap="round" />

      {swap < 1 ? (
        <g opacity={1 - swap}>
          {after("same") ? <MeasureLine x={start} y={ROWS.top.row} width={unit * 10} /> : null}
          {after("lay") ? <MeasureLine x={start} y={ROWS.bottom.row} width={unit * 10} /> : null}
          <g transform={`translate(${px(lerp((10 - zip) * 0.7, 0, ready))} ${ROWS.top.toy + float(ready, 0) - (argueTurn === 1 ? 8 : 0)}) rotate(${-5 * (1 - ready)})`}>
            <ToySatellite width={zip * unit} paint={ZIP} name="Zip" happy={now === "push" || after("diffYes")} blink={blink} />
          </g>
          <g transform={`translate(${px(lerp((10 - zap) * 0.35, 0, zapReady))} ${ROWS.bottom.toy + float(zapReady, 2) - (argueTurn === 2 ? 8 : 0)}) rotate(${4 * (1 - zapReady)})`}>
            <ToySatellite width={zap * unit} paint={ZAP} name="Zap" happy={now === "laid" || after("diffYes")} blink={blink} />
          </g>
          <g data-testid="zip-row">
            {zipRow.map(({ place, k }, i) => (
              <Block key={i} x={px(place)} y={ROWS.top.row - (1 - bounce(k)) * 34} unit={unit} text={i + 1} tone={i} opacity={clamp01(k * 3)} />
            ))}
          </g>
          {now === "gaps" || now === "guess" ? (
            <g opacity={calm ? 1 : ramp(at("gaps"), LAND_FROM - 1.8 + gappy * LAND_STEP, 0.4)}>
              {Array.from({ length: gappy - 1 }, (_, i) => (
                <GapMark key={i} x={px(i * (1 + gapWidth) + 1)} y={ROWS.top.row} width={gapWidth * unit} />
              ))}
            </g>
          ) : null}
          <g data-testid="zap-row">
            {Array.from({ length: zapCount }, (_, i) => (
              <Block key={i} x={px(i)} y={ROWS.bottom.row} unit={unit} text={i + 1} tone={i} />
            ))}
          </g>
          {compare ? extraPart(zip, zap, after("diffYes") ? String(gapOf(zip, zap)) : "?", extraK) : null}
        </g>
      ) : null}

      {turn === "lay" ? (
        <g>
          {mine.gap ? <GapMark x={px(mine.count)} y={ROWS.bottom.row} width={Math.max(0.5, mine.held / 2 - mine.count) * unit} /> : null}
          <Lifter x={px(mine.held / 2 + 0.5)} y={HELD_Y} ground={LIFTER_GROUND} />
          <path d={`M${px(mine.held / 2)} ${HELD_Y - BLOCK_H / 2 - 2} V${ROWS.bottom.row - BLOCK_H / 2} M${px(mine.held / 2 + 1)} ${HELD_Y - BLOCK_H / 2 - 2} V${ROWS.bottom.row - BLOCK_H / 2}`} stroke="#FDE047" strokeWidth="2" strokeDasharray="3 4" opacity="0.9" />
          <Block x={px(mine.held / 2)} y={HELD_Y} unit={unit} tone={mine.count} />
          <rect
            x={boardX}
            y={ROWS.bottom.row - 30}
            width={boardW}
            height={LIFTER_GROUND - ROWS.bottom.row + 46}
            fill="transparent"
            data-testid="lay-area"
            className="cursor-grab"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture?.(event.pointerId);
              setDragging(true);
            }}
            onPointerMove={(event) => {
              if (dragging) follow(event);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
          />
          {!mine.touched && at("lay") > 1.5 ? <HintHand x={px(mine.held / 2 + 0.5 - (calm ? 0 : 0.5 * easeInOut((wall % 2) / 2)))} y={HELD_Y + 2} press={1} /> : null}
        </g>
      ) : null}

      {onRockets ? (
        <g opacity={swap}>
          {[ROWS.top, ROWS.bottom].map(({ toy, row }, i) => (
            <g key={row}>
              <MeasureLine x={start} y={row} width={unit * 10} />
              <g transform={`translate(${start} ${toy})`}>
                <ToyRocket width={rockets[i]! * unit} color={i === 0 ? "#F472B6" : "#A3E635"} dark={i === 0 ? "#9D174D" : "#3F6212"} />
              </g>
              <g data-testid={`rocket-row-${i}`}>
                {Array.from({ length: rockets[i]! }, (_, b) => (
                  <Block key={b} x={px(b)} y={row} unit={unit} tone={b} />
                ))}
              </g>
            </g>
          ))}
          {after("aloneYes") ? extraPart(rockets[0], rockets[1], String(gapOf(...rockets)), calm ? 1 : since("aloneYes", 0.1, 0.4)) : null}
        </g>
      ) : null}

      {now === "rule" ? (
        <g opacity={leave}>
          {rules.map((rule, i) => {
            const k = calm ? 1 : backOut(since("rule", [0.5, 2.1, 3.5][i]!, 0.4));
            const y = 88 + i * 76;
            return (
              <g key={rule} opacity={clamp01(k)}>
                <g transform={`translate(${boardX + 34} ${y}) scale(${k || 0.001})`}>
                  <circle r="15" fill="#34D399" />
                  <path d="M-7 0 L-2 6 L8 -6" fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
                </g>
                <text x={boardX + 60} y={y + 1} dominantBaseline="central" fontSize="19" fontWeight="800" fill="#FFFFFF">
                  {t(`movie.toySatellites.rules.${rule}`)}
                </text>
              </g>
            );
          })}
        </g>
      ) : null}

      {after("real") ? (
        <g opacity={calm ? 1 : since("real", 0, 0.4)}>
          <g data-testid="ruler" transform={`translate(${start} 190)`}>
            <Ruler cm={10} unit={unit} label={t("movie.toySatellites.cm")} />
          </g>
          {Array.from({ length: 10 }, (_, i) => (
            <Block key={i} x={px(i)} y={146} unit={unit} tone={i} />
          ))}
          <BigText x={px(5)} y={92} size={18 * (calm ? 1 : backOut(since("real", 0.3, 0.4)))} color="#FDE047">
            {t("movie.toySatellites.rulerTitle")}
          </BigText>
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump} />

      <Confetti e={calm ? 0 : at("push") - ROOM_FROM} x={px(5)} y={ROWS.top.row} />
      <Confetti e={calm ? 0 : at("laid") - 0.05} x={px(5)} y={GROUND - 20} />
      <Confetti e={calm ? 0 : at("diffYes") - 0.05} x={px(5)} y={ROWS.top.row} />
      <Confetti e={calm ? 0 : at("aloneYes") - 0.05} x={px(5)} y={ROWS.top.row} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <GuessControls wrong={wrongGuesses} onGuess={guess} />
            ) : turn === "lay" ? (
              <LayControls
                status={`${t("movie.toySatellites.soFar", { count: mine.count })} ${t(`movie.toySatellites.next.${mine.held === end ? "touches" : mine.held > end ? "gap" : "onTop"}`)}`}
                onSlide={(step) => slideTo(mine.held + step)}
                onPut={put}
                onDone={done}
              />
            ) : turn === "diff" ? (
              <CountControls choices={choices} wrong={wrongOf("diff")} onPick={(value) => pick("diff", value)} />
            ) : (
              <CountControls choices={rocketChoices} wrong={wrongOf("alone")} onPick={(value) => pick("alone", value)} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = TOY_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows both toys before anything is measured.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "argue", at: 1 } };
});

export const TOY_SATELLITES_MOVIE: LessonMovie = { ...firstPlay!, replays };
