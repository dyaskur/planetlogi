import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import { FOCUS, NumberButtons } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { cameraAt, LiftoffSmoke, PALETTES, PuzzledMarks, Rocket, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { backOut, clamp01, easeInOut, lerp, type MovieCue } from "./timeline";
import { RealNeighbors, SkyBoard, StepArc, STONE_Y, StonePath, SteppingStone, stoneX, WarmupModel } from "./steppingStonesArt";

type Numbers = {
  /** Stone Ali stands on first. */
  start: number;
  /** Choices for predicting 1 less: start - 1, start + 1 (wrong way), and start - 2 (two steps back). */
  guessOptions: readonly [number, number, number];
  /** Stone Ali stands on for the independent challenge. */
  alone: number;
};

/** Fixed sets for first play and "Watch again". Position of the right button changes each time. */
export const STONE_NUMBERS: readonly Numbers[] = [
  { start: 7, guessOptions: [8, 6, 5], alone: 15 },
  { start: 5, guessOptions: [4, 3, 6], alone: 13 },
  { start: 8, guessOptions: [6, 9, 7], alone: 16 },
];

const buildCues = ({ start, alone }: Numbers, again: boolean): MovieCue[] => {
  const less = start - 1;
  const more = start + 1;
  const aloneLess = alone - 1;
  const aloneMore = alone + 1;
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! The moon mist rolled back over our stepping stones!",
            id: "Halo lagi, ini Ali! Kabut bulan kembali menutupi batu loncatan kita!",
          }
        : {
            en: "Hi, it's Ali! I'm crossing the stepping stones on Moon Base to reach my rocket.",
            id: "Halo, ini Ali! Aku sedang menyeberangi batu loncatan di Pangkalan Bulan menuju roketku.",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "mist",
      say: {
        en: `I'm standing on stone ${word("en", start)}, but thick mist covers the stones on both sides!`,
        id: `Aku berdiri di batu ${word("id", start)}, tapi kabut tebal menutupi batu di kanan dan kiriku!`,
      },
      min: 4.5,
      sfx: [{ at: 0.5, kind: "whoosh" }, { at: 1.4, kind: "thud" }],
    },
    {
      id: "way",
      say: {
        en: "Stepping stones count in order. One step back gives one less. One step forward gives one more!",
        id: "Batu loncatan tersusun berurutan. Mundur satu langkah jadi satu kurangnya. Maju satu langkah jadi satu lebihnya!",
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "idea" }, { at: 2.2, kind: "pop", step: 1 }, { at: 4.1, kind: "pop", step: 3 }],
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: `Before I move, take a guess! What number is one step back from ${word("en", start)} — one less than ${word("en", start)}?`,
        id: `Sebelum aku melangkah, coba tebak! Angka berapa yang satu langkah mundur dari ${word("id", start)} — satu kurangnya dari ${word("id", start)}?`,
      },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "checkBack",
      say: {
        en: "Great guess! Let's hop and clear the mist to check.",
        id: "Tebakan hebat! Ayo melompat dan bersihkan kabutnya untuk membuktikan.",
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "hopBack",
      turn: true,
      say: {
        en: `Your turn to move me! Take one step back from ${word("en", start)}.`,
        id: `Giliranmu menggerakkanku! Mundur satu langkah dari ${word("id", start)}.`,
      },
    },
    {
      id: "foundLess",
      say: {
        en: `${Word("en", less)}! One step back from ${word("en", start)} is ${word("en", less)}. ${Word("en", less)} is one less than ${word("en", start)}!`,
        id: `${Word("id", less)}! Satu langkah mundur dari ${word("id", start)} adalah ${word("id", less)}. ${Word("id", less)} adalah satu kurangnya dari ${word("id", start)}!`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "hopMore",
      turn: true,
      say: {
        en: `Now I'm back on ${word("en", start)}. Take one step forward to find one more than ${word("en", start)}!`,
        id: `Sekarang aku kembali di ${word("id", start)}. Maju satu langkah untuk mencari satu lebihnya dari ${word("id", start)}!`,
      },
      sfx: [{ at: 0.15, kind: "pop" }],
    },
    {
      id: "foundMore",
      say: {
        en: `${Word("en", more)}! One step forward from ${word("en", start)} is ${word("en", more)}. ${Word("en", more)} is one more than ${word("en", start)}!`,
        id: `${Word("id", more)}! Satu langkah maju dari ${word("id", start)} adalah ${word("id", more)}. ${Word("id", more)} adalah satu lebihnya dari ${word("id", start)}!`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "pair",
      say: {
        en: `Look at our path: ${word("en", less)}, ${word("en", start)}, ${word("en", more)}. One less is on the left, one more is on the right!`,
        id: `Lihat jalannya: ${word("id", less)}, ${word("id", start)}, ${word("id", more)}. Satu kurangnya di kiri, satu lebihnya di kanan!`,
      },
      min: 5.2,
      sfx: [{ at: 0.5, kind: "pop", step: 1 }, { at: 1.2, kind: "pop", step: 2 }, { at: 1.9, kind: "pop", step: 3 }],
    },
    {
      id: "ridge",
      say: {
        en: `Almost at the rocket! Now I'm on stone ${word("en", alone)}, and mist hides both neighbors again.`,
        id: `Hampir sampai di roket! Sekarang aku di batu ${word("id", alone)}, dan kabut menutupi kedua batu di sampingku lagi.`,
      },
      min: 4.6,
      sfx: [{ at: 0.2, kind: "whoosh" }, { at: 1.6, kind: "thud" }],
    },
    {
      id: "aloneLess",
      turn: true,
      say: {
        en: `This one is all yours! What number is one less than ${word("en", alone)}?`,
        id: `Yang ini tugasmu sendiri! Bilangan berapa yang satu kurangnya dari ${word("id", alone)}?`,
      },
    },
    {
      id: "gotAloneLess",
      say: {
        en: `Yes, ${word("en", aloneLess)}! One step back from ${word("en", alone)} is ${word("en", aloneLess)}.`,
        id: `Benar, ${word("id", aloneLess)}! Satu langkah mundur dari ${word("id", alone)} adalah ${word("id", aloneLess)}.`,
      },
      min: 3.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "aloneMore",
      turn: true,
      say: {
        en: `Now what number is one more than ${word("en", alone)}?`,
        id: `Sekarang bilangan berapa yang satu lebihnya dari ${word("id", alone)}?`,
      },
    },
    {
      id: "gotAloneMore",
      say: {
        en: `${Word("en", aloneMore)}! ${Word("en", aloneLess)}, ${word("en", alone)}, ${word("en", aloneMore)} — the whole path to the rocket is clear!`,
        id: `${Word("id", aloneMore)}! ${Word("id", aloneLess)}, ${word("id", alone)}, ${word("id", aloneMore)} — seluruh jalan menuju roket sudah terbuka!`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: "Remember: one less is one step back, and one more is one step forward!",
        id: "Ingat ya: satu kurangnya itu mundur satu langkah, dan satu lebihnya itu maju satu langkah!",
      },
      min: 5.0,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You meet one less and one more every day: yesterday and tomorrow on a calendar, or the house right next door!",
        id: "Kamu menemui satu kurangnya dan satu lebihnya setiap hari: tanggal kemarin dan besok di kalender, atau rumah tepat di sebelah!",
      },
      min: 5.6,
      sfx: [{ at: 0.4, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Now you can find one more and one less anywhere! Try some more by yourself. Bye!",
        id: "Sekarang kamu bisa mencari satu lebihnya dan satu kurangnya di mana saja! Coba lagi sendiri, ya. Dadah!",
      },
      min: 4.8,
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const LOOK_DOWN = { x: 0, y: 1 };
const LOOK_LEFT = { x: -1, y: 0.5 };
const LOOK_RIGHT = { x: 1, y: 0.5 };
const LOOK_UP = { x: 0.4, y: -1 };

const POSES: Record<string, AliPose> = {
  mist: { left: 120, right: 120, mood: "puzzled", look: LOOK_DOWN },
  way: { right: 140, look: LOOK_UP },
  guess: { left: 130, mood: "puzzled", look: LOOK_LEFT },
  checkBack: { left: 145, right: 145, mood: "wow", look: LOOK_LEFT },
  hopBack: { left: 110, look: LOOK_LEFT },
  foundLess: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  hopMore: { right: 110, look: LOOK_RIGHT },
  foundMore: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  pair: { left: 120, right: 120, mood: "wow", look: LOOK_DOWN },
  ridge: { left: 120, right: 120, mood: "puzzled", look: LOOK_DOWN },
  aloneLess: { left: 130, mood: "puzzled", look: LOOK_LEFT },
  gotAloneLess: { left: 150, right: 150, mood: "wow", look: LOOK_LEFT },
  aloneMore: { right: 130, mood: "puzzled", look: LOOK_RIGHT },
  gotAloneMore: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[] };
type HopState = { run?: number; from: number; to: number; at: number; wrongDir?: "back" | "forward" };
const NO_TRIES: Tries = { wrong: [] };
const NO_HOP: HopState = { from: 0, to: 0, at: -9 };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Five neighbor buttons in a single row so every touch target stays at least 48x48 px. */
function FiveButtons({ options, wrong, onAnswer }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  return (
    <div className="mx-auto grid max-w-xl grid-cols-5 gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1">
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onAnswer(value)}
            className={`min-h-12 min-w-12 rounded-2xl text-2xl font-extrabold ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4" : "bg-[#FDE68A] text-[#111827] hover:bg-white"}`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

/** Directional step controls for hands-on hopping on the stepping stones. */
function StepControls({ onStep }: { onStep: (dir: "back" | "forward") => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-lg grid-cols-2 gap-3 px-3 pb-3 short:pb-2">
      <button
        type="button"
        onClick={() => onStep("back")}
        className={`inline-flex min-h-14 min-w-12 items-center justify-center gap-1.5 rounded-2xl bg-[#FB923C] px-3 text-base font-extrabold text-[#0B1026] hover:bg-[#FDBA74] sm:text-lg short:min-h-12 ${FOCUS}`}
      >
        <ArrowLeft className="h-5 w-5 shrink-0 stroke-[3]" aria-hidden="true" />
        {t("movie.steppingStones.stepBack")}
      </button>
      <button
        type="button"
        onClick={() => onStep("forward")}
        className={`inline-flex min-h-14 min-w-12 items-center justify-center gap-1.5 rounded-2xl bg-[#34D399] px-3 text-base font-extrabold text-[#0B1026] hover:bg-[#6EE7B7] sm:text-lg short:min-h-12 ${FOCUS}`}
      >
        {t("movie.steppingStones.stepForward")}
        <ArrowRight className="h-5 w-5 shrink-0 stroke-[3]" aria-hidden="true" />
      </button>
    </div>
  );
}

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [guessing, setGuessing] = useState(NO_TRIES);
  const [backHop, setBackHop] = useState(NO_HOP);
  const [moreHop, setMoreHop] = useState(NO_HOP);
  const [aloneLessState, setAloneLessState] = useState(NO_TRIES);
  const [aloneMoreState, setAloneMoreState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { start, guessOptions, alone } = numbers;
  const after = (id: string) => at(id) >= 0;
  const pop = (k: number) => (calm ? 1 : backOut(k));
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = <T extends { run?: number }>(state: T, id: string, none: T) => (state.run === runs[id] ? state : none);
  const guess = mine(guessing, "guess", NO_TRIES);
  const hoppedBack = mine(backHop, "hopBack", NO_HOP);
  const hoppedMore = mine(moreHop, "hopMore", NO_HOP);
  const ownLess = mine(aloneLessState, "aloneLess", NO_TRIES);
  const ownMore = mine(aloneMoreState, "aloneMore", NO_TRIES);

  const miss = (id: string, tries: Tries, set: (next: Tries) => void, value: number, hint: string) => {
    sfx("oops");
    react(hint);
    set({ run: runs[id], wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value] });
  };

  // --- Challenge 1: predict 1 less --------------------------------------------
  const answerGuess = (value: number) => {
    if (value === start - 1) {
      solve();
      return;
    }
    const hint =
      value === start + 1
        ? t("movie.steppingStones.wrongWayMore", { value, start })
        : t("movie.steppingStones.twoBack", { value, start });
    miss("guess", guess, setGuessing, value, hint);
  };

  // --- Challenge 2a & 2b: hands-on hop back then hop forward ------------------
  const handleHop = (dir: "back" | "forward") => {
    if (turn === "hopBack") {
      if (dir === "back") {
        setBackHop({ run: runs.hopBack, from: 0, to: -1, at: wall });
        sfx("pop", 2);
        solve();
      } else {
        setBackHop({ run: runs.hopBack, from: 0, to: 0, at: wall, wrongDir: "forward" });
        sfx("oops");
        react(t("movie.steppingStones.hopWrongForward"));
      }
      return;
    }
    if (turn === "hopMore") {
      if (dir === "forward") {
        setMoreHop({ run: runs.hopMore, from: 0, to: 1, at: wall });
        sfx("pop", 4);
        solve();
      } else {
        setMoreHop({ run: runs.hopMore, from: 0, to: 0, at: wall, wrongDir: "back" });
        sfx("oops");
        react(t("movie.steppingStones.hopWrongBack"));
      }
    }
  };

  // --- Challenge 3a & 3b: alone with new numbers (1 less, then 1 more) --------
  const aloneOptions = [alone - 2, alone - 1, alone, alone + 1, alone + 2] as const;

  const answerAloneLess = (value: number) => {
    if (value === alone - 1) {
      solve();
      return;
    }
    const hint =
      value === alone + 1
        ? t("movie.steppingStones.aloneWrongMore", { value, start: alone })
        : value === alone
          ? t("movie.steppingStones.sameStoneLess", { start: alone })
          : value < alone - 1
            ? t("movie.steppingStones.tooFarLess", { value, start: alone })
            : t("movie.steppingStones.tooFarMoreForLess", { value, start: alone });
    miss("aloneLess", ownLess, setAloneLessState, value, hint);
  };

  const answerAloneMore = (value: number) => {
    if (value === alone + 1) {
      solve();
      return;
    }
    const hint =
      value === alone - 1
        ? t("movie.steppingStones.aloneWrongLess", { value, start: alone })
        : value === alone
          ? t("movie.steppingStones.sameStoneMore", { start: alone })
          : value > alone + 1
            ? t("movie.steppingStones.tooFarMore", { value, start: alone })
            : t("movie.steppingStones.tooFarLessForMore", { value, start: alone });
    miss("aloneMore", ownMore, setAloneMoreState, value, hint);
  };

  // --- Which track is on screen: valley (start) or upper ridge (alone) --------
  const onRidge = after("ridge");
  const swap = calm ? (onRidge ? 1 : 0) : easeInOut(since("ridge", 0.05, 0.9));
  const center = onRidge ? alone : start;

  // Which stones have cleared their mist (never before the learner solves!)
  const valleyLeftClear = after("foundLess");
  const valleyRightClear = after("foundMore");
  const ridgeLeftClear = after("gotAloneLess");
  const ridgeRightClear = after("gotAloneMore");

  const leftRevealed = onRidge ? ridgeLeftClear : valleyLeftClear;
  const rightRevealed = onRidge ? ridgeRightClear : valleyRightClear;
  const leftMist = leftRevealed
    ? calm
      ? 0
      : 1 - since(onRidge ? "gotAloneLess" : "foundLess", 0, 0.45)
    : onRidge
      ? calm
        ? 1
        : since("ridge", 0.3, 0.5)
      : after("mist")
        ? calm
          ? 1
          : since("mist", 0.4, 0.6)
        : 0;
  const rightMist = rightRevealed
    ? calm
      ? 0
      : 1 - since(onRidge ? "gotAloneMore" : "foundMore", 0, 0.45)
    : onRidge
      ? calm
        ? 1
        : since("ridge", 0.45, 0.5)
      : after("mist")
        ? calm
          ? 1
          : since("mist", 0.6, 0.6)
        : 0;

  // --- Where Ali stands on the stepping stones --------------------------------
  const aliOffset = (() => {
    if (onRidge) {
      if (after("gotAloneMore")) return 1;
      if (after("gotAloneLess") && !after("aloneMore")) return -1;
      return 0;
    }
    if (after("pair")) return 0;
    if (after("foundMore")) {
      const k = calm ? 1 : easeInOut(clamp01((wall - hoppedMore.at) / 0.45));
      return hoppedMore.to === 1 ? lerp(0, 1, k) : 1;
    }
    if (after("hopMore")) {
      const k = calm ? 1 : easeInOut(since("hopMore", 0, 0.45));
      return lerp(-1, 0, k);
    }
    if (after("foundLess")) {
      const k = calm ? 1 : easeInOut(clamp01((wall - hoppedBack.at) / 0.45));
      return hoppedBack.to === -1 ? lerp(0, -1, k) : -1;
    }
    return 0;
  })();

  // Small bounce when hopping in the wrong direction (skipped when calm)
  const wrongBounce = (() => {
    if (calm) return 0;
    const h = turn === "hopBack" ? hoppedBack : turn === "hopMore" ? hoppedMore : NO_HOP;
    if (!h.wrongDir) return 0;
    const k = clamp01((wall - h.at) / 0.45);
    if (k >= 1) return 0;
    return (h.wrongDir === "forward" ? 1 : -1) * Math.sin(k * Math.PI) * 28;
  })();

  const hopArcY = (() => {
    if (calm) return 0;
    if (now === "foundLess" && hoppedBack.to === -1) {
      const k = clamp01((wall - hoppedBack.at) / 0.45);
      return Math.sin(k * Math.PI) * 42;
    }
    if (now === "hopMore") {
      const k = since("hopMore", 0, 0.45);
      return Math.sin(k * Math.PI) * 38;
    }
    if (now === "foundMore" && hoppedMore.to === 1) {
      const k = clamp01((wall - hoppedMore.at) / 0.45);
      return Math.sin(k * Math.PI) * 42;
    }
    return 0;
  })();

  const jump = Math.min(18, hop("foundLess", 2) + hop("foundMore", 2) + hop("gotAloneLess", 2) + hop("gotAloneMore", 2) + hop("bye", 2));
  const walkIn = calm ? 1 : easeInOut(since("hello", 0, 0.9));
  const aliX = stoneX(aliOffset) + wrongBounce - (1 - walkIn) * 180;
  const aliY = STONE_Y - 22 - hopArcY - jump;

  const basePose = POSES[now] ?? {};
  const waving = now === "hello" || now === "bye" ? { ...basePose, right: 145 + (calm ? 0 : Math.sin(wall * 9) * 22) } : basePose;

  // Warm-up model timing during "way"
  const warmupPhase = at("way") >= 4.0 ? "both" : at("way") >= 2.1 ? "back" : "base";
  const showWarmup = now === "way" || now === "recap";

  const showValleyArcs = !onRidge && (after("foundLess") || after("foundMore"));
  const showRidgeArcs = onRidge && (after("gotAloneLess") || after("gotAloneMore"));

  const rocketX = X(356);
  const rocketScale = 0.46;

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 64, y: 52, scale: 0.72 }}>
      {/* Rocket waiting in the distance on the right; closer on the upper ridge */}
      <g transform={`translate(${rocketX} ${onRidge ? 276 : 262}) scale(${onRidge ? rocketScale * 1.15 : rocketScale})`} opacity={onRidge ? 0.95 : 0.75}>
        <Rocket flame={now === "bye" ? 0.7 : 0} wall={calm ? 0 : wall} screen={after("gotAloneMore") ? "GO!" : "?"} />
      </g>

      {/* Stepping stone path */}
      <g transform={`translate(${!calm && now === "ridge" ? (1 - swap) * 80 : 0} 0)`}>
        <StonePath ridge={onRidge} />

        {/* Left stone (1 less) */}
        <g data-testid="stone-left" transform={`translate(${stoneX(-1)} ${STONE_Y})`}>
          {turn === "hopBack" || turn === "hopMore" ? (
            <SceneButton label={t("movie.steppingStones.leftStone")} onPress={() => handleHop("back")}>
              <rect x="-46" y="-34" width="92" height="72" fill="transparent" />
              <SteppingStone value={center - 1} revealed={leftRevealed} active={Math.round(aliOffset) === -1} highlight={leftRevealed} mistFade={leftMist} wall={calm ? 0 : wall} />
            </SceneButton>
          ) : (
            <SteppingStone value={center - 1} revealed={leftRevealed} active={Math.round(aliOffset) === -1} highlight={leftRevealed} mistFade={leftMist} wall={calm ? 0 : wall} />
          )}
        </g>

        {/* Center stone (current start number) */}
        <g data-testid="stone-center" transform={`translate(${stoneX(0)} ${STONE_Y})`}>
          <SteppingStone value={center} revealed={true} active={Math.round(aliOffset) === 0} mistFade={0} wall={0} />
        </g>

        {/* Right stone (1 more) */}
        <g data-testid="stone-right" transform={`translate(${stoneX(1)} ${STONE_Y})`}>
          {turn === "hopBack" || turn === "hopMore" ? (
            <SceneButton label={t("movie.steppingStones.rightStone")} onPress={() => handleHop("forward")}>
              <rect x="-46" y="-34" width="92" height="72" fill="transparent" />
              <SteppingStone value={center + 1} revealed={rightRevealed} active={Math.round(aliOffset) === 1} highlight={rightRevealed} mistFade={rightMist} wall={calm ? 0 : wall} />
            </SceneButton>
          ) : (
            <SteppingStone value={center + 1} revealed={rightRevealed} active={Math.round(aliOffset) === 1} highlight={rightRevealed} mistFade={rightMist} wall={calm ? 0 : wall} />
          )}
        </g>

        {/* Direction arcs once cleared */}
        {(showValleyArcs && valleyLeftClear) || (showRidgeArcs && ridgeLeftClear) ? (
          <StepArc direction="back" label="−1" scale={pop(since(onRidge ? "gotAloneLess" : "foundLess", 0.2, 0.4))} />
        ) : null}
        {(showValleyArcs && valleyRightClear) || (showRidgeArcs && ridgeRightClear) ? (
          <StepArc direction="forward" label="+1" scale={pop(since(onRidge ? "gotAloneMore" : "foundMore", 0.2, 0.4))} />
        ) : null}

        {/* Gentle hand hint if learner waits on hands-on hop */}
        {turn === "hopBack" && at("hopBack") > 2 ? (
          <HintHand x={stoneX(-1)} y={STONE_Y + 6} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
        ) : null}
        {turn === "hopMore" && at("hopMore") > 2 ? (
          <HintHand x={stoneX(1)} y={STONE_Y + 6} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
        ) : null}
      </g>

      {/* Ali standing on the stepping stones */}
      <g data-testid="ali-on-stone" transform={`translate(${aliX} ${aliY}) scale(0.74)`}>
        <Ali pose={waving} wall={calm ? 0 : wall} talking={talking} calm={calm} />
        {now === "guess" || now === "aloneLess" || now === "aloneMore" ? <PuzzledMarks e={calm ? 9 : at(now)} wall={calm ? 0 : wall} /> : null}
      </g>

      {/* Teaching boards in the sky */}
      {showWarmup ? (
        <SkyBoard opacity={show(since(now, 0, 0.35))}>
          <WarmupModel phase={now === "recap" ? "both" : warmupPhase} />
        </SkyBoard>
      ) : null}
      {now === "real" ? (
        <SkyBoard opacity={show(since("real", 0, 0.35))}>
          <RealNeighbors />
        </SkyBoard>
      ) : null}

      {/* Big celebratory label when a pair is completed */}
      {now === "pair" ? (
        <BigText x={200} y={84} size={44 * pop(since("pair", 0.3, 0.4))} color="#FBBF24">
          {start - 1} · {start} · {start + 1}
        </BigText>
      ) : null}

      <LiftoffSmoke e={calm ? 0 : now === "bye" ? at("bye") : 0} x={rocketX} y={276} size={0.5} />
      <Confetti e={calm ? 0 : at("foundLess")} x={stoneX(-1)} y={STONE_Y - 40} />
      <Confetti e={calm ? 0 : at("foundMore")} x={stoneX(1)} y={STONE_Y - 40} />
      <Confetti e={calm ? 0 : at("gotAloneMore")} x={200} y={240} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <NumberButtons options={guessOptions} wrong={guess.wrong} onAnswer={answerGuess} />
            ) : turn === "hopBack" || turn === "hopMore" ? (
              <StepControls onStep={handleHop} />
            ) : turn === "aloneLess" ? (
              <FiveButtons options={aloneOptions} wrong={ownLess.wrong} onAnswer={answerAloneLess} />
            ) : (
              <FiveButtons options={aloneOptions} wrong={ownMore.wrong} onAnswer={answerAloneMore} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = STONE_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "mist", at: 2 } };
});

export const STEPPING_STONES_MOVIE: LessonMovie = { ...firstPlay!, replays };
