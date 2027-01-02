import { useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Minus, Plus } from "lucide-react";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, HintHand, SceneButton, Tag } from "./props";
import {
  AnswerBubbles,
  cameraAt,
  flight,
  AliActor,
  PuzzledMarks,
  sceneClock,
  SpaceStage,
  type CameraShot,
  type Palette,
  type QuizState,
} from "./stage";
import { backOut, clamp01, easeInOut, lerp, type MovieCue } from "./timeline";

const PALETTE: Palette = {
  sky: ["#1C0F38", "#5B2168", "#E06C88"],
  hill: "#7A2E6F",
  ground: ["#9D447B", "#4A1C54"],
  crater: "#3B1544",
  shine: "#C46D9E",
  planet: ["#FDE68A", "#FB7185"],
};

const DEMO_TOTAL = 12;
const DEMO_TAKE = 3;
const DEMO_FROM = 2.6;
const DEMO_STEP = 1.05;

const PEEL_TOTAL = 14;
const PEEL_TARGET = 4;

const QUIZ_TOTAL = 13;
const QUIZ_TAKE = 5;
const QUIZ_ANS = QUIZ_TOTAL - QUIZ_TAKE; // 8
const QUIZ_OPTIONS = [18, QUIZ_ANS, 9];
const QUIZ_STEP = 0.9;
const QUIZ_FROM = 1.1;

const HOP_START = 15;
const HOP_TAKE = 6;
const HOP_ANS = HOP_START - HOP_TAKE; // 9
const TRACK_MIN = 6;
const TRACK_MAX = 16;

