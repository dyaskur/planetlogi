import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check, Plus } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import {
  BENCH_Y,
  CRATE_STYLES,
  CrateBench,
  CrateEmblemIcon,
  GemCrate,
  MakeTenGoalCard,
  PlaceValueDock,
} from "./gemCratesArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage } from "./stage";
import { SkyBoard } from "./starTrayArt";
import type { MovieCue } from "./timeline";

export type CrateIndex = 0 | 1 | 2;
export type PairChoice = readonly [CrateIndex, CrateIndex];

export type Shipment = {
  /** Gem counts in the three crates (all distinct, 1..9). */
  crates: readonly [number, number, number];
  /** The two crate indices whose gems make 10. */
  makeTen: PairChoice;
  /** The remaining crate index (the third crate). */
  third: CrateIndex;
  /** Total gems across all three crates (10 + crates[third]). */
  total: number;
};

export type CrateNumbers = {
  /** First shipment: Challenge 1 (pick make-10 pair) + Challenge 2 (pack third crate). */
  first: Shipment;
  /** Display order of the three pair buttons in Challenge 1; correct index varies across replays. */
  pairOrder: readonly [PairChoice, PairChoice, PairChoice];
  /** Second shipment: Challenge 3 (independent). */
  second: Shipment;
  /** Two-crate distractor for Challenge 3 (forgets one crate from the make-10 pair). */
  twoCrateDistractor: { pair: PairChoice; missed: CrateIndex; sum: number };
  /** Three total buttons for Challenge 3 (always includes 10, twoCrateDistractor.sum, and second.total). */
  aloneOptions: readonly [number, number, number];
};

/**
 * Fixed sets for first play and "Watch again".
 * First play uses the brief's 6, 7 and 4 (= 17). Both the make-10 crate positions and the right button
 * position vary across all three plays, and no set ever rewards forgetting the third crate.
 */
export const CRATE_NUMBERS: readonly CrateNumbers[] = [
  {
    first: { crates: [6, 7, 4], makeTen: [0, 2], third: 1, total: 17 },
    pairOrder: [
      [0, 1],
      [0, 2],
      [1, 2],
    ],
    second: { crates: [8, 5, 2], makeTen: [0, 2], third: 1, total: 15 },
    twoCrateDistractor: { pair: [0, 1], missed: 2, sum: 13 },
    aloneOptions: [10, 13, 15],
  },
  {
    first: { crates: [3, 8, 2], makeTen: [1, 2], third: 0, total: 13 },
    pairOrder: [
      [0, 1],
      [0, 2],
      [1, 2],
    ],
    second: { crates: [9, 4, 6], makeTen: [1, 2], third: 0, total: 19 },
    twoCrateDistractor: { pair: [0, 1], missed: 2, sum: 13 },
    aloneOptions: [19, 10, 13],
  },
  {
    first: { crates: [9, 1, 6], makeTen: [0, 1], third: 2, total: 16 },
    pairOrder: [
      [0, 1],
      [0, 2],
      [1, 2],
    ],
    second: { crates: [7, 3, 4], makeTen: [0, 1], third: 2, total: 14 },
    twoCrateDistractor: { pair: [0, 2], missed: 1, sum: 11 },
    aloneOptions: [10, 14, 11],
  },
];

const pairKey = ([i, j]: PairChoice) => `${i}-${j}`;

