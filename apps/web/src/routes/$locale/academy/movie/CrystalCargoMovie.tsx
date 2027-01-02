import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Minus, PackageMinus, PackagePlus, Plus, Rocket as RocketIcon } from "lucide-react";
import type { AliPose } from "./Ali";
import { TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, HintHand, SceneButton, Tag } from "./props";
import {
  AnswerBubbles,
  cameraAt,
  Countdown,
  GROUND,
  IdeaBulb,
  LiftoffSmoke,
  AliActor,
  PALETTES,
  PuzzledMarks,
  Rocket,
  sceneClock,
  SpaceStage,
  type CameraShot,
  type QuizState,
} from "./stage";
import { backOut, type MovieCue } from "./timeline";

const INTRO_TOTAL = 14;
const INTRO_SIZE = 4;
const INTRO_BOXES = 3;
const INTRO_FROM = 2.0;
const INTRO_STEP = 1.1;

const CH1_TOTAL = 17;
const CH1_SIZE = 5;
const CH1_BOXES = 3;

const CH2_SIZE = 4;
const CH2_BOXES = 5;
const CH2_REM = 2;

const CH3_TOTAL = 19;
const CH3_SIZE = 6;
const CH3_BOXES = 3;
const CH3_REM = 1;
const MAX_BOXES = 6;
const MAX_REM = 9;

const LIFTOFF = 3.4;

const PACK_WORDS = [
  { en: "Four!", id: "Empat!" },
  { en: "Eight!", id: "Delapan!" },
  { en: "Twelve!", id: "Dua belas!" },
];

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: {
      en: "Hi, it's Ali! Welcome to the Aquaris cargo dock!",
      id: "Assalamualaikum, ini Ali! Selamat datang di dermaga kargo Akuaris!",
    },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "pile",
    say: {
      en: "We have fourteen star crystals. Each cargo box holds four crystals.",
      id: "Ada empat belas kristal bintang. Setiap kotak kargo muat empat kristal.",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "demo",
    say: {
      en: "Let's pack them four at a time!",
      id: "Ayo kita kemas empat demi empat!",
    },
    min: INTRO_FROM + INTRO_BOXES * INTRO_STEP + 1.5,
    words: [
      { at: 0.05, say: { en: "Pack them four at a time!", id: "Kemas empat demi empat!" } },
      ...PACK_WORDS.map((say, i) => ({ at: INTRO_FROM + i * INTRO_STEP, say })),
    ],
    sfx: PACK_WORDS.map((_, i) => ({ at: INTRO_FROM + i * INTRO_STEP, kind: "zip" as const, step: i * 2 })),
  },
  {
    id: "explain",
    say: {
      en: "Three full boxes and two left over! Two is less than four, so we can't fill another box.",
      id: "Tiga kotak penuh dan sisa dua! Dua lebih kecil dari empat, jadi tak bisa jadi kotak penuh lagi.",
    },
    min: 5.5,
    sfx: [{ at: 0.2, kind: "idea" }, { at: 2.2, kind: "tada" }],
  },
  {
    id: "pack",
    turn: true,
    say: {
      en: "Your turn! Pack seventeen crystals into boxes of five!",
      id: "Giliranmu! Kemas tujuh belas kristal ke kotak isi lima!",
    },
  },
  {
    id: "packed17",
    say: {
      en: "Awesome! Seventeen divided by five is three boxes, remainder two!",
      id: "Hebat! Tujuh belas dibagi lima sama dengan tiga kotak, sisa dua!",
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "quizRem",
    turn: true,
    say: {
      en: "Now twenty-two crystals go in boxes of four. Five full boxes use twenty. What is the remainder?",
      id: "Sekarang dua puluh dua kristal di kotak isi empat. Lima kotak penuh pakai dua puluh. Berapa sisanya?",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "remRight",
    say: {
      en: "Spot on! Twenty-two divided by four is five, remainder two!",
      id: "Tepat sekali! Dua puluh dua dibagi empat sama dengan lima, sisa dua!",
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.4, kind: "idea" }],
  },
  {
    id: "shipForm",
    turn: true,
    say: {
      en: "Last job! Pack nineteen crystals into boxes of six. Set the full boxes and leftover, then ship!",
      id: "Tugas terakhir! Kemas sembilan belas kristal ke kotak isi enam. Atur kotak penuh dan sisa, lalu kirim!",
    },
  },
  {
    id: "shipRight",
    say: {
      en: "Three boxes of six make eighteen, plus one leftover makes nineteen!",
      id: "Tiga kotak isi enam jadi delapan belas, tambah sisa satu jadi sembilan belas!",
    },
    min: 4.6,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "launch",
    say: {
      en: "Cargo loaded! Three, two, one... blast off!",
      id: "Kargo siap! Tiga, dua, satu... meluncur!",
    },
    min: 6.4,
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
    say: {
      en: "Remember: the remainder is always smaller than the box size! See you!",
      id: "Ingat ya, sisa selalu lebih kecil dari isi satu kotak! Dadah!",
    },
    min: 5.2,
    sfx: [{ at: 0.4, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.3, 145, 228],
  pile: [1.05, 198, 220],
  demo: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  pile: { right: 95, look: { x: 1, y: 0.5 } },
  demo: { right: 85, look: { x: 1, y: -0.3 } },
  explain: { right: 145, mood: "wow", look: { x: 1, y: -0.4 } },
  pack: { right: 75, look: { x: 1, y: -0.2 } },
  packed17: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.4 } },
  quizRem: { left: 135, mood: "puzzled", look: { x: 1, y: -0.3 } },
  remRight: { left: 145, right: 145, look: { x: 1, y: -0.3 } },
  shipForm: { right: 75, look: { x: 1, y: -0.2 } },
  shipRight: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.3 } },
  launch: { left: 40, right: 135, mood: "wow", look: { x: 0.9, y: -0.9 } },
};