const COUNT_DOWN_DEMO = [
  { en: "Eleven", id: "Sebelas" },
  { en: "Ten", id: "Sepuluh" },
  { en: "Nine!", id: "Sembilan!" },
];
const COUNT_DOWN_QUIZ = [
  { en: "Twelve", id: "Dua belas" },
  { en: "Eleven", id: "Sebelas" },
  { en: "Ten", id: "Sepuluh" },
  { en: "Nine", id: "Sembilan" },
  { en: "Eight!", id: "Delapan!" },
];

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: {
      en: "Hi, it's Ali! Look at my shiny space sticker board.",
      id: "Assalamualaikum, ini Ali! Lihat papan stiker antariksaku yang berkilau.",
    },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "show",
    say: {
      en: "I have twelve stickers. A friend asks for three of them!",
      id: "Aku punya dua belas stiker. Seorang teman minta tiga stiker!",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "demo",
    say: {
      en: "Count backwards with me as we take three away!",
      id: "Hitung mundur bersamaku saat kita ambil tiga stiker!",
    },
    min: DEMO_FROM + DEMO_TAKE * DEMO_STEP + 1.8,
    words: [
      { at: 0.05, say: { en: "Count backwards with me!", id: "Hitung mundur bersamaku!" } },
      ...COUNT_DOWN_DEMO.map((say, i) => ({ at: DEMO_FROM + i * DEMO_STEP, say })),
    ],
    sfx: COUNT_DOWN_DEMO.map((_, i) => ({ at: DEMO_FROM + i * DEMO_STEP, kind: "pop" as const, step: 8 - i * 2 })),
  },
  {
    id: "peel",
    turn: true,
    say: {
      en: "Your turn! There are fourteen stickers. Give four to the gift box!",
      id: "Giliranmu! Ada empat belas stiker. Berikan empat ke kotak kado!",
    },
  },
  {
    id: "tenLeft",
    say: {
      en: "Nice! Fourteen minus four leaves one full row of ten stickers!",
      id: "Mantap! Empat belas dikurangi empat menyisakan satu baris penuh sepuluh stiker!",
    },
    min: 4.5,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.4, kind: "idea" }],
  },
  {
    id: "quiz",
    turn: true,
    say: {
      en: "What if we have thirteen stickers and give away five? Tap the answer!",
      id: "Bagaimana kalau ada tiga belas stiker lalu diberikan lima? Sentuh jawabannya!",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "quizRight",
    say: {
      en: "Yes! Hop back five times from thirteen to land on eight!",
      id: "Betul! Lompat mundur lima kali dari tiga belas sampai mendarat di delapan!",
    },
    min: QUIZ_FROM + QUIZ_TAKE * QUIZ_STEP + 1.6,
    words: [
      { at: 0.05, say: { en: "Yes! Hop back from thirteen!", id: "Betul! Lompat mundur dari tiga belas!" } },
      ...COUNT_DOWN_QUIZ.map((say, i) => ({ at: QUIZ_FROM + i * QUIZ_STEP, say })),
    ],
    sfx: [{ at: 0.05, kind: "tada" }, ...COUNT_DOWN_QUIZ.map((_, i) => ({ at: QUIZ_FROM + i * QUIZ_STEP, kind: "pop" as const, step: 8 - i }))],
  },
  {
    id: "hopBack",
    turn: true,
    say: {
      en: "Last one! Start at fifteen and hop back six steps. Where do you land?",
      id: "Terakhir! Mulai dari lima belas lalu lompat mundur enam langkah. Berhenti di mana?",
    },
  },
  {
    id: "celebrate",
    say: {
      en: "Spot on! Fifteen minus six equals nine stickers left!",
      id: "Tepat sekali! Lima belas dikurangi enam sama dengan sembilan stiker tersisa!",
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.5, kind: "zip" }],
  },
  {
    id: "bye",
    say: {
      en: "Remember: taking away means counting back. See you soon!",
      id: "Ingat ya, mengurangi itu menghitung mundur. Sampai jumpa!",
    },
    min: 4.8,
    sfx: [{ at: 0.4, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.3, 145, 228],
  show: [1.05, 196, 220],
  demo: [1, 200, 220],
  peel: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  show: { right: 105, look: { x: 1, y: -0.5 } },
  demo: { right: 85, look: { x: 1, y: -0.3 } },
  peel: { right: 70, look: { x: 1, y: -0.2 } },
  tenLeft: { left: 145, right: 145, mood: "wow", look: { x: 0.8, y: -0.5 } },
  quiz: { left: 135, mood: "puzzled", look: { x: 1, y: -0.2 } },
  quizRight: { left: 145, right: 145, look: { x: 1, y: 0.5 } },
  hopBack: { right: 65, look: { x: 1, y: 0.6 } },
  celebrate: { left: 150, right: 150, mood: "wow", look: { x: 0.8, y: 0.2 } },
};

const STICKER_COLORS = ["#FBBF24", "#22D3EE", "#FB7185", "#A78BFA", "#34D399"];

/** Small illustrated space sticker centered on (x, y). */
function SpaceSticker({ x, y, i, size = 7.2, dim = false }: { x: number; y: number; i: number; size?: number; dim?: boolean }) {
  const color = dim ? "#475569" : STICKER_COLORS[i % STICKER_COLORS.length]!;
  const kind = i % 4;
  return (
    <g transform={`translate(${x} ${y})`} opacity={dim ? 0.35 : 1}>
      <circle r={size + 1.5} fill={dim ? "#1E293B" : "#0B1026"} stroke={color} strokeWidth="1.8" />
      {kind === 0 ? (
        <path
          d={`M0 ${-size * 0.72} L${size * 0.22} ${-size * 0.22} L${size * 0.72} ${-size * 0.14} L${size * 0.34} ${size * 0.2} L${size * 0.44} ${size * 0.7} L0 ${size * 0.42} L${-size * 0.44} ${size * 0.7} L${-size * 0.34} ${size * 0.2} L${-size * 0.72} ${-size * 0.14} L${-size * 0.22} ${-size * 0.22} Z`}
          fill={color}
        />
      ) : kind === 1 ? (
        <path d={`M${size * 0.12} ${-size * 0.62} A${size * 0.58} ${size * 0.58} 0 1 0 ${size * 0.12} ${size * 0.62} A${size * 0.42} ${size * 0.42} 0 1 1 ${size * 0.12} ${-size * 0.62} Z`} fill={color} />
      ) : kind === 2 ? (
        <g>
          <circle r={size * 0.42} fill={color} />
          <ellipse rx={size * 0.75} ry={size * 0.2} fill="none" stroke="#FFFBEB" strokeWidth="1.3" transform="rotate(-22)" />
        </g>
      ) : (
        <polygon points={`0,${-size * 0.68} ${size * 0.55},0 0,${size * 0.68} ${-size * 0.55},0`} fill={color} />
      )}
    </g>
  );
}

/** 10-frame board position for sticker index `i` (0..19) centered around (boardX, boardY). */
function slotPos(i: number, boardX: number, boardY: number) {
  const col = i % 10;
  const row = Math.floor(i / 10);
  const gap = col >= 5 ? 6 : 0;
  return {
    x: boardX - 98 + col * 19 + gap + 9.5,
    y: boardY + 18 + row * 32,
  };
}

/** Gift box that collects given-away stickers, anchored at bottom center (0, 0). */
function GiftBox({ count, pulse = 0 }: { count: number; pulse?: number }) {
  return (
    <g transform={`scale(${1 + pulse * 0.08})`}>
      <ellipse cx="0" cy="4" rx="34" ry="7" fill="#0B1026" opacity="0.4" />
      <rect x="-28" y="-44" width="56" height="44" rx="7" fill="#EC4899" stroke="#FBCFE8" strokeWidth="2.5" />
      <rect x="-5" y="-44" width="10" height="44" fill="#FBBF24" />
      <rect x="-32" y="-54" width="64" height="14" rx="5" fill="#F472B6" stroke="#FFFFFF" strokeWidth="2" />
      <rect x="-6" y="-54" width="12" height="14" fill="#FBBF24" />
      <path d="M0 -54 C-14 -69 -22 -58 -8 -54 M0 -54 C14 -69 22 -58 8 -54" fill="none" stroke="#FDE047" strokeWidth="4" strokeLinecap="round" />
      <circle cx="0" cy="-21" r="14" fill="#0B1026" stroke="#FBBF24" strokeWidth="2.5" />
      <text y="-16" textAnchor="middle" fontSize="17" fontWeight="800" fill="#FBBF24">
        {count}
      </text>
    </g>
  );
}

const CONTROL_BTN =
  "inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#6366F1] px-3 text-sm font-extrabold text-white hover:bg-[#818CF8] focus-visible:outline-3 focus-visible:outline-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-40";

function PeelControls({
  given,
  max,
  onGive,
  onReturn,
  onCheck,
}: {
  given: number;
  max: number;
  onGive: () => void;
  onReturn: () => void;
  onCheck: () => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <button type="button" className={CONTROL_BTN} disabled={given >= max} onClick={onGive}>
        <Minus className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.giveOne")}
      </button>
      <button type="button" className={CONTROL_BTN} disabled={given <= 0} onClick={onReturn}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.putBack")}
      </button>
      <button
        type="button"
        onClick={onCheck}
        className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-4 text-sm font-extrabold text-[#111827] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]"
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.check")}
      </button>
    </div>
  );
}

function TrackControls({
  pos,
  onBack,
  onForward,
  onCheck,
}: {
  pos: number;
  onBack: () => void;
  onForward: () => void;
  onCheck: () => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 pb-3 short:gap-1.5 short:pb-2 short-wide:px-2">
      <button type="button" className={CONTROL_BTN} disabled={pos <= TRACK_MIN} onClick={onBack}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.hopBack")}
      </button>
      <button type="button" className={CONTROL_BTN} disabled={pos >= TRACK_MAX} onClick={onForward}>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.hopForward")}
      </button>
      <button
        type="button"
        onClick={onCheck}
        className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-4 text-sm font-extrabold text-[#111827] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#FBBF24)]"
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        {t("movie.stickers.check")}
      </button>
    </div>
  );
}

type PeelState = { run?: number; taken: number[]; at: number };
type HopState = { run?: number; pos: number; touched: boolean; misses: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [peelState, setPeel] = useState<PeelState>({ taken: [], at: -9 });
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const [hopState, setHop] = useState<HopState>({ pos: HOP_START, touched: false, misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  // --- Challenge 1: peel 4 stickers from 14 -------------------------------
  const peelFresh = peelState.run === runs.peel;
  const takenList =
    at("tenLeft") >= 0
      ? [13, 12, 11, 10]
      : peelFresh
        ? peelState.taken
        : [];
  const givenCount = takenList.length;

  const giveSticker = (idx?: number) => {
    if (turn !== "peel" || givenCount >= PEEL_TOTAL) return;
    const pick =
      idx !== undefined && !takenList.includes(idx)
        ? idx
        : Array.from({ length: PEEL_TOTAL }, (_, i) => PEEL_TOTAL - 1 - i).find((i) => !takenList.includes(i));
    if (pick === undefined) return;
    const next = [...takenList, pick];
    setPeel({ run: runs.peel, taken: next, at: wall });
    sfx("pop", 9 - Math.min(8, next.length));
    speak(String(PEEL_TOTAL - next.length));
  };

  const returnSticker = () => {
    if (turn !== "peel" || givenCount <= 0) return;
    const next = takenList.slice(0, -1);
    setPeel({ run: runs.peel, taken: next, at: wall });
    sfx("pop", next.length);
    speak(String(PEEL_TOTAL - next.length));
  };

  const checkPeel = () => {
    if (turn !== "peel") return;
    if (givenCount === PEEL_TARGET) {
      solve();
      return;
    }
    sfx("oops");
    if (givenCount === 0) react(t("movie.stickers.noneGiven"));
    else if (givenCount < PEEL_TARGET)
      react(t("movie.stickers.tooFew", { given: givenCount, target: PEEL_TARGET }));
    else
      react(t("movie.stickers.tooMany", { given: givenCount, extra: givenCount - PEEL_TARGET, target: PEEL_TARGET }));
  };

  // --- Challenge 2: 13 - 5 quiz -------------------------------------------
  const wrong = quizState.run === runs.quiz ? quizState.wrong : [];
  const answerQuiz = (value: number) => {
    if (turn !== "quiz" || wrong.includes(value)) return;
    if (value === QUIZ_ANS) {
      solve();
      return;
    }
    setQuiz({ run: runs.quiz, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === 18 ? "movie.stickers.addedInstead" : "movie.stickers.countedStart"));
  };

  // --- Challenge 3: hop back 6 from 15 ------------------------------------
  const hopFresh = hopState.run === runs.hopBack;
  const currentPos = at("celebrate") >= 0 ? HOP_ANS : hopFresh ? hopState.pos : HOP_START;
  const hopTouched = hopFresh && hopState.touched;
  const hopMisses = hopFresh ? hopState.misses : 0;

  const moveTo = (nextPos: number) => {
    if (turn !== "hopBack") return;
    const clamped = Math.min(TRACK_MAX, Math.max(TRACK_MIN, nextPos));
    if (clamped !== currentPos) {
      sfx("pop", Math.max(0, clamped - TRACK_MIN));
      speak(String(clamped));
    }
    setHop({ run: runs.hopBack, pos: clamped, touched: true, misses: hopMisses });
  };

  const checkHop = () => {
    if (turn !== "hopBack") return;
    if (currentPos === HOP_ANS) {
      solve();
      return;
    }
    const nextMisses = hopMisses + 1;
    setHop({ run: runs.hopBack, pos: currentPos, touched: true, misses: nextMisses });
    sfx("oops");
    if (nextMisses >= 3) {
      react(t("movie.stickers.hint"));
    } else if (currentPos === HOP_START) {
      react(t("movie.stickers.notMoved"));
    } else if (currentPos > HOP_START) {
      react(t("movie.stickers.wentForward"));
    } else if (currentPos === HOP_ANS + 1) {
      react(t("movie.stickers.countedStartHop"));
    } else if (currentPos > HOP_ANS) {
      react(t("movie.stickers.tooFewHops", { hops: HOP_START - currentPos, target: HOP_TAKE }));
    } else {
      react(t("movie.stickers.tooManyHops", { hops: HOP_START - currentPos, target: HOP_TAKE }));
    }
  };

  const onTrackKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") moveTo(currentPos - 1);
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") moveTo(currentPos + 1);
    else if (event.key === "Enter" || event.key === " ") checkHop();
    else return;
    event.preventDefault();
  };

  // --- Phase visuals -------------------------------------------------------
  const boardX = X(234);
  const boardY = 66;
  const boxX = X(344);
  const boxY = 296;
  const inBoxPhase = at("quiz") < 0;
  const showTrack = at("quiz") >= 0;
  const trackY = now === "quiz" || now === "quizRight" ? 320 : 352;
  const padX = (n: number) => X(40 + (n - TRACK_MIN) * 32);

  const boardCount =
    at("quiz") < 0 ? (at("peel") >= 0 ? PEEL_TOTAL : DEMO_TOTAL) : now === "quiz" || now === "quizRight" ? QUIZ_TOTAL : HOP_START;

  const demoTaken = [11, 10, 9];
  const demoBoxCount =
    now === "demo"
      ? demoTaken.filter((_, i) => since("demo", DEMO_FROM - 0.5 + i * DEMO_STEP, 0.55) >= 1).length
      : 0;
  const boxCount = now === "demo" ? demoBoxCount : givenCount;
  const boxPulse = now === "peel" && wall - peelState.at < 0.35 ? 1 - clamp01((wall - peelState.at) / 0.35) : 0;

  const jump = hop("tenLeft", 3) + hop("quizRight", 3) + hop("celebrate", 5);

  // Arcs shown on the number track.
  const arcSteps: { from: number; to: number; k: number }[] = [];
  if (now === "quizRight") {
    for (let i = 0; i < QUIZ_TAKE; i++) {
      const k = since("quizRight", QUIZ_FROM + i * QUIZ_STEP, 0.35);
      if (k > 0) arcSteps.push({ from: QUIZ_TOTAL - i, to: QUIZ_TOTAL - i - 1, k });
    }
  } else if (now === "hopBack" && currentPos < HOP_START) {
    for (let p = HOP_START; p > currentPos; p--) {
      arcSteps.push({ from: p, to: p - 1, k: 1 });
    }
  } else if (at("celebrate") >= 0) {
    for (let i = 0; i < HOP_TAKE; i++) {
      arcSteps.push({ from: HOP_START - i, to: HOP_START - i - 1, k: 1 });
    }
  }

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTE} X={X} planet={{ x: 344, y: 50, scale: 0.65 }}>
      {/* Space sticker 10-frame board */}
      <g>
        <rect
          x={boardX - 108}
          y={boardY - 4}
          width="216"
          height="82"
          rx="14"
          fill="#16143D"
          stroke="#F472B6"
          strokeWidth="3.5"
          role="img"
          aria-label={t("movie.stickers.boardLabel", { count: boardCount })}
        />
        <line x1={boardX - 1} y1={boardY + 4} x2={boardX - 1} y2={boardY + 70} stroke="#F472B6" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />
        {Array.from({ length: 20 }, (_, i) => {
          const p = slotPos(i, boardX, boardY);
          return <rect key={i} x={p.x - 8} y={p.y - 9} width="16" height="18" rx="4" fill="#FFFFFF" fillOpacity="0.06" />;
        })}
        {Array.from({ length: boardCount }, (_, i) => {
          const p = slotPos(i, boardX, boardY);
          // Demo peeling flies into the box.
          const demoIdx = demoTaken.indexOf(i);
          if (now === "demo" && demoIdx >= 0) {
            const k = since("demo", DEMO_FROM - 0.5 + demoIdx * DEMO_STEP, 0.55);
            if (k >= 1) return null;
            if (k > 0) {
              const fly = flight(k, p, { x: boxX, y: boxY - 36 }, 38);
              return <SpaceSticker key={i} x={fly.x} y={fly.y} i={i} size={8} />;
            }
          }
          // Challenge 1 peeling flies into the box.
          const peelIdx = inBoxPhase && at("peel") >= 0 ? takenList.indexOf(i) : -1;
          if (peelIdx >= 0) {
            if (at("tenLeft") >= 0) return null;
            const k = peelFresh ? clamp01((wall - peelState.at) / 0.35) : 1;
            if (peelIdx === takenList.length - 1 && k < 1) {
              const fly = flight(k, p, { x: boxX, y: boxY - 36 }, 34);
              return <SpaceSticker key={i} x={fly.x} y={fly.y} i={i} size={8} />;
            }
            return null;
          }
          // Quiz and Hop phases dim the removed stickers so the subtraction stays visual.
          const removedInQuiz = now === "quizRight" && i >= QUIZ_TOTAL - Math.min(QUIZ_TAKE, Math.floor(since("quizRight", QUIZ_FROM, QUIZ_TAKE * QUIZ_STEP) * QUIZ_TAKE + 0.01));
          const removedInHop = (now === "hopBack" && i >= currentPos && i < HOP_START) || (at("celebrate") >= 0 && i >= HOP_ANS);
          const dim = removedInQuiz || removedInHop;
          if (turn === "peel") {
            return (
              <SceneButton key={i} label={t("movie.stickers.giveSticker", { num: i + 1 })} onPress={() => giveSticker(i)}>
                <rect x={p.x - 9} y={p.y - 13} width="18" height="26" fill="transparent" />
                <SpaceSticker x={p.x} y={p.y} i={i} />
              </SceneButton>
            );
          }
          return <SpaceSticker key={i} x={p.x} y={p.y} i={i} dim={dim} />;
        })}
      </g>

      {/* Gift box in intro & peel challenge */}
      {inBoxPhase ? (
        <g transform={`translate(${boxX} ${boxY})`}>
          {turn === "peel" && givenCount > 0 ? (
            <SceneButton label={t("movie.stickers.returnSticker")} onPress={returnSticker}>
              <rect x="-36" y="-62" width="72" height="68" fill="transparent" />
              <GiftBox count={boxCount} pulse={boxPulse} />
            </SceneButton>
          ) : (
            <GiftBox count={boxCount} pulse={boxPulse} />
          )}
        </g>
      ) : null}

      {/* Equations & status tags */}
      {now === "show" ? (
        <Tag x={boardX} y={176} text={t("movie.stickers.leftStatus", { count: DEMO_TOTAL })} color="#FBBF24" scale={backOut(since("show", 0.3, 0.4))} />
      ) : null}
      {now === "demo" ? (
        <Tag
          x={boardX}
          y={176}
          text={demoBoxCount === DEMO_TAKE ? "12 − 3 = 9" : `12 − ${demoBoxCount} = ${DEMO_TOTAL - demoBoxCount}`}
          color="#22D3EE"
        />
      ) : null}
      {turn === "peel" ? (
        <>
          <g role="status">
            <Tag x={boardX} y={200} text={t("movie.stickers.givenStatus", { given: givenCount, left: PEEL_TOTAL - givenCount })} color="#FBBF24" scale={0.92} />
          </g>
          {givenCount === 0 && at("peel") > 1.2 ? (
            <g transform={`translate(${slotPos(13, boardX, boardY).x} ${slotPos(13, boardX, boardY).y + 6}) scale(0.72)`}>
              <HintHand x={0} y={0} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
            </g>
          ) : null}
        </>
      ) : null}
      {now === "tenLeft" ? (
        <Tag x={boardX} y={176} text="14 − 4 = 10" color="#34D399" scale={1.15 * backOut(since("tenLeft", 0.1, 0.4))} />
      ) : null}
      {now === "quiz" ? (
        <Tag x={boardX} y={176} text="13 − 5 = ?" color="#FBBF24" scale={1.2 * backOut(since("quiz", 0.2, 0.4))} />
      ) : null}
      {now === "quizRight" ? (
        <Tag x={boardX} y={176} text="13 − 5 = 8" color="#34D399" scale={1.2 * backOut(since("quizRight", QUIZ_FROM + QUIZ_TAKE * QUIZ_STEP, 0.4))} />
      ) : null}
      {turn === "hopBack" ? (
        <>
          <Tag x={boardX} y={176} text="15 − 6 = ?" color="#FBBF24" scale={1.2 * backOut(since("hopBack", 0.2, 0.4))} />
          <g role="status">
            <Tag x={boardX} y={214} text={t("movie.stickers.posStatus", { pos: currentPos, hops: Math.max(0, HOP_START - currentPos) })} color="#22D3EE" />
          </g>
        </>
      ) : null}
      {now === "celebrate" ? (
        <Tag x={boardX} y={176} text="15 − 6 = 9" color="#34D399" scale={1.25 * backOut(since("celebrate", 0.1, 0.4))} />
      ) : null}
      {now === "bye" ? (
        <Tag x={X(220)} y={210} text={t("movie.stickers.recap")} color="#FBBF24" scale={1.15 * backOut(since("bye", 0.5, 0.45))} />
      ) : null}

      {/* Ali */}
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
        {now === "quiz" ? <PuzzledMarks e={at("quiz")} wall={wall} /> : null}
      </AliActor>

      {/* Number track (6..16) during quiz & hopBack & finale */}
      {showTrack ? (
        <g
          tabIndex={turn === "hopBack" ? 0 : undefined}
          role={turn === "hopBack" ? "slider" : undefined}
          aria-label={turn === "hopBack" ? t("movie.stickers.trackLabel") : undefined}
          aria-valuemin={turn === "hopBack" ? TRACK_MIN : undefined}
          aria-valuemax={turn === "hopBack" ? TRACK_MAX : undefined}
          aria-valuenow={turn === "hopBack" ? currentPos : undefined}
          aria-valuetext={turn === "hopBack" ? String(currentPos) : undefined}
          data-testid={turn === "hopBack" ? "sticker-track" : undefined}
          className={turn === "hopBack" ? "[outline:none] focus-visible:[outline:3px_solid_#FBBF24]" : undefined}
          onKeyDown={turn === "hopBack" ? onTrackKey : undefined}
        >
          <line x1={padX(TRACK_MIN)} y1={trackY} x2={padX(TRACK_MAX)} y2={trackY} stroke="#FBCFE8" strokeOpacity="0.4" strokeWidth="6" strokeLinecap="round" />
          {arcSteps.map(({ from, to, k }) => {
            const a = padX(from);
            const b = padX(to);
            const mid = (a + b) / 2;
            return (
              <path
                key={`${from}-${to}`}
                d={`M${a} ${trackY - 14} Q${mid} ${trackY - 38} ${b} ${trackY - 14}`}
                fill="none"
                stroke="#FDE047"
                strokeWidth="3.5"
                strokeLinecap="round"
                opacity={clamp01(k)}
              />
            );
          })}
          {Array.from({ length: TRACK_MAX - TRACK_MIN + 1 }, (_, i) => {
            const n = TRACK_MIN + i;
            const px = padX(n);
            const isStart = (now === "quiz" || now === "quizRight") ? n === QUIZ_TOTAL : n === HOP_START;
            const isActive =
              now === "quiz" ? n === QUIZ_TOTAL
              : now === "quizRight" ? n === QUIZ_TOTAL - Math.min(QUIZ_TAKE, Math.round(since("quizRight", QUIZ_FROM, QUIZ_TAKE * QUIZ_STEP) * QUIZ_TAKE))
              : n === currentPos;
            const pad = (
              <g>
                <circle
                  cx={px}
                  cy={trackY}
                  r={isActive ? 15 : 13}
                  fill={isActive ? "#FBBF24" : isStart ? "#22D3EE" : "#1E1B4B"}
                  stroke="#FFFFFF"
                  strokeWidth={isActive ? 3 : 1.8}
                />
                <text x={px} y={trackY + 0.5} textAnchor="middle" dominantBaseline="central" fontSize={isActive ? 14 : 12.5} fontWeight="800" fill={isActive || isStart ? "#0B1026" : "#FFFFFF"}>
                  {n}
                </text>
              </g>
            );
            if (turn === "hopBack") {
              return (
                <SceneButton key={n} label={t("movie.stickers.stoneLabel", { num: n })} onPress={() => moveTo(n)}>
                  <circle cx={px} cy={trackY} r="16" fill="transparent" />
                  {pad}
                </SceneButton>
              );
            }
            return <g key={n}>{pad}</g>;
          })}
          {turn === "hopBack" && !hopTouched && at("hopBack") > 1.2 ? (
            <g transform={`translate(${lerp(padX(HOP_START), padX(HOP_START - 2), easeInOut(clamp01((wall % 2.2) / 1.5)))} ${trackY + 18}) scale(0.8)`}>
              <HintHand x={0} y={0} press={1} />
            </g>
          ) : null}
        </g>
      ) : null}

      {/* Challenge 2 bubbles */}
      {turn === "quiz" ? (
        <AnswerBubbles
          options={QUIZ_OPTIONS}
          xs={[84, 200, 316].map(X)}
          y={386}
          r={34}
          e={at("quiz")}
          wall={wall}
          calm={calm}
          wrong={wrong}
          wrongAt={quizState.at}
          onAnswer={answerQuiz}
        />
      ) : null}

      {/* Portaled accessible controls */}
      {turn === "peel" && controls
        ? createPortal(
            <PeelControls
              given={givenCount}
              max={PEEL_TOTAL}
              onGive={() => giveSticker()}
              onReturn={returnSticker}
              onCheck={checkPeel}
            />,
            controls
          )
        : null}
      {turn === "hopBack" && controls
        ? createPortal(
            <TrackControls
              pos={currentPos}
              onBack={() => moveTo(currentPos - 1)}
              onForward={() => moveTo(currentPos + 1)}
              onCheck={checkHop}
            />,
            controls
          )
        : null}

      <Confetti e={calm ? 0 : at("tenLeft") - 0.05} x={boardX} y={130} />
      <Confetti e={calm ? 0 : at("quizRight") - (QUIZ_FROM + QUIZ_TAKE * QUIZ_STEP)} x={padX(QUIZ_ANS)} y={trackY - 20} />
      <Confetti e={calm ? 0 : at("celebrate") - 0.05} x={padX(HOP_ANS)} y={trackY - 40} />
    </SpaceStage>
  );
}

export const STICKER_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "demo", at: 4.5 } };