const buildCues = ({ first, second }: CrateNumbers, again: boolean): MovieCue[] => {
  const [a, b, c] = first.crates;
  const p1 = first.crates[first.makeTen[0]];
  const p2 = first.crates[first.makeTen[1]];
  const extra = first.crates[first.third];
  const [s0, s1, s2] = second.crates;
  const sp1 = second.crates[second.makeTen[0]];
  const sp2 = second.crates[second.makeTen[1]];
  const sExtra = second.crates[second.third];

  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Three new crates of star gems just arrived on Terra Pebble!",
            id: "Halo lagi, ini Ali! Tiga peti permata bintang baru saja tiba di Planet Kerikil!",
          }
        : {
            en: "Hi, it's Ali! Three crates of star gems just arrived to power our rocket on Terra Pebble.",
            id: "Halo, ini Ali! Tiga peti permata bintang baru saja tiba untuk roket kita di Planet Kerikil.",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "problem",
      say: {
        en: `The crates hold ${word("en", a)}, ${word("en", b)}, and ${word("en", c)} gems. Our scanner is slow counting one by one!`,
        id: `Ketiga peti berisi ${word("id", a)}, ${word("id", b)}, dan ${word("id", c)} permata. Pemindai kita lambat kalau menghitung satu per satu!`,
      },
      min: 5.8,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 1.6, kind: "pop", step: 2 }, { at: 2.9, kind: "pop", step: 4 }],
    },
    {
      id: "idea",
      say: {
        en: "I have a faster trick! Ten gems snap together into one neat ten-block, and adding to ten is super easy!",
        id: "Aku punya cara lebih cepat! Sepuluh permata bisa disatukan jadi satu blok puluhan, dan menambahkan bilangan ke sepuluh itu gampang sekali!",
      },
      min: 6.2,
      sfx: [{ at: 0.25, kind: "idea" }],
    },
    {
      id: "look",
      say: {
        en: `Look closely at ${word("en", a)}, ${word("en", b)}, and ${word("en", c)}. First, join two crates that make ten, then add the remaining crate!`,
        id: `Perhatikan ${word("id", a)}, ${word("id", b)}, dan ${word("id", c)}. Gabungkan dua peti yang jumlahnya sepuluh dulu, lalu tambah peti sisanya!`,
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "pop", step: 1 }],
    },
    {
      id: "pickPair",
      turn: true,
      say: {
        en: `Which two crates make ten? Choose the pair from ${word("en", a)}, ${word("en", b)}, and ${word("en", c)}!`,
        id: `Dua peti mana yang jumlahnya sepuluh? Pilih pasangannya dari ${word("id", a)}, ${word("id", b)}, dan ${word("id", c)}!`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "joinTen",
      say: {
        en: `Yes! ${Word("en", p1)} and ${word("en", p2)} snap together into one ten-block! Wait — we are not done yet. There is still one crate left with ${word("en", extra)} gems!`,
        id: `Benar! ${Word("id", p1)} dan ${word("id", p2)} menyatu jadi satu blok puluhan! Tunggu — belum selesai. Masih ada satu peti tersisa berisi ${word("id", extra)} permata!`,
      },
      min: 7.4,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 0.6, kind: "zip" }],
    },
    {
      id: "packTotal",
      turn: true,
      say: {
        en: `Your turn! Tap Add 1 gem to pack all ${word("en", extra)} gems from the remaining crate beside our ten-block.`,
        id: `Giliranmu! Ketuk Tambah 1 permata untuk memasukkan semua ${word("id", extra)} permata dari peti yang tersisa di samping blok puluhan.`,
      },
    },
    {
      id: "packed",
      say: {
        en: `One ten and ${word("en", extra)} ones make ${word("en", first.total)}! ${p1} plus ${p2} is 10, and 10 plus ${extra} equals ${first.total}!`,
        id: `Satu puluhan dan ${word("id", extra)} satuan jadi ${word("id", first.total)}! ${p1} tambah ${p2} sama dengan 10, lalu 10 tambah ${extra} sama dengan ${first.total}!`,
      },
      min: 6.4,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "aloneIntro",
      say: {
        en: `Here comes one more shipment! Three crates hold ${word("en", s0)}, ${word("en", s1)}, and ${word("en", s2)} gems.`,
        id: `Ada kiriman lagi! Tiga peti ini berisi ${word("id", s0)}, ${word("id", s1)}, dan ${word("id", s2)} permata.`,
      },
      min: 5.2,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: {
        en: `All yours! Group two crates to make ten first, and don't forget the remaining crate. How many gems are there in all?`,
        id: `Sekarang giliranmu sendiri! Kelompokkan dua peti agar jadi sepuluh dulu, dan jangan lupa peti yang tersisa. Berapa jumlah semua permata?`,
      },
    },
    {
      id: "gotAlone",
      say: {
        en: `Spot on — ${word("en", second.total)}! ${Word("en", sp1)} and ${word("en", sp2)} make ten, plus ${word("en", sExtra)} equals ${word("en", second.total)}!`,
        id: `Tepat sekali — ${word("id", second.total)}! ${Word("id", sp1)} dan ${word("id", sp2)} jadi sepuluh, tambah ${word("id", sExtra)} sama dengan ${word("id", second.total)}!`,
      },
      min: 5.6,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 0.6, kind: "zip" }],
    },
    {
      id: "recap",
      say: {
        en: "This method is called grouping two numbers first! Join two numbers that make ten, then always add the remaining number.",
        id: "Cara ini disebut mengelompokkan dua bilangan lebih dulu! Gabungkan dua bilangan yang jadi sepuluh, lalu selalu tambahkan bilangan sisanya.",
      },
      min: 6.4,
      sfx: [{ at: 0.25, kind: "idea" }],
    },
    {
      id: "anyPair",
      say: {
        en: "And if no two numbers make ten, you can still add any two easy numbers first, then add the last number!",
        id: "Kalau tidak ada dua bilangan yang jadi sepuluh, kamu tetap bisa menjumlahkan dua bilangan yang mudah dulu, lalu tambah bilangan terakhir!",
      },
      min: 6.2,
      sfx: [{ at: 0.25, kind: "pop", step: 2 }],
    },
    {
      id: "real",
      say: {
        en: "You use this in real life too — like counting 6 red apples, 5 bananas, and 4 green apples: 6 and 4 make 10, plus 5 makes 15!",
        id: "Kamu juga memakainya sehari-hari — misalnya menghitung 6 apel merah, 5 buah pisang, dan 4 apel hijau: 6 dan 4 jadi 10, tambah 5 jadi 15!",
      },
      min: 6.8,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.8, kind: "pop", step: 4 }],
    },
    {
      id: "bye",
      say: {
        en: "Group two numbers first and never forget the remaining one! Ready to try some on your own? Bye!",
        id: "Kelompokkan dua bilangan dulu dan jangan lupa bilangan sisanya! Siap berlatih sendiri? Dadah!",
      },
      min: 5.2,
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const LOOK_RIGHT = { x: 1, y: 0.25 };
const LOOK_UP = { x: 0.65, y: -0.7 };

const POSES: Record<string, AliPose> = {
  problem: { right: 120, mood: "puzzled", look: LOOK_RIGHT },
  idea: { right: 145, mood: "wow", look: LOOK_UP },
  look: { right: 130, look: LOOK_RIGHT },
  pickPair: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  joinTen: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  packTotal: { right: 130, look: LOOK_RIGHT },
  packed: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  aloneIntro: { right: 135, look: LOOK_RIGHT },
  alone: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  gotAlone: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  recap: { right: 140, look: LOOK_UP },
  anyPair: { right: 135, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type PairTries = { run?: number; wrong: string[]; lastTried?: { pair: PairChoice; a: number; b: number; sum: number } };
type PackState = { run?: number; added: number; warned: boolean; hinted: boolean };
type AloneTries = { run?: number; wrong: number[]; warnCrate?: CrateIndex };

const NO_PAIR: PairTries = { wrong: [] };
const NO_PACK: PackState = { added: 0, warned: false, hinted: false };
const NO_ALONE: AloneTries = { wrong: [] };

type Version = { numbers: CrateNumbers; cues: MovieCue[] };

/** Three accessible pair-choice buttons (each >= 48x48 px, with crate emblems so colour is not the only signal). */
function PairButtons({
  crates,
  pairs,
  wrong,
  onPick,
}: {
  crates: readonly [number, number, number];
  pairs: readonly [PairChoice, PairChoice, PairChoice];
  wrong: string[];
  onPick: (pair: PairChoice) => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-lg grid-cols-3 gap-1.5 px-3 pb-3 sm:gap-2 short:pb-2">
      {pairs.map((pair) => {
        const key = pairKey(pair);
        const off = wrong.includes(key);
        const a = crates[pair[0]];
        const b = crates[pair[1]];
        return (
          <button
            key={key}
            type="button"
            aria-disabled={off}
            aria-label={t("movie.gemCrates.pairButton", { a, b })}
            onClick={() => onPick(pair)}
            className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 whitespace-nowrap rounded-2xl px-1.5 text-base font-extrabold md:gap-1.5 md:px-3 md:text-xl short-wide:gap-0.5 short-wide:px-1 short-wide:text-sm ${FOCUS} ${
              off
                ? "border-2 border-slate-500 bg-slate-800 text-slate-300"
                : "bg-[#FDE68A] text-[#111827] hover:bg-white"
            }`}
          >
            <CrateEmblemIcon style={CRATE_STYLES[pair[0]]} />
            <span className={off ? "line-through decoration-4" : ""}>{`${a} + ${b}`}</span>
            <CrateEmblemIcon style={CRATE_STYLES[pair[1]]} />
          </button>
        );
      })}
    </div>
  );
}

/** Three accessible total-choice buttons for Challenge 3 (each >= 48x48 px). */
function TotalButtons({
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
  const [pairState, setPairState] = useState(NO_PAIR);
  const [packState, setPackState] = useState(NO_PACK);
  const [aloneState, setAloneState] = useState(NO_ALONE);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { first, pairOrder, second, twoCrateDistractor, aloneOptions } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const pairTries = pairState.run === runs.pickPair ? pairState : NO_PAIR;
  const pack = packState.run === runs.packTotal ? packState : NO_PACK;
  const aloneTries = aloneState.run === runs.alone ? aloneState : NO_ALONE;

  // --- Challenge 1: pick the two crates that make 10 --------------------------
  const pickPair = (pair: PairChoice) => {
    const key = pairKey(pair);
    if (turn !== "pickPair" || pairTries.wrong.includes(key)) return;
    const a = first.crates[pair[0]];
    const b = first.crates[pair[1]];
    const sum = a + b;
    if (sum === 10) {
      solve();
      return;
    }
    sfx("oops");
    react(t(sum > 10 ? "movie.gemCrates.pairTooBig" : "movie.gemCrates.pairTooSmall", { a, b, sum }));
    setPairState({
      run: runs.pickPair,
      wrong: [...pairTries.wrong, key],
      lastTried: { pair, a, b, sum },
    });
  };

  // --- Challenge 2: hands-on pack the third crate beside the 10-block ---------
  const firstExtra = first.crates[first.third];
  const addOneGem = () => {
    if (turn !== "packTotal") return;
    const next = Math.min(firstExtra, pack.added + 1);
    setPackState({ run: runs.packTotal, added: next, warned: false, hinted: pack.hinted });
    sfx("pop", next);
    if (next >= firstExtra) {
      solve();
      return;
    }
    if (pack.hinted) {
      react(t("movie.gemCrates.addedProgress", { total: 10 + next, left: firstExtra - next }));
    } else {
      speak(String(10 + next));
    }
  };

  const checkPackTotal = () => {
    if (turn !== "packTotal") return;
    if (pack.added >= firstExtra) {
      solve();
      return;
    }
    sfx("oops");
    setPackState({ run: runs.packTotal, added: pack.added, warned: true, hinted: true });
    if (pack.added === 0) {
      react(t("movie.gemCrates.forgotThirdHandsOn", { extra: firstExtra }));
    } else {
      react(
        t("movie.gemCrates.stillInThirdCrate", {
          total: 10 + pack.added,
          left: firstExtra - pack.added,
        })
      );
    }
  };

  // --- Challenge 3: independent 3-crate addition ------------------------------
  const pickAlone = (value: number) => {
    if (turn !== "alone" || aloneTries.wrong.includes(value)) return;
    if (value === second.total) {
      solve();
      return;
    }
    sfx("oops");
    const sp1 = second.crates[second.makeTen[0]];
    const sp2 = second.crates[second.makeTen[1]];
    const sExtra = second.crates[second.third];
    let hint: string;
    let warnCrate: CrateIndex | undefined;
    if (value === 10) {
      hint = t("movie.gemCrates.forgotThirdAlone", { a: sp1, b: sp2, extra: sExtra });
      warnCrate = second.third;
    } else if (value === twoCrateDistractor.sum) {
      hint = t("movie.gemCrates.forgotOtherCrate", {
        value,
        a: second.crates[twoCrateDistractor.pair[0]],
        b: second.crates[twoCrateDistractor.pair[1]],
        missed: second.crates[twoCrateDistractor.missed],
      });
      warnCrate = twoCrateDistractor.missed;
    } else {
      hint = t("movie.gemCrates.groupFirstHint", { a: sp1, b: sp2, extra: sExtra });
      warnCrate = second.third;
    }
    react(hint);
    setAloneState({
      run: runs.alone,
      wrong: [...aloneTries.wrong, value],
      warnCrate,
    });
  };

  // --- Determine which shipment & place-value state is shown ------------------
  const onSecond = after("aloneIntro") && !after("recap");
  const shipment = onSecond ? second : first;
  const makeTenSet = new Set<CrateIndex>(shipment.makeTen);
  const firstTenReady = !onSecond && after("joinTen") && !after("recap");
  const secondTenReady = onSecond && after("gotAlone");
  const showDock = firstTenReady || secondTenReady;
  const dockOnes = onSecond
    ? second.crates[second.third]
    : after("packed")
      ? firstExtra
      : after("packTotal")
        ? pack.added
        : 0;

  // Ali pose & celebration
  const celebrate = hop("joinTen", 2) + hop("packed", 2) + hop("gotAlone", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt =
    now === "problem"
      ? at("problem")
      : now === "pickPair"
        ? at("pickPair")
        : now === "alone"
          ? at("alone")
          : -1;

  const crateXs: readonly [number, number, number] = [X(146), X(244), X(342)];
  const dockX = X(124);
  const boardX = X(124);
  const boardY = 20;

  return (
    <SpaceStage view={view} wall={wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 358, y: 42, scale: 0.64 }}>
      {/* Cargo bench */}
      <CrateBench view={view} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(52)}, ${336 - celebrate}) scale(0.86)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
        {now === "idea" && !calm && <IdeaBulb e={at("idea")} wall={wall} />}
      </g>

      {/* Upper teaching visual: Goal Card, Place-Value Dock, or Recap/Real SkyBoard */}
      {(now === "idea" || now === "look" || turn === "pickPair") && (
        <MakeTenGoalCard
          x={boardX}
          y={boardY}
          title={t("movie.gemCrates.makeTenGoal")}
          tried={turn === "pickPair" ? pairTries.lastTried : undefined}
          alpha={show(since("idea", 0, 0.4))}
        />
      )}

      {showDock && (
        <PlaceValueDock
          x={dockX}
          y={16}
          partA={shipment.crates[shipment.makeTen[0]]}
          styleA={CRATE_STYLES[shipment.makeTen[0]]}
          partB={shipment.crates[shipment.makeTen[1]]}
          styleB={CRATE_STYLES[shipment.makeTen[1]]}
          onesAdded={dockOnes}
          onesStyle={CRATE_STYLES[shipment.third]}
          tensLabel={t("movie.gemCrates.tensLabel")}
          onesLabel={t("movie.gemCrates.onesLabel")}
          showTotal={onSecond ? after("gotAlone") : after("packed")}
          alpha={show(since(onSecond ? "gotAlone" : "joinTen", 0, 0.4))}
        />
      )}

      {(now === "aloneIntro" || turn === "alone") && (
        <SkyBoard x={boardX} y={boardY} w={244} h={100} alpha={show(since("aloneIntro", 0, 0.4))}>
          <BigText x={boardX + 122} y={boardY + 30} size={14} color="#FDE68A">
            {t("movie.gemCrates.alonePrompt")}
          </BigText>
          <text x={boardX + 122} y={boardY + 72} textAnchor="middle" fontSize="19" fontWeight="800" fill="#E0E7FF">
            {`${second.crates[0]} + ${second.crates[1]} + ${second.crates[2]} = ?`}
          </text>
        </SkyBoard>
      )}

      {(now === "recap" || now === "bye") && (
        <SkyBoard x={boardX - 4} y={boardY} w={252} h={116} alpha={show(since(now, 0, 0.4))}>
          <BigText x={boardX + 122} y={boardY + 26} size={14} color="#FDE68A">
            {t("movie.gemCrates.recapTitle")}
          </BigText>
          <text x={boardX + 122} y={boardY + 54} textAnchor="middle" fontSize="12" fontWeight="800" fill="#86EFAC">
            {t("movie.gemCrates.recapRule")}
          </text>
          <text x={boardX + 122} y={boardY + 80} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#93C5FD">
            {`${first.crates[first.makeTen[0]]} + ${first.crates[first.makeTen[1]]} = 10  →  10 + ${firstExtra} = ${first.total}`}
          </text>
          <text x={boardX + 122} y={boardY + 102} textAnchor="middle" fontSize="13" fontWeight="700" fill="#C4B5FD">
            {`${second.crates[second.makeTen[0]]} + ${second.crates[second.makeTen[1]]} = 10  →  10 + ${second.crates[second.third]} = ${second.total}`}
          </text>
        </SkyBoard>
      )}

      {now === "anyPair" && (
        <SkyBoard x={boardX - 4} y={boardY} w={252} h={112} alpha={show(since("anyPair", 0, 0.4))}>
          <BigText x={boardX + 122} y={boardY + 28} size={13.5} color="#FDE68A">
            {t("movie.gemCrates.anyPairTitle")}
          </BigText>
          <text x={boardX + 122} y={boardY + 58} textAnchor="middle" fontSize="12" fontWeight="800" fill="#E0E7FF">
            {t("movie.gemCrates.anyPairLine")}
          </text>
          <text x={boardX + 122} y={boardY + 88} textAnchor="middle" fontSize="14.5" fontWeight="800" fill="#86EFAC">
            {"7 + 7 + 4  →  14 + 4 = 18"}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <SkyBoard x={boardX} y={boardY} w={244} h={110} alpha={show(since("real", 0, 0.4))}>
          <BigText x={boardX + 122} y={boardY + 28} size={14} color="#FDE68A">
            {t("movie.gemCrates.realTitle")}
          </BigText>
          <text x={boardX + 122} y={boardY + 60} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {t("movie.gemCrates.realLine1")}
          </text>
          <text x={boardX + 122} y={boardY + 86} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#86EFAC">
            {t("movie.gemCrates.realLine2")}
          </text>
        </SkyBoard>
      )}

      {/* Three Gem Crates on the cargo bench */}
      {([0, 1, 2] as const).map((idx) => {
        const demoCrates = now === "anyPair" ? ([7, 7, 4] as const) : now === "real" ? ([6, 5, 4] as const) : null;
        const count = demoCrates ? demoCrates[idx] : shipment.crates[idx];
        const isPair = demoCrates ? false : makeTenSet.has(idx);
        const isThird = demoCrates ? false : idx === shipment.third;
        const packed = demoCrates ? false : showDock && isPair;
        const remaining =
          demoCrates
            ? count
            : packed
              ? 0
              : showDock && isThird
                ? Math.max(0, count - dockOnes)
                : count;

        let highlight: "none" | "next" | "warn" | "active" = "none";
        if (turn === "pickPair" && pairTries.lastTried?.pair.includes(idx)) {
          highlight = "warn";
        } else if (turn === "packTotal" && isThird) {
          highlight = pack.warned ? "warn" : "active";
        } else if (turn === "alone" && aloneTries.warnCrate === idx) {
          highlight = "warn";
        } else if ((now === "joinTen" || now === "gotAlone") && isThird) {
          highlight = "next";
        }

        const badgeText =
          demoCrates
            ? undefined
            : packed
              ? t("movie.gemCrates.packedBadge")
              : showDock && isThird
                ? t("movie.gemCrates.thirdCrate")
                : undefined;

        return (
          <GemCrate
            key={idx}
            x={crateXs[idx]}
            y={BENCH_Y}
            index={idx}
            count={count}
            remaining={remaining}
            packed={packed}
            highlight={highlight}
            badgeText={badgeText}
          />
        );
      })}

      {/* Celebrations */}
      {!calm && <Confetti e={at("joinTen")} x={X(244)} y={120} />}
      {!calm && <Confetti e={at("packed")} x={X(244)} y={120} />}
      {!calm && <Confetti e={at("gotAlone")} x={X(244)} y={120} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "pickPair" &&
        controls &&
        createPortal(
          <PairButtons crates={first.crates} pairs={pairOrder} wrong={pairTries.wrong} onPick={pickPair} />,
          controls
        )}

      {turn === "packTotal" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-lg flex-col items-center gap-1.5 px-3 pb-3 short:pb-2">
            <span
              role="status"
              className="rounded-xl border border-indigo-400/40 bg-indigo-950/90 px-3 py-1 text-sm font-extrabold text-amber-200 tabular-nums short-wide:px-2 short-wide:text-xs"
            >
              {t("movie.gemCrates.packStatus", { added: pack.added, total: 10 + pack.added })}
            </span>
            <div className="grid w-full grid-cols-2 gap-2 short-wide:grid-cols-[1.35fr_1fr] short-wide:gap-1.5">
              <button
                type="button"
                onClick={addOneGem}
                className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 whitespace-nowrap rounded-2xl bg-[#34D399] px-2.5 text-sm font-extrabold text-[#0B1026] hover:bg-[#6EE7B7] md:text-base short-wide:gap-0.5 short-wide:px-1.5 short-wide:text-xs ${FOCUS}`}
              >
                <Plus className="h-4 w-4 shrink-0 stroke-[3] short-wide:h-3.5 short-wide:w-3.5" aria-hidden="true" />
                {t("movie.gemCrates.addGem")}
              </button>
              <button
                type="button"
                onClick={checkPackTotal}
                className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 whitespace-nowrap rounded-2xl bg-[#FDE68A] px-2.5 text-sm font-extrabold text-[#111827] hover:bg-white md:text-base short-wide:gap-0.5 short-wide:px-1.5 short-wide:text-xs ${FOCUS}`}
              >
                <Check className="h-4 w-4 shrink-0 stroke-[3] short-wide:h-3.5 short-wide:w-3.5" aria-hidden="true" />
                {t("movie.gemCrates.scanDone")}
              </button>
            </div>
          </div>,
          controls
        )}

      {turn === "alone" &&
        controls &&
        createPortal(
          <TotalButtons options={aloneOptions} wrong={aloneTries.wrong} onPick={pickAlone} />,
          controls
        )}
    </SpaceStage>
  );
}

const makeMovie = (numbers: CrateNumbers, again: boolean): LessonMovie => {
  const version: Version = { numbers, cues: buildCues(numbers, again) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "look", at: 1.5 },
  };
};

export const GEM_CRATES_MOVIE: LessonMovie = {
  ...makeMovie(CRATE_NUMBERS[0]!, false),
  replays: CRATE_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
