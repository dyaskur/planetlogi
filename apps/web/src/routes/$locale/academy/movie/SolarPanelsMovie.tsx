import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { easeInOut, type MovieCue } from "./timeline";
import {
  ColumnSumCard,
  DECK_Y,
  DontMixCard,
  PlaceValueMat,
  RoofQueueTray,
  SkyBoard,
  SolarDeck,
  SolarRooftop,
} from "./solarPanelsArt";

type Numbers = {
  /** First rooftop solar panel count (two-digit, no regrouping with firstB). */
  firstA: number;
  /** Second rooftop solar panel count (two-digit, no regrouping with firstA). */
  firstB: number;
  /** Correct sum of firstA + firstB. */
  firstSum: number;
  /** Mistake: cross-adding tens with ones ((aT + bO) * 10 + (aO + bT)). */
  firstCross: number;
  /** Mistake: treating every ten-strip as 1 (aT + aO + bT + bO). */
  firstAllOnes: number;
  /** Prediction options for Challenge 1; right answer position varies across replays. */
  predictOptions: readonly [number, number, number];
  /** Independent challenge addends (no regrouping). */
  aloneA: number;
  aloneB: number;
  aloneSum: number;
  /** Mistake: cross-adding tens with ones for Challenge 3. */
  aloneCross: number;
  /** Mistake: swapping tens and ones digits of aloneSum. */
  aloneSwapped: number;
  /** Options for Challenge 3; right answer position varies across replays. */
  aloneOptions: readonly [number, number, number];
};

/** Fixed tested sets for first play and "Watch again". Every set avoids regrouping and never rewards mixing tens with ones. */
export const PANEL_NUMBERS: readonly Numbers[] = [
  {
    firstA: 34,
    firstB: 25,
    firstSum: 59,
    firstCross: 86,
    firstAllOnes: 14,
    predictOptions: [86, 59, 14],
    aloneA: 23,
    aloneB: 45,
    aloneSum: 68,
    aloneCross: 77,
    aloneSwapped: 86,
    aloneOptions: [77, 86, 68],
  },
  {
    firstA: 42,
    firstB: 23,
    firstSum: 65,
    firstCross: 74,
    firstAllOnes: 11,
    predictOptions: [65, 74, 11],
    aloneA: 31,
    aloneB: 54,
    aloneSum: 85,
    aloneCross: 76,
    aloneSwapped: 58,
    aloneOptions: [76, 85, 58],
  },
  {
    firstA: 52,
    firstB: 24,
    firstSum: 76,
    firstCross: 94,
    firstAllOnes: 13,
    predictOptions: [13, 94, 76],
    aloneA: 32,
    aloneB: 15,
    aloneSum: 47,
    aloneCross: 83,
    aloneSwapped: 74,
    aloneOptions: [47, 83, 74],
  },
];

const splitDigits = (n: number) => ({ t: Math.floor(n / 10), o: n % 10 });