const CRYSTAL_COLORS = ["#22D3EE", "#67E8F9", "#E879F9", "#38BDF8"];

/** Faceted glowing star crystal centered on (x, y). */
function StarCrystal({ x, y, r = 9, tone = 0 }: { x: number; y: number; r?: number; tone?: number }) {
  const fill = CRYSTAL_COLORS[tone % CRYSTAL_COLORS.length]!;
  return (
    <g transform={`translate(${x} ${y})`}>
      <polygon
        points={`0,${-r} ${r * 0.72},${-r * 0.28} ${r * 0.55},${r * 0.85} ${-r * 0.55},${r * 0.85} ${-r * 0.72},${-r * 0.28}`}
        fill={fill}
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <polygon
        points={`0,${-r * 0.75} ${r * 0.3},${-r * 0.15} 0,${r * 0.45} ${-r * 0.3},${-r * 0.15}`}
        fill="#FFFFFF"
        opacity="0.45"
      />
    </g>
  );
}

/** Aquaris cargo box centered horizontally at x, standing on bottom y. */
function CargoBox({
  x,
  y,
  capacity,
  sealed,
  compact = false,
  mystery = false,
}: {
  x: number;
  y: number;
  capacity: number;
  sealed: boolean;
  compact?: boolean;
  mystery?: boolean;
}) {
  const w = compact ? 52 : 68;
  const h = compact ? 42 : 52;
  const cols = capacity <= 4 ? 2 : 3;
  const slotR = compact ? 5.2 : 6.4;
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect
        x={-w / 2}
        y={-h}
        width={w}
        height={h}
        rx="8"
        fill={sealed ? "#0F766E" : "#1E293B"}
        stroke={mystery ? "#FBBF24" : sealed ? "#34D399" : "#60A5FA"}
        strokeWidth={sealed || mystery ? 3 : 2}
        strokeDasharray={sealed ? undefined : "5 3"}
      />
      {sealed ? <rect x={-w / 2 + 2} y={-h - 4} width={w - 4} height="8" rx="4" fill="#FBBF24" /> : null}
      {mystery ? (
        <text y={-h / 2 + 7} textAnchor="middle" fontSize="22" fontWeight="800" fill="#FBBF24">
          ?
        </text>
      ) : (
        Array.from({ length: capacity }, (_, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const rows = Math.ceil(capacity / cols);
          const sx = (col - (cols - 1) / 2) * (compact ? 16 : 18);
          const sy = -h / 2 + (row - (rows - 1) / 2) * (compact ? 14 : 18) + (sealed ? 2 : 0);
          return sealed ? (
            <StarCrystal key={i} x={sx} y={sy} r={slotR} tone={i} />
          ) : (
            <circle key={i} cx={sx} cy={sy} r={slotR * 0.78} fill="#FFFFFF" fillOpacity="0.12" />
          );
        })
      )}
    </g>
  );
}

