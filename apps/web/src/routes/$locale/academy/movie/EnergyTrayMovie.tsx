import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowDown } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import { FOCUS, NumberButtons } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand } from "./props";
import { cameraAt, IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { easeOut, type MovieCue } from "./timeline";
import {
  MakeTenSplitCard,
  OutsideCellDock,
  SkyBoard,
  SlowCountOverlay,
  StarTray,
  TRAY_Y,
  TrayBench,
  TrayStatusPill,
} from "./energyTrayArt";

type Numbers = {
  /** First problem: a cells already in the 10-slot tray, b more cells roll in. */
  a: number;
  b: number;
  /** Cells needed to complete 10 (10 - a). */
  need: number;
  /** Cells that stay outside after completing 10 (b - need). */
  left: number;
  /** Sum (a + b = 10 + left). */
  total: number;
  /** Challenge 1 choices: { need, a (recount from 1), b (overflow all cells) }. */
  predictOptions: readonly [number, number, number];
  /** Challenge 3 choices: { total, total - 1 (off-by-one from counting from 1), 10 + b (forgot to split) }. */
  sumOptions: readonly [number, number, number];
  /** Challenge 4 (independent): aloneA in tray, aloneB outside. */
  aloneA: number;
  aloneB: number;
  aloneNeed: number;
  aloneLeft: number;
  aloneTotal: number;
  /** Challenge 4 choices: { aloneTotal, aloneTotal - 1, 10 + aloneB }. */
  aloneOptions: readonly [number, number, number];
};

/** Fixed tested sets for first play and "Watch again". Answer button positions vary across replays. */
export const ENERGY_NUMBERS: readonly Numbers[] = [
  {
    a: 8,
    b: 5,
    need: 2,
    left: 3,
    total: 13,
    predictOptions: [5, 2, 8],
    sumOptions: [13, 12, 15],
    aloneA: 7,
    aloneB: 5,
    aloneNeed: 3,
    aloneLeft: 2,
    aloneTotal: 12,
    aloneOptions: [15, 11, 12],
  },
  {
    a: 9,
    b: 5,
    need: 1,
    left: 4,
    total: 14,
    predictOptions: [1, 9, 5],
    sumOptions: [15, 14, 13],
    aloneA: 8,
    aloneB: 7,
    aloneNeed: 2,
    aloneLeft: 5,
    aloneTotal: 15,
    aloneOptions: [15, 14, 17],
  },
  {
    a: 7,
    b: 5,
    need: 3,
    left: 2,
    total: 12,
    predictOptions: [7, 5, 3],
    sumOptions: [11, 15, 12],
    aloneA: 9,
    aloneB: 4,
    aloneNeed: 1,
    aloneLeft: 3,
    aloneTotal: 13,
    aloneOptions: [14, 13, 12],
  },
];

const buildCues = (
  { a, b, need, left, total, aloneA, aloneB, aloneNeed, aloneLeft, aloneTotal }: Numbers,
  again: boolean
): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Our rocket has a fresh 10-slot energy tray to charge!",
          id: "Assalamualaikum, ini Ali lagi! Roket kita punya baki energi 10 slot yang baru untuk diisi!",
        }
      : {
          en: "Hi, it's Ali! Our Terra Pebble rocket gets power from this 10-slot energy tray!",
          id: "Assalamualaikum, ini Ali! Roket Planet Kerikil kita mendapat tenaga dari baki energi 10 slot ini!",
        },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "arrive",
    say: {
      en: `Look! ${Word("en", a)} slots are full, and ${word("en", b)} more cells just rolled in. How many altogether?`,
      id: `Lihat! ${Word("id", a)} slot sudah penuh, dan ${word("id", b)} sel baru saja datang. Berapa semuanya?`,
    },
    min: 5.6,
    sfx: [{ at: 0.3, kind: "whoosh" }, { at: 1.4, kind: "pop", step: 2 }],
  },
  {
    id: "dontCount",
    say: {
      en: `Wait — one, two, three, four... don't count from one again! We already know ${word("en", a)} cells are inside.`,
      id: `Tunggu — satu, dua, tiga, empat... jangan hitung dari satu lagi! Kita sudah tahu ada ${word("id", a)} sel di dalam.`,
    },
    min: 6.4,
    sfx: [
      { at: 0.6, kind: "pop", step: 1 },
      { at: 1.3, kind: "pop", step: 2 },
      { at: 2.0, kind: "pop", step: 3 },
      { at: 3.1, kind: "oops" },
    ],
  },
  {
    id: "idea",
    say: {
      en: `Here's a faster trick: make ten first! Split the ${word("en", b)} cells — some fill the tray, the rest stay out.`,
      id: `Ada cara lebih cepat: buat sepuluh dulu! Pecah ${word("id", b)} sel itu — sebagian mengisi baki, sisanya di luar.`,
    },
    min: 6.2,
    sfx: [{ at: 0.25, kind: "idea" }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: `Predict first! The tray has ${word("en", a)} cells. How many of the ${word("en", b)} cells fill it to ten?`,
      id: `Coba tebak dulu! Baki berisi ${word("id", a)} sel. Berapa dari ${word("id", b)} sel itu yang mengisi sampai sepuluh?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "goodPredict",
    say: {
      en: `Nice guess — ${word("en", need)}! Now let's move cells in to split ${word("en", b)} and check.`,
      id: `Tebakan jitu — ${word("id", need)}! Ayo pindahkan selnya untuk memecah ${word("id", b)} dan membuktikannya.`,
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "move",
    turn: true,
    say: {
      en: `Your turn! Tap Move 1 cell to fill the tray from ${word("en", a)} to ten.`,
      id: `Giliranmu! Ketuk Pindahkan 1 sel untuk mengisi baki dari ${word("id", a)} sampai sepuluh.`,
    },
  },
  {
    id: "splitDone",
    say: {
      en: `Ten! We split ${word("en", b)} into ${word("en", need)} and ${word("en", left)}. One full tray of ten, and ${word("en", left)} outside!`,
      id: `Sepuluh! Kita pecah ${word("id", b)} jadi ${word("id", need)} dan ${word("id", left)}. Satu baki penuh sepuluh, dan ${word("id", left)} di luar!`,
    },
    min: 5.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "findSum",
    turn: true,
    say: {
      en: `No need to count from one! Ten in the tray and ${word("en", left)} outside — how many cells in all?`,
      id: `Tak perlu hitung dari satu! Sepuluh di baki dan ${word("id", left)} di luar — berapa semuanya?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "gotSum",
    say: {
      en: `${Word("en", total)}! Ten and ${word("en", left)} make ${word("en", total)}, so ${a} plus ${b} equals ${total}!`,
      id: `${Word("id", total)}! Sepuluh dan ${word("id", left)} menjadi ${word("id", total)}, jadi ${a} tambah ${b} sama dengan ${total}!`,
    },
    min: 5.4,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "aloneIntro",
    say: {
      en: `One more tray! It has ${word("en", aloneA)} cells inside, and ${word("en", aloneB)} more roll in.`,
      id: `Satu baki lagi! Ada ${word("id", aloneA)} sel di dalam, dan ${word("id", aloneB)} sel lagi datang.`,
    },
    min: 4.8,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "alone",
    turn: true,
    say: {
      en: `All yours! Make ten first from ${word("en", aloneA)}, then add what stays out. What is ${aloneA} plus ${aloneB}?`,
      id: `Tugasmu sendiri! Buat sepuluh dulu dari ${word("id", aloneA)}, lalu tambah sisanya. Berapa ${aloneA} tambah ${aloneB}?`,
    },
  },
  {
    id: "gotAlone",
    say: {
      en: `Yes, ${word("en", aloneTotal)}! Split ${word("en", aloneB)} into ${word("en", aloneNeed)} and ${word("en", aloneLeft)}: ten and ${word("en", aloneLeft)} make ${word("en", aloneTotal)}!`,
      id: `Benar, ${word("id", aloneTotal)}! Pecah ${word("id", aloneB)} jadi ${word("id", aloneNeed)} dan ${word("id", aloneLeft)}: sepuluh dan ${word("id", aloneLeft)} jadi ${word("id", aloneTotal)}!`,
    },
    min: 5.6,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 0.4, kind: "pop", step: 4 }],
  },
  {
    id: "recap",
    say: {
      en: "That's the make-ten strategy: split the second number to fill ten first, then add the rest!",
      id: "Itulah strategi membuat sepuluh: pecah bilangan kedua untuk melengkapi sepuluh dulu, lalu tambah sisanya!",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: `Try it with a ten-egg carton at home! ${Word("en", aloneA)} eggs inside plus ${word("en", aloneB)} more: ${word("en", aloneNeed)} ${aloneNeed === 1 ? "fills" : "fill"} the carton to ten, and ${word("en", aloneLeft)} stay out — ${word("en", aloneTotal)}!`,
      id: `Coba pakai kotak telur isi sepuluh di rumah! ${Word("id", aloneA)} telur ditambah ${word("id", aloneB)} lagi: ${word("id", aloneNeed)} memenuhi kotak jadi sepuluh, ${word("id", aloneLeft)} di luar — ${word("id", aloneTotal)}!`,
    },
    min: 6.8,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.6, kind: "pop", step: 3 }],
  },
  {
    id: "bye",
    say: {
      en: "Both energy trays are charged! Now try making ten to add faster on your own. Bye!",
      id: "Kedua baki energi sudah penuh! Sekarang coba pakai strategi membuat sepuluh sendiri, ya. Dadah!",
    },
    min: 5.0,
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const LOOK_RIGHT = { x: 1, y: 0.25 };
const LOOK_UP = { x: 0.65, y: -0.7 };

const POSES: Record<string, AliPose> = {
  arrive: { right: 130, look: LOOK_RIGHT },
  dontCount: { left: 125, right: 110, mood: "puzzled", look: LOOK_RIGHT },
  idea: { right: 150, mood: "wow", look: LOOK_UP },
  predict: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  goodPredict: { left: 145, right: 145, mood: "wow", look: LOOK_RIGHT },
  move: { right: 130, look: LOOK_RIGHT },
  splitDone: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  findSum: { left: 120, mood: "puzzled", look: LOOK_UP },
  gotSum: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  aloneIntro: { right: 135, look: LOOK_RIGHT },
  alone: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  gotAlone: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[]; triedOverflow?: boolean };
type MoveState = { run?: number; moved: number };
const NO_TRIES: Tries = { wrong: [] };
const NO_MOVE: MoveState = { moved: 0 };

type Version = { numbers: Numbers; cues: MovieCue[] };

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
  const [moveState, setMoveState] = useState(NO_MOVE);
  const [sumState, setSumState] = useState(NO_TRIES);
  const [aloneState, setAloneState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const {
    a,
    b,
    need,
    left,
    total,
    predictOptions,
    sumOptions,
    aloneA,
    aloneB,
    aloneNeed,
    aloneLeft,
    aloneTotal,
    aloneOptions,
  } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mineTries = (state: Tries, id: string) => (state.run === runs[id] ? state : NO_TRIES);
  const predictTries = mineTries(predictState, "predict");
  const sumTries = mineTries(sumState, "findSum");
  const aloneTries = mineTries(aloneState, "alone");
  const move = moveState.run === runs.move ? moveState : NO_MOVE;

  const miss = (
    id: string,
    tries: Tries,
    set: (next: Tries) => void,
    value: number,
    hint: string,
    overflow = false
  ) => {
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value],
      triedOverflow: overflow,
    });
  };

  // --- Challenge 1: predict how many cells from b fill the tray to 10 ---------
  const pickPredict = (value: number) => {
    if (turn !== "predict" || predictTries.wrong.includes(value)) return;
    if (value === need) {
      solve();
      return;
    }
    const hint =
      value === b
        ? t("movie.energyTray.allCellsOverflow", { a, b })
        : t("movie.energyTray.recountTrayMistake", { a });
    miss("predict", predictTries, setPredictState, value, hint, value === b);
  };

  // --- Challenge 2: hands-on moving cells from outside into the tray ----------
  const moveOneCell = () => {
    if (turn !== "move" || move.moved >= need) return;
    const next = move.moved + 1;
    setMoveState({ run: runs.move, moved: next });
    sfx("pop", next);
    speak(String(a + next));
    if (next >= need) solve();
  };

  // --- Challenge 3: find 10 + left without counting from 1 --------------------
  const pickSum = (value: number) => {
    if (turn !== "findSum" || sumTries.wrong.includes(value)) return;
    if (value === total) {
      solve();
      return;
    }
    const hint =
      value === 10 + b
        ? t("movie.energyTray.forgotToSplit", { value, b, need, left })
        : t("movie.energyTray.countFromOneSlip", { left });
    miss("findSum", sumTries, setSumState, value, hint);
  };

  // --- Challenge 4: independent make-10 addition ------------------------------
  const pickAlone = (value: number) => {
    if (turn !== "alone" || aloneTries.wrong.includes(value)) return;
    if (value === aloneTotal) {
      solve();
      return;
    }
    const hint =
      value === 10 + aloneB
        ? t("movie.energyTray.aloneForgotSplit", { value, a: aloneA, b: aloneB })
        : t("movie.energyTray.aloneCountSlip", { a: aloneA });
    miss("alone", aloneTries, setAloneState, value, hint);
  };

  // --- Derive visual state purely from timeline & challenge runs --------------
  const onReal = now === "real";
  const onSecond = after("aloneIntro") && !after("recap");

  const trayHave = onReal || onSecond ? aloneA : a;
  const trayAdded = onReal
    ? aloneNeed
    : onSecond
      ? after("gotAlone")
        ? calm
          ? aloneNeed
          : Math.min(aloneNeed, Math.max(1, Math.ceil(since("gotAlone", 0.1, 0.7) * aloneNeed)))
        : 0
      : after("splitDone")
        ? need
        : after("move")
          ? move.moved
          : 0;

  const outsideCount = onReal
    ? aloneLeft
    : onSecond
      ? aloneB - trayAdded
      : after("arrive")
        ? b - trayAdded
        : 0;

  const showDock = onReal || (onSecond && after("aloneIntro")) || after("arrive");
  const rollProgress = onReal
    ? 1
    : onSecond
      ? show(easeOut(since("aloneIntro", 0.2, 0.75)))
      : show(easeOut(since("arrive", 0.2, 0.75)));

  const showSlotNumbers =
    now === "idea" || turn === "predict" || turn === "move" || now === "aloneIntro" || turn === "alone";
  const showOverflow = turn === "predict" && Boolean(predictTries.triedOverflow);
  const trayTotal = trayHave + trayAdded;
  const trayFull = trayTotal === 10 && !showOverflow;

  // Ali pose & celebration
  const celebrate = hop("goodPredict", 1) + hop("splitDone", 2) + hop("gotSum", 2) + hop("gotAlone", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt =
    now === "dontCount"
      ? at("dontCount")
      : now === "predict"
        ? at("predict")
        : now === "findSum"
          ? at("findSum")
          : now === "alone"
            ? at("alone")
            : -1;

  const centerX = X(258);
  const boardLeft = centerX - 118;
  const boardY = 18;

  const showSplitCard = after("arrive") && !after("recap");
  const cardA = onSecond ? aloneA : a;
  const cardB = onSecond ? aloneB : b;
  const cardShowSplit = onSecond ? true : after("idea");
  const cardSplitIn: number | "?" = onSecond
    ? after("gotAlone")
      ? aloneNeed
      : "?"
    : after("goodPredict")
      ? need
      : "?";
  const cardSplitOut: number | "?" = onSecond
    ? after("gotAlone")
      ? aloneLeft
      : "?"
    : after("splitDone")
      ? left
      : "?";
  const cardTotal: number | "?" = onSecond
    ? after("gotAlone")
      ? aloneTotal
      : "?"
    : after("gotSum")
      ? total
      : "?";

  const idleWall = calm ? 0 : wall;

  return (
    <SpaceStage
      view={view}
      wall={idleWall}
      camera={camera}
      palette={PALETTES.violet}
      X={X}
      planet={{ x: 358, y: 42, scale: 0.68 }}
    >
      {/* Launch bench */}
      <TrayBench view={view} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(64)}, ${334 - celebrate}) scale(0.92)`}>
        <Ali pose={pose} wall={idleWall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
        {now === "idea" && !calm && <IdeaBulb e={at("idea")} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {showSplitCard && (
        <MakeTenSplitCard
          x={centerX}
          y={boardY}
          a={cardA}
          b={cardB}
          splitIn={cardSplitIn}
          splitOut={cardSplitOut}
          total={cardTotal}
          showSplit={cardShowSplit}
          alpha={show(since("arrive", 0, 0.4))}
        />
      )}

      {(now === "recap" || now === "bye") && (
        <SkyBoard x={boardLeft} y={boardY} w={236} h={116} alpha={show(since("recap", 0, 0.4))}>
          <BigText x={centerX} y={boardY + 26} size={14.5} color="#FDE68A">
            {t("movie.energyTray.recapTitle")}
          </BigText>
          <text x={centerX} y={boardY + 54} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#86EFAC">
            {t("movie.energyTray.recapRule")}
          </text>
          <text x={centerX} y={boardY + 80} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {`${a} + ${b} = 10 + ${left} = ${total}`}
          </text>
          <text x={centerX} y={boardY + 102} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#93C5FD">
            {`${aloneA} + ${aloneB} = 10 + ${aloneLeft} = ${aloneTotal}`}
          </text>
        </SkyBoard>
      )}

      {onReal && (
        <SkyBoard x={boardLeft} y={boardY} w={236} h={116} alpha={show(since("real", 0, 0.4))}>
          <BigText x={centerX} y={boardY + 28} size={14.5} color="#FDE68A">
            {t("movie.energyTray.realTitle")}
          </BigText>
          <text x={centerX} y={boardY + 62} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {t("movie.energyTray.realLine1", { a: aloneA, b: aloneB })}
          </text>
          <text x={centerX} y={boardY + 90} textAnchor="middle" fontSize="13" fontWeight="800" fill="#86EFAC">
            {t("movie.energyTray.realLine2", { need: aloneNeed, left: aloneLeft, total: aloneTotal })}
          </text>
        </SkyBoard>
      )}

      {/* Hover rail with rolling / outside cells */}
      {showDock && outsideCount > 0 && (
        <OutsideCellDock
          x={centerX}
          y={146}
          count={outsideCount}
          label={t("movie.energyTray.outsideBadge", { count: outsideCount })}
          rollProgress={rollProgress}
          interactive={turn === "move"}
          moveLabel={t("movie.energyTray.moveCellAria")}
          onMoveCell={moveOneCell}
        />
      )}

      {/* Reused 10-slot Star Tray */}
      <StarTray
        x={centerX}
        y={TRAY_Y}
        have={trayHave}
        added={trayAdded}
        showSlotNumbers={showSlotNumbers}
        overflow={showOverflow}
      />

      {/* Slow "1, 2, 3, 4" counting misconception visual */}
      {now === "dontCount" && <SlowCountOverlay x={centerX} e={at("dontCount")} calm={calm} />}

      {/* Non-color tray fill pill on the bench */}
      <TrayStatusPill
        x={centerX}
        full={trayFull}
        text={
          trayFull
            ? t("movie.energyTray.trayFullBadge")
            : t("movie.energyTray.trayBadge", { count: trayTotal })
        }
      />

      {/* Gentle pointer hint during hands-on move */}
      {turn === "move" && !calm && move.moved === 0 && at("move") > 1.8 && (
        <HintHand x={centerX} y={182 + Math.sin(wall * 3) * 8} press={0.5 + 0.5 * Math.sin(wall * 3)} />
      )}

      {/* Celebrations */}
      {!calm && <Confetti e={at("splitDone")} x={centerX} y={TRAY_Y - 120} />}
      {!calm && <Confetti e={at("gotSum")} x={centerX} y={TRAY_Y - 120} />}
      {!calm && <Confetti e={at("gotAlone")} x={centerX} y={TRAY_Y - 120} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "predict" &&
        controls &&
        createPortal(
          <NumberButtons options={predictOptions} wrong={predictTries.wrong} onAnswer={pickPredict} />,
          controls
        )}

      {turn === "move" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-lg flex-wrap items-center justify-center gap-2 px-2 pb-3 short:pb-2">
            <span
              role="status"
              className="shrink-0 rounded-xl border border-indigo-400/40 bg-indigo-950/90 px-2.5 py-2 text-sm font-extrabold text-amber-200 tabular-nums sm:text-base short-wide:px-2 short-wide:text-xs"
            >
              {t("movie.energyTray.moveStatus", {
                inTray: a + move.moved,
                outside: b - move.moved,
              })}
            </span>
            <button
              type="button"
              onClick={moveOneCell}
              className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-2xl bg-[#34D399] px-3 text-sm font-extrabold text-[#0B1026] hover:bg-[#6EE7B7] sm:px-4 sm:text-base short-wide:px-2.5 short-wide:text-sm ${FOCUS}`}
            >
              <ArrowDown className="h-4 w-4 shrink-0 stroke-[3] sm:h-5 sm:w-5" aria-hidden="true" />
              {t("movie.energyTray.moveCell")}
            </button>
          </div>,
          controls
        )}

      {turn === "findSum" &&
        controls &&
        createPortal(
          <NumberButtons options={sumOptions} wrong={sumTries.wrong} onAnswer={pickSum} />,
          controls
        )}

      {turn === "alone" &&
        controls &&
        createPortal(
          <NumberButtons options={aloneOptions} wrong={aloneTries.wrong} onAnswer={pickAlone} />,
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
    poster: { cue: "idea", at: 1.2 },
  };
};

export const ENERGY_TRAY_MOVIE: LessonMovie = {
  ...makeMovie(ENERGY_NUMBERS[0]!, false),
  replays: ENERGY_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