const buildCues = (numbers: Numbers, again: boolean): MovieCue[] => {
  const { firstA, firstB, firstSum, aloneA, aloneB, aloneSum } = numbers;
  const a = splitDigits(firstA);
  const b = splitDigits(firstB);
  const sum = splitDigits(firstSum);
  const c = splitDigits(aloneA);
  const d = splitDigits(aloneB);
  const alone = splitDigits(aloneSum);

  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Two more rocket rooftops on Terra Pebble need their solar panels counted!",
            id: "Halo lagi, ini Ali! Dua atap hanggar roket lainnya di Planet Kerikil perlu dihitung panel suryanya!",
          }
        : {
            en: "Hi, it's Ali! Our rocket hangar on Terra Pebble has solar panels on two rooftops, and they need cleaning!",
            id: "Halo, ini Ali! Hanggar roket kita di Planet Kerikil punya panel surya di dua atap, dan semuanya perlu dibersihkan!",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "problem",
      say: {
        en: `Roof one has ${firstA} panels and roof two has ${firstB}. I need the total to order enough cleaning cloths!`,
        id: `Atap satu berisi ${firstA} panel dan atap dua berisi ${firstB} panel. Aku butuh jumlah seluruhnya untuk memesan kain pembersih!`,
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "splitA",
      say: {
        en: `Look at ${firstA}. It is ${word("en", a.t)} ten-panel strips and ${word("en", a.o)} single panels — ${a.t * 10} and ${a.o}!`,
        id: `Lihat angka ${firstA}. Ada ${word("id", a.t)} batang puluhan dan ${word("id", a.o)} panel satuan — ${a.t * 10} dan ${a.o}!`,
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop", step: 1 }, { at: 2.4, kind: "pop", step: 3 }],
    },
    {
      id: "splitB",
      say: {
        en: `And ${firstB} is ${word("en", b.t)} ten-panel strips and ${word("en", b.o)} single panels — ${b.t * 10} and ${b.o}!`,
        id: `Lalu ${firstB} adalah ${word("id", b.t)} batang puluhan dan ${word("id", b.o)} panel satuan — ${b.t * 10} dan ${b.o}!`,
      },
      min: 5.2,
      sfx: [{ at: 0.3, kind: "pop", step: 2 }, { at: 2.4, kind: "pop", step: 4 }],
    },
    {
      id: "careful",
      say: {
        en: "Careful — never add tens to ones! A ten-strip holds ten panels, not one. Keep tens with tens and ones with ones!",
        id: "Hati-hati — jangan campur puluhan dengan satuan! Satu batang puluhan berisi sepuluh panel, bukan satu. Gabungkan puluhan dengan puluhan, dan satuan dengan satuan!",
      },
      min: 6.4,
      sfx: [{ at: 0.3, kind: "oops" }, { at: 3.2, kind: "idea" }],
    },
    {
      id: "predict",
      turn: true,
      say: {
        en: `Before we stack them, predict the total! ${firstA} panels plus ${firstB} panels — how many in all?`,
        id: `Sebelum kita susun, coba tebak jumlahnya! ${firstA} panel tambah ${firstB} panel — berapa semuanya?`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "predicted",
      say: {
        en: `Great prediction — ${firstSum}! Now let's stack the strips and single panels on our place-value mat to check.`,
        id: `Tebakan hebat — ${firstSum}! Sekarang ayo susun batang puluhan dan panel satuan di papan nilai tempat untuk membuktikan.`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "stack",
      turn: true,
      say: {
        en: `Your turn! Roof one's ${firstA} panels are on the mat. Stack roof two's ${word("en", b.t)} ten-strips first — pick the right column!`,
        id: `Giliranmu! ${firstA} panel atap satu sudah di papan. Susun ${word("id", b.t)} batang puluhan atap dua dulu — pilih kolom yang tepat!`,
      },
    },
    {
      id: "stacked",
      say: {
        en: `${Word("en", a.t)} tens plus ${word("en", b.t)} tens make ${word("en", sum.t)} tens, and ${word("en", a.o)} ones plus ${word("en", b.o)} ones make ${word("en", sum.o)} ones. Together, ${firstSum} panels!`,
        id: `${Word("id", a.t)} puluhan tambah ${word("id", b.t)} puluhan jadi ${word("id", sum.t)} puluhan, dan ${word("id", a.o)} satuan tambah ${word("id", b.o)} satuan jadi ${word("id", sum.o)} satuan. Semuanya ${firstSum} panel!`,
      },
      min: 6.4,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "aloneIntro",
      say: {
        en: `One more solar station needs cloths! Roof one has ${aloneA} panels and roof two has ${aloneB}.`,
        id: `Satu stasiun surya lagi butuh kain pembersih! Atap satu punya ${aloneA} panel dan atap dua punya ${aloneB} panel.`,
      },
      min: 4.8,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: {
        en: `All yours! Add tens with tens and ones with ones. What is ${aloneA} plus ${aloneB}?`,
        id: `Tugasmu sendiri! Jumlahkan puluhan dengan puluhan dan satuan dengan satuan. Berapa ${aloneA} tambah ${aloneB}?`,
      },
    },
    {
      id: "aloneSolved",
      say: {
        en: `Spot on — ${aloneSum}! ${Word("en", c.t)} tens plus ${word("en", d.t)} tens is ${word("en", alone.t)} tens, and ${word("en", c.o)} ones plus ${word("en", d.o)} ones is ${word("en", alone.o)} ones!`,
        id: `Tepat sekali — ${aloneSum}! ${Word("id", c.t)} puluhan tambah ${word("id", d.t)} puluhan jadi ${word("id", alone.t)} puluhan, dan ${word("id", c.o)} satuan tambah ${word("id", d.o)} satuan jadi ${word("id", alone.o)} satuan!`,
      },
      min: 5.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: "Remember the rule: to add two-digit numbers, add tens with tens and ones with ones!",
        id: "Ingat aturannya: saat menjumlahkan bilangan dua angka, jumlahkan puluhan dengan puluhan dan satuan dengan satuan!",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You use this in real life too! Thirty-two crayons plus twenty-six crayons: add the packs of ten first, then the loose crayons — fifty-eight!",
        id: "Kamu memakainya di dunia nyata juga! Tiga puluh dua krayon tambah dua puluh enam krayon: jumlahkan ikatan sepuluhnya dulu, lalu satuannya — lima puluh delapan!",
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Every rooftop is ready for cleaning! Now try adding two-digit numbers on your own. Bye!",
        id: "Semua atap siap dibersihkan! Sekarang coba jumlahkan bilangan dua angka sendiri, ya. Dadah!",
      },
      min: 4.8,
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const LOOK_RIGHT = { x: 1, y: 0.3 };
const LOOK_UP = { x: 0.6, y: -0.7 };

const POSES: Record<string, AliPose> = {
  problem: { left: 120, right: 120, mood: "puzzled", look: LOOK_RIGHT },
  splitA: { right: 135, look: LOOK_RIGHT },
  splitB: { right: 135, look: LOOK_RIGHT },
  careful: { left: 125, right: 125, mood: "puzzled", look: LOOK_UP },
  predict: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  predicted: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  stack: { right: 135, look: LOOK_RIGHT },
  stacked: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  aloneIntro: { right: 135, look: LOOK_RIGHT },
  alone: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  aloneSolved: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[] };
type StackState = {
  run?: number;
  tens: number;
  ones: number;
  mismatch: "tens" | "ones" | null;
};

const NO_TRIES: Tries = { wrong: [] };
const NO_STACK: StackState = { tens: 0, ones: 0, mismatch: null };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Three accessible number choice buttons in one row (all >= 48x48 px). */
function ThreeChoices({
  options,
  wrong,
  onPick,
}: {
  options: readonly number[];
  wrong: number[];
  onPick: (value: number) => void;
}) {
  return (
    <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 px-3 pb-3 short:pb-2">
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onPick(value)}
            className={`min-h-12 min-w-12 rounded-2xl text-2xl font-extrabold ${FOCUS} ${
              off
                ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4"
                : "bg-[#FDE68A] text-[#111827] hover:bg-white"
            }`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

function Scene({
  version: { numbers, cues },
  at,
  wall,
  view,
  calm,
  talking,
  turn,
  runs,
  solve,
  sfx,
  react,
  speak,
  controls,
}: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [predictState, setPredictState] = useState(NO_TRIES);
  const [stackState, setStackState] = useState(NO_STACK);
  const [aloneState, setAloneState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const {
    firstA,
    firstB,
    firstSum,
    firstCross,
    firstAllOnes,
    predictOptions,
    aloneA,
    aloneB,
    aloneSum,
    aloneCross,
    aloneSwapped,
    aloneOptions,
  } = numbers;
  const a = splitDigits(firstA);
  const b = splitDigits(firstB);
  const c = splitDigits(aloneA);
  const d = splitDigits(aloneB);
  const aloneDigits = splitDigits(aloneSum);

  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const predictTries = predictState.run === runs.predict ? predictState : NO_TRIES;
  const stack = stackState.run === runs.stack ? stackState : NO_STACK;
  const aloneTries = aloneState.run === runs.alone ? aloneState : NO_TRIES;

  // --- Challenge 1: predict firstA + firstB ---------------------------------
  const pickPredict = (value: number) => {
    if (turn !== "predict") return;
    if (value === firstSum) {
      solve();
      return;
    }
    const hint =
      value === firstCross
        ? t("movie.solarPanels.crossMistake", { picked: value, aT: a.t, bT: b.t, aO: a.o, bO: b.o })
        : value === firstAllOnes
          ? t("movie.solarPanels.allOnesMistake", { picked: value, aT: a.t, bT: b.t, aO: a.o, bO: b.o })
          : t("movie.solarPanels.columnHint", { aT: a.t, bT: b.t, aO: a.o, bO: b.o });
    sfx("oops");
    react(hint);
    setPredictState({
      run: runs.predict,
      wrong: predictTries.wrong.includes(value) ? predictTries.wrong : [...predictTries.wrong, value],
    });
  };

  // --- Challenge 2: hands-on stack Roof B's tens then ones on the mat -------
  const needTens = stack.tens < b.t;
  const placeInColumn = (column: "tens" | "ones") => {
    if (turn !== "stack") return;
    if (needTens) {
      if (column === "ones") {
        sfx("oops");
        react(t("movie.solarPanels.tensIntoOnesMistake"));
        setStackState({ run: runs.stack, tens: stack.tens, ones: stack.ones, mismatch: "ones" });
        return;
      }
      const nextTens = stack.tens + 1;
      setStackState({ run: runs.stack, tens: nextTens, ones: stack.ones, mismatch: null });
      sfx("pop", nextTens);
      if (nextTens >= b.t) {
        react(
          t("movie.solarPanels.tensStacked", { aT: a.t, bT: b.t, sumT: a.t + b.t }),
          t("movie.solarPanels.nowStackOnes", { bO: b.o })
        );
      } else {
        speak(t("movie.solarPanels.speakTens", { count: a.t + nextTens }));
      }
      return;
    }

    if (column === "tens") {
      sfx("oops");
      react(t("movie.solarPanels.onesIntoTensMistake"));
      setStackState({ run: runs.stack, tens: stack.tens, ones: stack.ones, mismatch: "tens" });
      return;
    }
    const nextOnes = stack.ones + 1;
    setStackState({ run: runs.stack, tens: stack.tens, ones: nextOnes, mismatch: null });
    sfx("pop", nextOnes + 3);
    if (nextOnes >= b.o) {
      solve();
    } else {
      speak(t("movie.solarPanels.speakOnes", { count: a.o + nextOnes }));
    }
  };

  // --- Challenge 3: independent two-digit addition --------------------------
  const pickAlone = (value: number) => {
    if (turn !== "alone") return;
    if (value === aloneSum) {
      solve();
      return;
    }
    const hint =
      value === aloneCross
        ? t("movie.solarPanels.crossMistake", { picked: value, aT: c.t, bT: d.t, aO: c.o, bO: d.o })
        : value === aloneSwapped
          ? t("movie.solarPanels.swappedMistake", { picked: value, sumT: aloneDigits.t, sumO: aloneDigits.o })
          : t("movie.solarPanels.columnHint", { aT: c.t, bT: d.t, aO: c.o, bO: d.o });
    sfx("oops");
    react(hint);
    setAloneState({
      run: runs.alone,
      wrong: aloneTries.wrong.includes(value) ? aloneTries.wrong : [...aloneTries.wrong, value],
    });
  };

  // Visual stage selection
  const onSecondPair = after("aloneIntro") && !after("recap");
  const showRooftops =
    !after("stack") || (onSecondPair && !after("aloneSolved"));
  const showMat =
    (after("stack") && !after("aloneIntro")) ||
    after("aloneSolved");

  const splitProgressA = after("splitA") ? (calm ? 1 : easeInOut(since("splitA", 0, 0.7))) : 0;
  const splitProgressB = after("splitB") ? (calm ? 1 : easeInOut(since("splitB", 0, 0.7))) : 0;

  // Values displayed on the Place-Value Mat
  const matIsSecond = onSecondPair && after("aloneSolved");
  const matIsReal = now === "real";
  const matTensA = matIsReal ? 3 : matIsSecond ? c.t : a.t;
  const matOnesA = matIsReal ? 2 : matIsSecond ? c.o : a.o;
  const matTensB = matIsReal
    ? 2
    : matIsSecond
      ? d.t
      : after("stacked")
        ? b.t
        : stack.tens;
  const matOnesB = matIsReal
    ? 6
    : matIsSecond
      ? d.o
      : after("stacked")
        ? b.o
        : stack.ones;

  const celebrate = hop("predicted", 1) + hop("stacked", 2) + hop("aloneSolved", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt =
    now === "problem"
      ? at("problem")
      : now === "careful"
        ? at("careful")
        : now === "predict"
          ? at("predict")
          : now === "alone"
            ? at("alone")
            : -1;

  const mainCx = X(254);
  const boardY = 18;
  const tensShort = t("movie.solarPanels.tensShort");
  const onesShort = t("movie.solarPanels.onesShort");
  const tensHeader = t("movie.solarPanels.tensHeader");
  const onesHeader = t("movie.solarPanels.onesHeader");

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 362, y: 42, scale: 0.66 }}>
      {/* Illuminated solar deck */}
      <SolarDeck view={view} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(58)}, ${346 - celebrate}) scale(0.88)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* Upper SkyBoard teaching cards */}
      {(now === "splitA" || now === "splitB") && (
        <SkyBoard cx={mainCx} y={boardY} w={244} h={108} alpha={show(since("splitA", 0, 0.4))}>
          <BigText x={mainCx} y={boardY + 26} size={13.5} color="#FDE68A">
            {t("movie.solarPanels.splitTitle")}
          </BigText>
          <text x={mainCx} y={boardY + 56} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#7DD3FC">
            {t("movie.solarPanels.splitLine", { total: firstA, tens: a.t, ones: a.o })}
          </text>
          {after("splitB") && (
            <text x={mainCx} y={boardY + 84} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#6EE7B7">
              {t("movie.solarPanels.splitLine", { total: firstB, tens: b.t, ones: b.o })}
            </text>
          )}
        </SkyBoard>
      )}

      {now === "careful" && (
        <DontMixCard
          cx={mainCx}
          y={boardY}
          title={t("movie.solarPanels.dontMixTitle")}
          tenLabel={t("movie.solarPanels.oneTenLabel")}
          oneLabel={t("movie.solarPanels.oneOneLabel")}
          alpha={show(since("careful", 0, 0.4))}
        />
      )}

      {(now === "predict" || now === "predicted" || now === "stacked") && (
        <ColumnSumCard
          cx={mainCx}
          y={boardY}
          a={firstA}
          b={firstB}
          tensShort={tensShort}
          onesShort={onesShort}
          revealed={after("predicted")}
          alpha={show(since("predict", 0, 0.35))}
        />
      )}

      {now === "stack" && (
        <RoofQueueTray
          cx={mainCx}
          y={boardY}
          remainingTens={b.t - stack.tens}
          remainingOnes={b.o - stack.ones}
          title={t("movie.solarPanels.queueTitle", { total: firstB })}
          nextLabel={needTens ? t("movie.solarPanels.nextTen") : t("movie.solarPanels.nextOne")}
        />
      )}

      {(now === "alone" || now === "aloneSolved") && (
        <ColumnSumCard
          cx={mainCx}
          y={boardY}
          a={aloneA}
          b={aloneB}
          tensShort={tensShort}
          onesShort={onesShort}
          revealed={after("aloneSolved")}
          alpha={show(since("alone", 0, 0.35))}
        />
      )}

      {(now === "recap" || now === "bye") && (
        <SkyBoard cx={mainCx} y={boardY} w={262} h={112} alpha={show(since("recap", 0, 0.4))}>
          <BigText x={mainCx} y={boardY + 26} size={13} color="#FDE68A">
            {t("movie.solarPanels.recapTitle")}
          </BigText>
          <text x={mainCx} y={boardY + 54} textAnchor="middle" fontSize="11" fontWeight="800" fill="#86EFAC">
            {t("movie.solarPanels.recapRule")}
          </text>
          <text x={mainCx} y={boardY + 84} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {`${firstA} + ${firstB} = ${firstSum}  •  ${aloneA} + ${aloneB} = ${aloneSum}`}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <SkyBoard cx={mainCx} y={boardY} w={248} h={112} alpha={show(since("real", 0, 0.4))}>
          <BigText x={mainCx} y={boardY + 28} size={14} color="#FDE68A">
            {t("movie.solarPanels.realTitle")}
          </BigText>
          <text x={mainCx} y={boardY + 58} textAnchor="middle" fontSize="13" fontWeight="800" fill="#E0E7FF">
            {t("movie.solarPanels.realLine1")}
          </text>
          <text x={mainCx} y={boardY + 86} textAnchor="middle" fontSize="13" fontWeight="800" fill="#86EFAC">
            {t("movie.solarPanels.realLine2")}
          </text>
        </SkyBoard>
      )}

      {/* Main visual: Two Rooftops OR Place-Value Mat */}
      {showRooftops && (
        <g data-testid="rooftops-view">
          <SolarRooftop
            cx={X(188)}
            y={DECK_Y}
            label={t("movie.solarPanels.roof1")}
            total={onSecondPair ? aloneA : firstA}
            tens={onSecondPair ? c.t : a.t}
            ones={onSecondPair ? c.o : a.o}
            tone="a"
            split={onSecondPair ? 1 : splitProgressA}
            tensCaption={t("movie.solarPanels.shortTens", { count: onSecondPair ? c.t : a.t })}
            onesCaption={t("movie.solarPanels.shortOnes", { count: onSecondPair ? c.o : a.o })}
            testId="roof-1"
          />
          <SolarRooftop
            cx={X(316)}
            y={DECK_Y}
            label={t("movie.solarPanels.roof2")}
            total={onSecondPair ? aloneB : firstB}
            tens={onSecondPair ? d.t : b.t}
            ones={onSecondPair ? d.o : b.o}
            tone="b"
            split={onSecondPair ? 1 : splitProgressB}
            tensCaption={t("movie.solarPanels.shortTens", { count: onSecondPair ? d.t : b.t })}
            onesCaption={t("movie.solarPanels.shortOnes", { count: onSecondPair ? d.o : b.o })}
            testId="roof-2"
          />
        </g>
      )}

      {showMat && (
        <PlaceValueMat
          cx={mainCx}
          y={DECK_Y}
          tensA={matTensA}
          onesA={matOnesA}
          tensB={matTensB}
          onesB={matOnesB}
          tensHeader={tensHeader}
          onesHeader={onesHeader}
          showTotals={now !== "stack"}
          mismatchColumn={turn === "stack" ? stack.mismatch : null}
          guideColumn={turn === "stack" && stack.mismatch ? (needTens ? "tens" : "ones") : null}
        />
      )}

      {/* Celebrations */}
      {!calm && <Confetti e={at("stacked")} x={mainCx} y={160} />}
      {!calm && <Confetti e={at("aloneSolved")} x={mainCx} y={160} />}

      {/* Challenge 1: Predict total */}
      {turn === "predict" &&
        controls &&
        createPortal(
          <ThreeChoices options={predictOptions} wrong={predictTries.wrong} onPick={pickPredict} />,
          controls
        )}

      {/* Challenge 2: Hands-on stack Roof 2 tens and ones into the right columns */}
      {turn === "stack" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-lg flex-col gap-1.5 px-3 pb-3 short:pb-2">
            <div className="flex items-center justify-center">
              <span
                role="status"
                className="rounded-xl border border-indigo-400/40 bg-indigo-950/90 px-3 py-1 text-sm font-extrabold text-amber-200 tabular-nums sm:text-base short-wide:text-xs"
              >
                {t("movie.solarPanels.matStatus", {
                  tens: a.t + stack.tens,
                  ones: a.o + stack.ones,
                })}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => placeInColumn("tens")}
                className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-2xl bg-[#FDE68A] px-3 text-base font-extrabold text-[#111827] hover:bg-white sm:text-lg short-wide:px-2 short-wide:text-sm ${FOCUS}`}
              >
                <span aria-hidden="true" className="inline-block h-6 w-2.5 shrink-0 rounded-sm border border-[#0B1026] bg-[#0284C7]" />
                {t("movie.solarPanels.putTens")}
              </button>
              <button
                type="button"
                onClick={() => placeInColumn("ones")}
                className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-2xl bg-[#7DD3FC] px-3 text-base font-extrabold text-[#111827] hover:bg-white sm:text-lg short-wide:px-2 short-wide:text-sm ${FOCUS}`}
              >
                <span aria-hidden="true" className="inline-block h-4 w-4 shrink-0 rounded-sm border border-[#0B1026] bg-[#059669]" />
                {t("movie.solarPanels.putOnes")}
              </button>
            </div>
          </div>,
          controls
        )}

      {/* Challenge 3: Independent addition */}
      {turn === "alone" &&
        controls &&
        createPortal(
          <ThreeChoices options={aloneOptions} wrong={aloneTries.wrong} onPick={pickAlone} />,
          controls
        )}
    </SpaceStage>
  );
}

const makeMovie = (numbers: Numbers, again: boolean): LessonMovie => {
  const version: Version = { numbers, cues: buildCues(numbers, again) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "stacked", at: 1.5 },
  };
};

export const SOLAR_PANELS_MOVIE: LessonMovie = {
  ...makeMovie(PANEL_NUMBERS[0]!, false),
  replays: PANEL_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