const BTN =
  "inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#6366F1] px-3 text-sm font-extrabold text-white hover:bg-[#818CF8] focus-visible:outline-3 focus-visible:outline-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-40";

function PackControls({
  boxes,
  onPack,
  onUnpack,
  onDone,
}: {
  boxes: number;
  onPack: () => void;
  onUnpack: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <button type="button" className={BTN} onClick={onPack}>
        <PackagePlus className="h-4 w-4" aria-hidden="true" />
        {t("movie.crystals.packBox")}
      </button>
      <button type="button" className={BTN} disabled={boxes <= 0} onClick={onUnpack}>
        <PackageMinus className="h-4 w-4" aria-hidden="true" />
        {t("movie.crystals.unpackBox")}
      </button>
      <button
        type="button"
        onClick={onDone}
        className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-4 text-sm font-extrabold text-[#111827] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]"
      >
        {t("movie.crystals.done")}
      </button>
    </div>
  );
}

function ShipControls({
  boxes,
  rem,
  onBoxes,
  onRem,
  onShip,
}: {
  boxes: number;
  rem: number;
  onBoxes: (n: number) => void;
  onRem: (n: number) => void;
  onShip: () => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-end justify-center gap-2.5 px-3 pb-3 sm:gap-5 short:gap-1.5 short:pb-2 short-wide:px-2">
      <TapHere buttons />
      <div className="grid grid-cols-2 gap-1.5">
        <span className="col-span-2 text-center text-xs leading-none font-extrabold">{t("movie.crystals.boxesLabel")}</span>
        <button type="button" className={BTN} aria-label={t("movie.crystals.lessBoxes")} disabled={boxes <= 0} onClick={() => onBoxes(boxes - 1)}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" className={BTN} aria-label={t("movie.crystals.moreBoxes")} disabled={boxes >= MAX_BOXES} onClick={() => onBoxes(boxes + 1)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <span className="col-span-2 text-center text-xs leading-none font-extrabold">{t("movie.crystals.leftLabel")}</span>
        <button type="button" className={BTN} aria-label={t("movie.crystals.lessLeft")} disabled={rem <= 0} onClick={() => onRem(rem - 1)}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" className={BTN} aria-label={t("movie.crystals.moreLeft")} disabled={rem >= MAX_REM} onClick={() => onRem(rem + 1)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        onClick={onShip}
        className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-4 text-sm font-extrabold text-[#111827] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]"
      >
        <RocketIcon className="h-4 w-4" aria-hidden="true" />
        {t("movie.crystals.ship")}
      </button>
    </div>
  );
}

type PackState = { run?: number; boxes: number; touched: boolean };
type ShipState = { run?: number; boxes: number; rem: number; misses: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [packState, setPack] = useState<PackState>({ boxes: 0, touched: false });
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const [shipState, setShip] = useState<ShipState>({ boxes: 0, rem: 0, misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  // --- Challenge 1: pack 17 into boxes of 5 -------------------------------
  const packFresh = packState.run === runs.pack;
  const packedBoxes = at("packed17") >= 0 ? CH1_BOXES : packFresh ? packState.boxes : 0;
  const packLeft = CH1_TOTAL - packedBoxes * CH1_SIZE;
  const packTouched = packFresh && packState.touched;

  const packOneBox = () => {
    if (turn !== "pack") return;
    if (packLeft < CH1_SIZE) {
      sfx("oops");
      react(t("movie.crystals.notEnoughForBox", { left: packLeft, size: CH1_SIZE }));
      return;
    }
    const next = packedBoxes + 1;
    setPack({ run: runs.pack, boxes: next, touched: true });
    sfx("zip", next * 2);
    speak(String(next));
  };

  const unpackOneBox = () => {
    if (turn !== "pack" || packedBoxes <= 0) return;
    const next = packedBoxes - 1;
    setPack({ run: runs.pack, boxes: next, touched: true });
    sfx("pop", next);
    speak(String(next));
  };

  const donePacking = () => {
    if (turn !== "pack") return;
    if (packedBoxes === CH1_BOXES) {
      solve();
      return;
    }
    sfx("oops");
    if (packedBoxes === 0) react(t("movie.crystals.nonePacked"));
    else react(t("movie.crystals.canPackMore", { left: packLeft, size: CH1_SIZE }));
  };

  // --- Challenge 2: remainder of 22 ÷ 4 -----------------------------------
  const wrongQuiz = quizState.run === runs.quizRem ? quizState.wrong : [];
  const answerQuiz = (value: number) => {
    if (turn !== "quizRem" || wrongQuiz.includes(value)) return;
    if (value === CH2_REM) {
      solve();
      return;
    }
    setQuiz({ run: runs.quizRem, wrong: [...wrongQuiz, value], at: wall });
    sfx("oops");
    react(t(value === 6 ? "movie.crystals.remTooBig" : "movie.crystals.thatIsBoxes"));
  };

  // --- Challenge 3: ship form for 19 ÷ 6 ----------------------------------
  const shipFresh = shipState.run === runs.shipForm;
  const shipBoxes = at("shipRight") >= 0 ? CH3_BOXES : shipFresh ? shipState.boxes : 0;
  const shipRem = at("shipRight") >= 0 ? CH3_REM : shipFresh ? shipState.rem : 0;
  const shipMisses = shipFresh ? shipState.misses : 0;
  const shipTotal = shipBoxes * CH3_SIZE + shipRem;

  const setShipBoxes = (n: number) => {
    if (turn !== "shipForm") return;
    const clamped = Math.min(MAX_BOXES, Math.max(0, n));
    if (clamped !== shipBoxes) sfx("zip", clamped);
    setShip({ run: runs.shipForm, boxes: clamped, rem: shipRem, misses: shipMisses });
  };
  const setShipRem = (n: number) => {
    if (turn !== "shipForm") return;
    const clamped = Math.min(MAX_REM, Math.max(0, n));
    if (clamped !== shipRem) sfx("pop", clamped);
    setShip({ run: runs.shipForm, boxes: shipBoxes, rem: clamped, misses: shipMisses });
  };
  const submitShip = () => {
    if (turn !== "shipForm") return;
    if (shipBoxes === CH3_BOXES && shipRem === CH3_REM) {
      solve();
      return;
    }
    const misses = shipMisses + 1;
    setShip({ run: runs.shipForm, boxes: shipBoxes, rem: shipRem, misses });
    sfx("oops");
    if (misses >= 3) {
      react(t("movie.crystals.hint19"));
    } else if (shipTotal === CH3_TOTAL && shipRem >= CH3_SIZE) {
      react(t("movie.crystals.remNotSmaller", { boxes: shipBoxes, rem: shipRem, size: CH3_SIZE, target: CH3_TOTAL }));
    } else if (shipBoxes === CH3_REM && shipRem === CH3_BOXES) {
      react(t("movie.crystals.swapped"));
    } else if (shipTotal < CH3_TOTAL) {
      react(t("movie.crystals.tooFewTotal", { boxes: shipBoxes, rem: shipRem, total: shipTotal, target: CH3_TOTAL, size: CH3_SIZE }));
    } else {
      react(t("movie.crystals.tooManyTotal", { boxes: shipBoxes, rem: shipRem, total: shipTotal, target: CH3_TOTAL, size: CH3_SIZE }));
    }
  };

  // --- Shared visual timing -----------------------------------------------
  const introPacked =
    at("explain") >= 0
      ? INTRO_BOXES
      : now === "demo"
        ? PACK_WORDS.filter((_, i) => since("demo", INTRO_FROM + i * INTRO_STEP, 0.25) >= 1).length
        : 0;
  const introLeft = INTRO_TOTAL - introPacked * INTRO_SIZE;

  const isIntro = at("pack") < 0;
  const isCh1 = at("pack") >= 0 && at("quizRem") < 0;
  const isCh2 = at("quizRem") >= 0 && at("shipForm") < 0;
  const isCh3 = at("shipForm") >= 0 && at("launch") < 0;
  const isFinale = at("launch") >= 0;

  const shelfXs = [X(178), X(256), X(334)];
  const climb = since("launch", LIFTOFF, 2.4) ** 2;
  const rocketX = X(304);
  const rocketY = GROUND + 8 - climb * 760;
  const flame = climb > 0 && climb < 1 ? 1.5 : 0;
  const quake = !calm && at("launch") > LIFTOFF && at("launch") < LIFTOFF + 2 ? 4 : 0;
  const jump = hop("packed17", 3) + hop("remRight", 3) + hop("shipRight", 5);

  // Loose crystal layout helper centered around X(256), y=322..374.
  const renderLooseCrystals = (count: number, centerX: number, topY: number, perRow = 7) =>
    Array.from({ length: count }, (_, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const inThisRow = Math.min(perRow, count - row * perRow);
      const cx = centerX + (col - (inThisRow - 1) / 2) * 28;
      const cy = topY + row * 30;
      return <StarCrystal key={i} x={cx} y={cy} r={10} tone={i} />;
    });

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.aquaris} X={X} quake={quake} planet={{ x: 350, y: 46, scale: 0.58 }}>
      {/* Intro & Challenge 1 shelf of 3 cargo boxes + loose mat */}
      {isIntro || isCh1 ? (
        <g>
          {isCh1 ? (
            <Tag x={X(256)} y={64} text="17 ÷ 5 = ?" color="#FBBF24" scale={1.1 * backOut(since("pack", 0.2, 0.4))} />
          ) : at("pile") >= 0 ? (
            <Tag x={X(256)} y={64} text="14 ÷ 4 = ?" color="#22D3EE" scale={backOut(since("pile", 0.2, 0.4))} />
          ) : null}

          {shelfXs.map((bx, i) => {
            const sealed = isIntro ? i < introPacked : i < packedBoxes;
            const cap = isIntro ? INTRO_SIZE : CH1_SIZE;
            if (turn === "pack") {
              return (
                <SceneButton key={i} label={sealed ? t("movie.crystals.unpackBox") : t("movie.crystals.packBox")} onPress={sealed ? unpackOneBox : packOneBox}>
                  <rect x={bx - 38} y="92" width="76" height="62" fill="transparent" />
                  <CargoBox x={bx} y={148} capacity={cap} sealed={sealed} />
                </SceneButton>
              );
            }
            return <CargoBox key={i} x={bx} y={148} capacity={cap} sealed={sealed} />;
          })}

          {turn === "pack" && !packTouched && at("pack") > 1.2 ? (
            <g transform={`translate(${shelfXs[0]!} 130) scale(0.75)`}>
              <HintHand x={0} y={0} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
            </g>
          ) : null}

          {/* Dock mat with remaining loose crystals */}
          <rect x={X(256) - 128} y="302" width="256" height="84" rx="16" fill="#0B2242" stroke="#38BDF8" strokeOpacity="0.6" strokeWidth="2.5" />
          {renderLooseCrystals(isIntro ? introLeft : packLeft, X(256), (isIntro ? introLeft : packLeft) <= 7 ? 344 : 328, 9)}

          {now === "explain" ? (
            <Tag x={X(256)} y={208} text={t("movie.crystals.eqRem", { a: 14, b: 4, q: 3, r: 2 })} color="#34D399" scale={backOut(since("explain", 0.3, 0.45))} />
          ) : null}
          {turn === "pack" ? (
            <g role="status">
              <Tag x={X(256)} y={208} text={t("movie.crystals.packStatus", { boxes: packedBoxes, left: packLeft })} color="#FBBF24" scale={0.9} />
            </g>
          ) : null}
          {now === "packed17" ? (
            <Tag x={X(256)} y={208} text={t("movie.crystals.eqRem", { a: 17, b: 5, q: 3, r: 2 })} color="#34D399" scale={1.08 * backOut(since("packed17", 0.2, 0.4))} />
          ) : null}
        </g>
      ) : null}

      {/* Challenge 2: 22 ÷ 4 = 5 R ? */}
      {isCh2 ? (
        <g>
          <Tag x={X(256)} y={64} text={t("movie.crystals.quizTag")} color="#FBBF24" scale={0.96 * backOut(since("quizRem", 0.2, 0.4))} />
          {[X(186), X(248), X(310)].map((bx, i) => (
            <CargoBox key={i} x={bx} y={134} capacity={CH2_SIZE} sealed compact />
          ))}
          {[X(217), X(279)].map((bx, i) => (
            <CargoBox key={i + 3} x={bx} y={190} capacity={CH2_SIZE} sealed compact />
          ))}
          {now === "remRight" ? (
            <g>
              <StarCrystal x={X(336)} y={168} r={10} tone={0} />
              <StarCrystal x={X(362)} y={168} r={10} tone={2} />
            </g>
          ) : (
            <CargoBox x={X(348)} y={190} capacity={CH2_SIZE} sealed={false} compact mystery />
          )}
          {now === "remRight" ? (
            <Tag x={X(256)} y={232} text={t("movie.crystals.eqRem", { a: 22, b: 4, q: 5, r: 2 })} color="#34D399" scale={1.06 * backOut(since("remRight", 0.2, 0.4))} />
          ) : null}
        </g>
      ) : null}

      {/* Challenge 3: 19 ÷ 6 = ? boxes, ? leftover */}
      {isCh3 ? (
        <g>
          <Tag x={X(256)} y={60} text="19 ÷ 6 = ?" color="#FBBF24" scale={1.08 * backOut(since("shipForm", 0.2, 0.4))} />
          {Array.from({ length: Math.min(MAX_BOXES, shipBoxes) }, (_, i) => {
            const col = i % 3;
            const row = Math.floor(i / 3);
            return <CargoBox key={i} x={X(186 + col * 70)} y={128 + row * 54} capacity={CH3_SIZE} sealed compact />;
          })}
          {shipBoxes === 0 ? (
            <CargoBox x={X(256)} y={142} capacity={CH3_SIZE} sealed={false} />
          ) : null}
          <g role="status">
            <Tag
              x={X(256)}
              y={222}
              text={`${shipBoxes} × ${CH3_SIZE} + ${shipRem} = ${shipTotal}`}
              color={now === "shipRight" ? "#34D399" : "#22D3EE"}
              scale={1.05}
            />
          </g>
          <rect x={X(256) - 128} y="302" width="256" height="78" rx="16" fill="#0B2242" stroke="#38BDF8" strokeOpacity="0.6" strokeWidth="2.5" />
          {renderLooseCrystals(shipRem, X(256), shipRem <= 7 ? 342 : 326, 9)}
        </g>
      ) : null}

      {/* Finale: rocket launch */}
      {isFinale ? (
        <g>
          <ellipse cx={rocketX} cy={GROUND + 10} rx="52" ry="10" fill="#0B1026" opacity="0.4" />
          {climb < 1 ? (
            <g transform={`translate(${rocketX + (flame > 0 ? Math.sin(wall * 60) * 1.5 : 0)} ${rocketY}) scale(.62)`}>
              <Rocket flame={flame} wall={wall} screen="19">
                <StarCrystal x={-22} y={-120} r={11} tone={0} />
                <StarCrystal x={0} y={-120} r={11} tone={2} />
                <StarCrystal x={22} y={-120} r={11} tone={1} />
              </Rocket>
            </g>
          ) : null}
          <LiftoffSmoke e={at("launch") - LIFTOFF} x={rocketX} y={GROUND + 6} size={0.75} />
          {now === "launch" ? <Countdown e={at("launch")} x={X(185)} y={148} /> : null}
          {now === "bye" ? (
            <Tag x={X(200)} y={120} text={t("movie.crystals.recap")} color="#FBBF24" scale={0.94 * backOut(since("bye", 0.5, 0.45))} />
          ) : null}
        </g>
      ) : null}

      {/* Ali */}
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
        {now === "explain" ? <IdeaBulb e={at("explain")} wall={wall} /> : null}
        {now === "quizRem" ? <PuzzledMarks e={at("quizRem")} wall={wall} /> : null}
      </AliActor>

      {/* Challenge 2 bubbles */}
      {turn === "quizRem" ? (
        <AnswerBubbles
          options={[6, CH2_REM, CH2_BOXES]}
          xs={[84, 200, 316].map(X)}
          y={368}
          r={38}
          e={at("quizRem")}
          wall={wall}
          calm={calm}
          wrong={wrongQuiz}
          wrongAt={quizState.at}
          onAnswer={answerQuiz}
        />
      ) : null}

      {/* Portaled accessible controls */}
      {turn === "pack" && controls
        ? createPortal(<PackControls boxes={packedBoxes} onPack={packOneBox} onUnpack={unpackOneBox} onDone={donePacking} />, controls)
        : null}
      {turn === "shipForm" && controls
        ? createPortal(<ShipControls boxes={shipBoxes} rem={shipRem} onBoxes={setShipBoxes} onRem={setShipRem} onShip={submitShip} />, controls)
        : null}

      <Confetti e={calm ? 0 : at("packed17") - 0.05} x={X(256)} y={145} />
      <Confetti e={calm ? 0 : at("remRight") - 0.05} x={X(256)} y={175} />
      <Confetti e={calm ? 0 : at("shipRight") - 0.05} x={X(256)} y={160} />
    </SpaceStage>
  );
}

export const CRYSTAL_CARGO_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "explain", at: 1.5 } };
