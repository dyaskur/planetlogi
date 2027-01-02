import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, Tag } from "./props";
import {
  cameraAt,
  IdeaBulb,
  AliActor,
  PuzzledMarks,
  sceneClock,
  SpaceStage,
  type CameraShot,
  type Palette,
  type QuizState,
} from "./stage";
import { backOut, clamp01, easeInOut, type MovieCue } from "./timeline";

const PALETTE: Palette = {
  sky: ["#0A1738", "#12345B", "#1F6F8B"],
  hill: "#145369",
  ground: ["#16657A", "#092B3A"],
  crater: "#072230",
  shine: "#67E8F9",
  planet: ["#FDE68A", "#38BDF8"],
};

const TINY_BASE = 4;
const TINY_EXTRA = 2;

const INTRO_BASE = 12;
const INTRO_EXTRA = 5;

const CH1_BASE = 14;
const CH1_EXTRA = 6;

const CH3_BASE = 25;
const CH3_EXTRA = 8;
const CH3_TOTAL = CH3_BASE + CH3_EXTRA; // 33

const BOARD_W = 252;
const BOARD_H = 234;
const BOARD_Y = 136;
const RINA_Y = 186;
const BUDI_Y = 264;
const BAR_H = 40;
const RINA_W = 132;
const SHORTER_W = 78;
const EXTRA_W = 72;

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: {
      en: "Hi, it's Ali! Today we'll solve 'more than' word problems with bar models.",
      id: "Assalamualaikum, ini Ali! Hari ini kita belajar soal 'lebih banyak' pakai model batang.",
    },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "meaning",
    say: {
      en: "What does 'more than' mean? Rina has 4 cards, and Budi has 2 MORE than Rina.",
      id: "Apa artinya 'lebih banyak'? Lihat: Rina punya 4 kartu, Budi 2 lebih banyak.",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.2, kind: "pop", step: 3 }],
  },
  {
    id: "notJustExtra",
    say: {
      en: "'2 more' does NOT mean Budi only has 2! He has 4 like Rina, plus 2 more: 6 cards!",
      id: "'2 lebih banyak' BUKAN cuma 2! Budi punya 4 seperti Rina, ditambah 2 lagi: 6 kartu!",
    },
    min: 6.5,
    sfx: [{ at: 0.4, kind: "idea" }, { at: 3.4, kind: "tada" }],
  },
  {
    id: "whyBar",
    say: {
      en: "What if Rina has 12 cards? Drawing 12 takes too long, so one bar wraps all 12!",
      id: "Kalau Rina punya 12 kartu? Menggambar 12 itu lama, jadi satu batang membungkus 12!",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.8, kind: "zip" }],
  },
  {
    id: "demoWho",
    say: {
      en: "Budi has 5 more than Rina. Who has more? Budi! So Budi's bar must be longer.",
      id: "Budi punya 5 lebih banyak. Siapa yang lebih banyak? Budi! Jadi batang Budi lebih panjang.",
    },
    min: 5.5,
    sfx: [{ at: 0.4, kind: "idea" }],
  },
  {
    id: "demoCopy",
    say: {
      en: "First, match Rina's bar straight down. This part is the same: 12 cards!",
      id: "Pertama, samakan lurus ke bawah dengan Rina. Bagian ini sama, yaitu 12 kartu!",
    },
    min: 5.8,
    sfx: [{ at: 0.5, kind: "pop" }],
  },
  {
    id: "demoExtra",
    say: {
      en: "Next, attach a golden piece of 5 on the right. Now Budi is 5 longer than Rina!",
      id: "Lalu sambung potongan emas 5 di kanan. Sekarang batang Budi lebih panjang 5!",
    },
    min: 5.8,
    sfx: [{ at: 0.5, kind: "zip" }],
  },
  {
    id: "demoSolve",
    say: {
      en: "How many cards in ALL for Budi? Put 12 and 5 together: 12 + 5 = 17 cards!",
      id: "Berapa seluruh kartu Budi? Gabungkan 12 dan 5: 12 tambah 5 sama dengan 17 kartu!",
    },
    min: 6.0,
    sfx: [{ at: 0.3, kind: "pop", step: 4 }, { at: 2.2, kind: "tada" }],
  },
  {
    id: "pickLength",
    turn: true,
    say: {
      en: "Your turn! Rina has 14 cards, Budi has 6 more. Should Budi's bar be shorter or longer?",
      id: "Giliranmu! Rina 14 kartu, Budi 6 lebih banyak. Batang Budi lebih pendek atau lebih panjang?",
    },
  },
  {
    id: "lengthRight",
    say: {
      en: "Yes! Because Budi has more, his bar is longer: 14 like Rina, plus 6 extra!",
      id: "Betul! Karena lebih banyak, batangnya lebih panjang: 14 seperti Rina, ditambah 6!",
    },
    min: 5.5,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.8, kind: "zip" }],
  },
  {
    id: "pickOp",
    turn: true,
    say: {
      en: "To find ALL of Budi's cards, we join 14 and 6 together. Tap add or subtract!",
      id: "Untuk mencari seluruh kartu Budi, kita gabungkan 14 dan 6. Sentuh tambah atau kurang!",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "opRight",
    say: {
      en: "Spot on! Join both parts: 14 plus 6 equals 20 cards for Budi!",
      id: "Tepat sekali! Kita jumlahkan keduanya: 14 tambah 6 sama dengan 20 kartu!",
    },
    min: 5.2,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "storyFinal",
    say: {
      en: "One last story! Rina has 25 cards, Budi has 8 more. That's 25 matched, plus 8!",
      id: "Satu cerita lagi! Rina punya 25 kartu, Budi 8 lebih banyak: 25 sama, ditambah 8!",
    },
    min: 5.8,
    sfx: [{ at: 0.4, kind: "pop" }, { at: 2.4, kind: "zip" }],
  },
  {
    id: "solveFinal",
    turn: true,
    say: {
      en: "How many cards does Budi have in all? Count 25 + 8, then tap your answer!",
      id: "Berapa seluruh kartu Budi? Hitung 25 tambah 8, lalu sentuh jawabanmu!",
    },
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "grandDone",
    say: {
      en: "Awesome! 25 + 5 is 30, plus 3 more makes 33 cards! You got it!",
      id: "Hebat! 25 tambah 5 jadi 30, tambah 3 lagi jadi 33 kartu! Kamu hebat!",
    },
    min: 5.8,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 1.4, kind: "launch" }],
  },
  {
    id: "bye",
    say: {
      en: "Remember the 3 steps: match first, add the extra, then add them up! Bye!",
      id: "Ingat 3 langkahnya: samakan dulu, tambah lebihnya, lalu jumlahkan! Dadah!",
    },
    min: 5.2,
    sfx: [{ at: 0.4, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.28, 140, 224],
  meaning: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  meaning: { right: 110, look: { x: 1, y: -0.2 } },
  notJustExtra: { left: 130, right: 130, mood: "wow", look: { x: 1, y: -0.1 } },
  whyBar: { right: 120, mood: "wow", look: { x: 1, y: -0.25 } },
  demoWho: { right: 105, mood: "puzzled", look: { x: 1, y: -0.2 } },
  demoCopy: { right: 90, look: { x: 1, y: 0.0 } },
  demoExtra: { right: 115, mood: "wow", look: { x: 1, y: 0.0 } },
  demoSolve: { left: 145, right: 145, mood: "wow", look: { x: 1, y: 0.1 } },
  pickLength: { right: 85, look: { x: 1, y: 0.1 } },
  lengthRight: { left: 145, right: 145, mood: "wow", look: { x: 1, y: -0.1 } },
  pickOp: { left: 120, mood: "puzzled", look: { x: 1, y: 0.1 } },
  opRight: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.1 } },
  storyFinal: { right: 100, look: { x: 1, y: -0.1 } },
  solveFinal: { left: 120, mood: "puzzled", look: { x: 1, y: -0.1 } },
  grandDone: { left: 155, right: 155, mood: "wow", look: { x: 1, y: -0.2 } },
};

type StoryFocus = "rina" | "budi" | null;

function StoryCard({ cx, base, extra, focus }: { cx: number; base: number; extra: number; focus: StoryFocus }) {
  const { t } = useTranslation("academy");
  const w = BOARD_W;
  const left = cx - w / 2;
  return (
    <g pointerEvents="none">
      <rect x={left} y="58" width={w} height="60" rx="16" fill="#0B1733" fillOpacity="0.96" stroke="#38BDF8" strokeWidth="2.5" />
      {focus === "rina" ? (
        <rect x={left + 8} y="66" width={w - 16} height="22" rx="11" fill="#22D3EE" fillOpacity="0.18" />
      ) : null}
      {focus === "budi" ? (
        <rect x={left + 8} y="89" width={w - 16} height="22" rx="11" fill="#FBBF24" fillOpacity="0.2" />
      ) : null}
      <circle cx={left + 20} cy="77" r="6" fill="#22D3EE" />
      <text x={left + 33} y="77.5" dominantBaseline="central" fontSize="14" fontWeight="800" fill="#E0F2FE">
        {t("movie.barModel.rinaCards", { base })}
      </text>
      <circle cx={left + 20} cy="100" r="6" fill="#FBBF24" />
      <text x={left + 33} y="100.5" dominantBaseline="central" fontSize="14" fontWeight="800" fill="#FEF3C7">
        {t("movie.barModel.budiMore", { extra })}
      </text>
    </g>
  );
}

function NameBadge({ x, y, letter, name, color, ink }: { x: number; y: number; letter: string; name: string; color: string; ink: string }) {
  return (
    <g>
      <circle cx={x + 10} cy={y} r="10" fill={color} />
      <text x={x + 10} y={y + 0.5} textAnchor="middle" dominantBaseline="central" fontSize="11.5" fontWeight="800" fill={ink}>
        {letter}
      </text>
      <text x={x + 26} y={y + 0.5} dominantBaseline="central" fontSize="13.5" fontWeight="800" fill={color}>
        {name}
      </text>
    </g>
  );
}

function LengthChoices({
  wrongShort,
  onShort,
  onLong,
}: {
  wrongShort: boolean;
  onShort: () => void;
  onLong: () => void;
}) {
  const { t } = useTranslation("academy");
  const base =
    "inline-flex min-h-14 short:min-h-12 w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-1.5 text-xs sm:text-sm leading-none font-extrabold whitespace-nowrap transition focus-visible:outline-3 focus-visible:outline-[#FBBF24]";
  return (
    <div className="mx-auto grid max-w-md grid-cols-2 gap-2.5 px-3 pb-3 short:pb-2 short-wide:px-2">
      <TapHere />
      <button
        type="button"
        aria-disabled={wrongShort}
        onClick={onShort}
        className={`${base} ${
          wrongShort
            ? "cursor-default border-[#FB7185] bg-[#1E293B] text-[#FECDD3] opacity-40"
            : "cursor-pointer border-[#38BDF8] bg-[#1E293B] text-white hover:bg-[#334155]"
        }`}
      >
        <svg viewBox="0 0 46 18" className="h-5 w-11" aria-hidden="true">
          <rect x="2" y="1" width="28" height="6" rx="2" fill="#22D3EE" />
          <rect x="2" y="10" width="16" height="6" rx="2" fill="#818CF8" />
          <rect x="19.5" y="10" width="10.5" height="6" rx="2" fill="none" stroke="#FB7185" strokeWidth="1.4" strokeDasharray="2.5 1.8" />
        </svg>
        {t("movie.barModel.shorter")}
      </button>
      <button
        type="button"
        onClick={onLong}
        className={`${base} cursor-pointer border-[#FDE047] bg-[#0F766E] text-white hover:bg-[#0D9488]`}
      >
        <svg viewBox="0 0 46 18" className="h-5 w-11" aria-hidden="true">
          <rect x="2" y="1" width="28" height="6" rx="2" fill="#22D3EE" />
          <rect x="2" y="10" width="28" height="6" rx="2" fill="#818CF8" />
          <rect x="31.5" y="10" width="12.5" height="6" rx="2" fill="#FBBF24" />
        </svg>
        {t("movie.barModel.longer")}
      </button>
    </div>
  );
}

function OpChoices({
  wrongSub,
  onAdd,
  onSub,
}: {
  wrongSub: boolean;
  onAdd: () => void;
  onSub: () => void;
}) {
  const { t } = useTranslation("academy");
  const base =
    "inline-flex min-h-14 short:min-h-12 w-full items-center justify-center rounded-2xl border-2 px-3 text-xl font-extrabold transition focus-visible:outline-3 focus-visible:outline-[#FBBF24]";
  return (
    <div className="mx-auto grid max-w-md grid-cols-2 gap-2.5 px-3 pb-3 short:pb-2 short-wide:px-2">
      <TapHere />
      <button
        type="button"
        aria-label={t("movie.barModel.opAdd")}
        onClick={onAdd}
        className={`${base} cursor-pointer border-[#34D399] bg-[#065F46] text-[#ECFDF5] hover:bg-[#047857]`}
      >
        {CH1_BASE} + {CH1_EXTRA}
      </button>
      <button
        type="button"
        aria-label={t("movie.barModel.opSub")}
        aria-disabled={wrongSub}
        onClick={onSub}
        className={`${base} ${
          wrongSub
            ? "cursor-default border-[#FB7185] bg-[#881337] text-[#FECDD3] opacity-40"
            : "cursor-pointer border-[#38BDF8] bg-[#1E293B] text-[#E0F2FE] hover:bg-[#334155]"
        }`}
      >
        {CH1_BASE} − {CH1_EXTRA}
      </button>
    </div>
  );
}

const NUMBER_STYLES = [
  "bg-[#A78BFA] hover:bg-[#C4B5FD]",
  "bg-[#22D3EE] hover:bg-[#67E8F9]",
  "bg-[#FB923C] hover:bg-[#FDBA74]",
];

function NumberChoices({
  options,
  wrong,
  onPick,
}: {
  options: number[];
  wrong: number[];
  onPick: (value: number) => void;
}) {
  return (
    <div className="mx-auto grid max-w-md grid-cols-3 gap-2 px-3 pb-3 short:pb-2 short-wide:px-2">
      <TapHere />
      {options.map((value, i) => {
        const disabled = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={disabled}
            onClick={() => onPick(value)}
            className={`inline-flex min-h-14 short:min-h-12 w-full items-center justify-center rounded-2xl border-2 border-white/80 text-xl font-extrabold text-[#0B1026] transition focus-visible:outline-3 focus-visible:outline-[#FBBF24] ${
              disabled ? "cursor-default opacity-40" : `cursor-pointer ${NUMBER_STYLES[i % NUMBER_STYLES.length]}`
            }`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

type ShortState = { run?: number; wrong: boolean; at: number };
type OpState = { run?: number; wrong: boolean; at: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [shortState, setShortState] = useState<ShortState>({ wrong: false, at: -9 });
  const [opState, setOpState] = useState<OpState>({ wrong: false, at: -9 });
  const [quizState, setQuiz] = useState<QuizState>({ wrong: [], at: -9 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const camera = cameraAt({ at, calm }, CUES, CAMERA);

  const boardCenterX = X(252);
  const boardLeft = boardCenterX - BOARD_W / 2;
  const barX = boardLeft + 18;

  // --- Challenge 1: 1-tap Shorter vs Longer -------------------------------
  const wrongShort = shortState.run === runs.pickLength && shortState.wrong;
  const pickShort = () => {
    if (turn !== "pickLength" || wrongShort) return;
    setShortState({ run: runs.pickLength, wrong: true, at: wall });
    sfx("oops");
    react(t("movie.barModel.wrongShorter"));
  };
  const pickLong = () => {
    if (turn !== "pickLength") return;
    solve();
  };

  // --- Challenge 2: 1-tap Add vs Subtract ---------------------------------
  const wrongSub = opState.run === runs.pickOp && opState.wrong;
  const pickSub = () => {
    if (turn !== "pickOp" || wrongSub) return;
    setOpState({ run: runs.pickOp, wrong: true, at: wall });
    sfx("oops");
    react(t("movie.barModel.wrongSub"));
  };
  const pickAdd = () => {
    if (turn !== "pickOp") return;
    solve();
  };

  // --- Challenge 3: 1-tap Grand Total (25 + 8 = 33) -----------------------
  const wrongQuiz = quizState.run === runs.solveFinal ? quizState.wrong : [];
  const answerQuiz = (value: number) => {
    if (turn !== "solveFinal" || wrongQuiz.includes(value)) return;
    if (value === CH3_TOTAL) {
      solve();
      return;
    }
    setQuiz({ run: runs.solveFinal, wrong: [...wrongQuiz, value], at: wall });
    sfx("oops");
    react(t(value === CH3_BASE - CH3_EXTRA ? "movie.barModel.subtractedFinal" : "movie.barModel.onlyRinaFinal"));
  };

  // --- Phase & values -----------------------------------------------------
  const inTiny = now === "meaning" || now === "notJustExtra";
  const inDemo = at("whyBar") >= 0 && at("pickLength") < 0;
  const inCh1Ch2 = at("pickLength") >= 0 && at("storyFinal") < 0;
  const inCh3 = at("storyFinal") >= 0;

  const baseVal = inTiny ? TINY_BASE : inDemo ? INTRO_BASE : inCh1Ch2 ? CH1_BASE : CH3_BASE;
  const extraVal = inTiny ? TINY_EXTRA : inDemo ? INTRO_EXTRA : inCh1Ch2 ? CH1_EXTRA : CH3_EXTRA;
  const totalVal = baseVal + extraVal;

  const showStoryCard = at("meaning") >= 0 && now !== "bye";
  const showBoard = at("meaning") >= 0;

  const storyFocus: StoryFocus =
    now === "whyBar"
      ? "rina"
      : (now === "meaning" && at("meaning") >= 2.5) ||
          now === "notJustExtra" ||
          now === "demoWho" ||
          now === "demoExtra" ||
          now === "pickLength"
        ? "budi"
        : null;

  // Tiny countable cards timing (meaning -> notJustExtra)
  const tinyShowBudiMatch = now === "notJustExtra" || (now === "meaning" && at("meaning") >= 1.8);
  const tinyShowBudiExtra = now === "notJustExtra" || (now === "meaning" && at("meaning") >= 2.9);
  const tinyMatchGlow = now === "notJustExtra" && at("notJustExtra") < 2.2;
  const tinyExtraGlow = now === "notJustExtra" && at("notJustExtra") >= 2.2 && at("notJustExtra") < 3.6;
  const tinyShowEquation = now === "notJustExtra" && at("notJustExtra") > 2.8;

  // Concrete 12-card crowd -> neat cyan bar wrap in `whyBar`
  const inWhyBar = now === "whyBar";
  const cardWrapK = inWhyBar ? (calm ? 1 : easeInOut(since("whyBar", 2.6, 0.9))) : 1;

  // Guided bar-model progression
  const showRinaGlow = now === "demoWho";
  const showAlignGuide =
    now === "demoWho" ||
    now === "demoCopy" ||
    now === "demoExtra" ||
    now === "demoSolve" ||
    now === "lengthRight" ||
    now === "pickOp" ||
    now === "opRight" ||
    now === "storyFinal" ||
    now === "solveFinal" ||
    now === "grandDone" ||
    now === "bye";

  const showBudiSection =
    at("demoCopy") >= 0;
  const budiMatchK =
    now === "demoCopy"
      ? calm
        ? 1
        : easeInOut(since("demoCopy", 0.5, 0.6))
      : now === "lengthRight"
        ? calm
          ? 1
          : easeInOut(since("lengthRight", 0.25, 0.5))
        : now === "storyFinal"
          ? calm
            ? 1
            : easeInOut(since("storyFinal", 0.8, 0.6))
          : 1;
  const copyArrowK =
    now === "demoCopy"
      ? calm
        ? 1
        : easeInOut(since("demoCopy", 0.15, 0.55))
      : now === "lengthRight"
        ? calm
          ? 1
          : easeInOut(since("lengthRight", 0.1, 0.5))
        : now === "storyFinal"
          ? calm
            ? 1
            : easeInOut(since("storyFinal", 0.65, 0.5))
          : turn === "pickLength"
            ? 0
            : showBudiSection
              ? 1
              : 0;
  const extraBarK =
    now === "demoCopy"
      ? 0
      : now === "demoExtra"
        ? calm
          ? 1
          : easeInOut(since("demoExtra", 0.4, 0.65))
        : now === "lengthRight"
          ? calm
            ? 1
            : easeInOut(since("lengthRight", 1.5, 0.6))
          : now === "storyFinal"
            ? calm
              ? 1
              : easeInOut(since("storyFinal", 2.2, 0.65))
            : turn === "pickLength"
              ? 0
              : at("demoExtra") >= 0
                ? 1
                : 0;
  const extraW = EXTRA_W * extraBarK;

  const rinaBarK =
    now === "storyFinal"
      ? calm
        ? 1
        : easeInOut(since("storyFinal", 0.1, 0.5))
      : 1;

  const showCopyGlow = now === "demoCopy";
  const showExtraGlow = now === "demoExtra";

  const shortShake =
    !calm && wrongShort && wall - shortState.at < 0.5
      ? Math.sin((wall - shortState.at) * 40) * 6 * (1 - (wall - shortState.at) * 2)
      : 0;
  const placeholderPulse = !calm ? 0.55 + 0.35 * Math.abs(Math.sin(wall * 3)) : 0.75;

  const demoSolveSweep = now === "demoSolve" ? (calm ? 1 : easeInOut(since("demoSolve", 0.2, 1.4))) : 1;
  const showQuestionBracket =
    (now === "demoSolve" && at("demoSolve") <= 2.0) ||
    turn === "pickOp" ||
    (now === "storyFinal" && at("storyFinal") >= 3.2) ||
    turn === "solveFinal";
  const showSolvedBracket =
    (now === "demoSolve" && at("demoSolve") > 2.0) ||
    now === "opRight" ||
    now === "grandDone" ||
    now === "bye";
  const solvedEquation = `${baseVal} + ${extraVal} = ${totalVal}`;

  const jump =
    hop("notJustExtra", 2) +
    hop("demoSolve", 2) +
    hop("lengthRight", 2) +
    hop("opRight", 3) +
    hop("grandDone", 5);

  const glowPulse = calm ? 1 : 0.75 + 0.25 * Math.sin(wall * 5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTE} X={X} planet={{ x: 354, y: 42, scale: 0.48 }}>
      {/* Clean story card aligned directly over the bar board with active line spotlight */}
      {showStoryCard ? <StoryCard cx={boardCenterX} base={baseVal} extra={extraVal} focus={storyFocus} /> : null}

      {/* Recap header on bye */}
      {now === "bye" ? (
        <Tag x={boardCenterX} y={82} text={t("movie.barModel.recap")} color="#FBBF24" scale={0.86 * backOut(since("bye", 0.35, 0.45))} />
      ) : null}

      {/* Spacious Comparison Board */}
      {showBoard ? (
        <g>
          <rect
            x={boardLeft}
            y={BOARD_Y}
            width={BOARD_W}
            height={BOARD_H}
            rx="18"
            fill="#0A192F"
            fillOpacity="0.96"
            stroke={inCh3 && (now === "grandDone" || now === "bye") ? "#FBBF24" : "#38BDF8"}
            strokeWidth="3"
          />

          {/* Completion star badge on grandDone & bye */}
          {now === "grandDone" || now === "bye" ? (
            <g transform={`translate(${boardLeft + BOARD_W - 18} ${BOARD_Y + 18}) scale(${backOut(since("grandDone", 0.25, 0.45))})`}>
              <circle r="13" fill="#FBBF24" stroke="#0B1026" strokeWidth="2" />
              <polygon points="0,-7 2,-2 7,-1.5 3.2,1.8 4.4,6.8 0,4.1 -4.4,6.8 -3.2,1.8 -7,-1.5 -2,-2" fill="#0B1026" />
            </g>
          ) : null}

          {/* Row 1: Rina */}
          <NameBadge x={barX} y={168} letter="R" name="Rina" color="#22D3EE" ink="#0B1026" />

          {inTiny ? (
            <g>
              {/* 4 big numbered cyan cards for Rina */}
              {Array.from({ length: TINY_BASE }, (_, i) => {
                const pop = now === "notJustExtra" || calm ? 1 : backOut(since("meaning", 0.3 + i * 0.25, 0.35));
                const cx = barX + 2 + i * 33 + 14;
                const cy = RINA_Y + 2 + 18;
                return (
                  <g key={`tr-${i}`} transform={`translate(${cx} ${cy}) scale(${pop})`}>
                    <rect x="-14" y="-18" width="28" height="36" rx="6" fill="#22D3EE" stroke="#E0F2FE" strokeWidth="1.8" />
                    <text y="1" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#0B1026">
                      {i + 1}
                    </text>
                  </g>
                );
              })}

              {/* Dashed vertical alignment guide */}
              <line
                x1={barX + 132}
                y1={RINA_Y - 4}
                x2={barX + 132}
                y2={BUDI_Y + BAR_H + 8}
                stroke="#E2E8F0"
                strokeOpacity="0.6"
                strokeWidth="2"
                strokeDasharray="4 4"
              />

              {/* Row 2: Budi 1-to-1 matching cards + 2 gold extra cards */}
              {tinyShowBudiMatch ? (
                <g>
                  <path
                    d={`M${barX + RINA_W * 0.42} ${RINA_Y + BAR_H + 2} C${barX + RINA_W * 0.42} ${RINA_Y + BAR_H + 16} ${barX + RINA_W * 0.48} ${BUDI_Y - 16} ${barX + RINA_W * 0.48} ${BUDI_Y - 3}`}
                    fill="none"
                    stroke="#67E8F9"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <path
                    d={`M${barX + RINA_W * 0.48 - 5} ${BUDI_Y - 8} L${barX + RINA_W * 0.48} ${BUDI_Y - 2} L${barX + RINA_W * 0.48 + 5} ${BUDI_Y - 8}`}
                    fill="none"
                    stroke="#67E8F9"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <text x={barX + RINA_W * 0.48 + 10} y={RINA_Y + BAR_H + 17} fontSize="11.5" fontWeight="700" fill="#BAE6FD">
                    {t("movie.barModel.sameAsRina")}
                  </text>

                  <NameBadge x={barX} y={246} letter="B" name="Budi" color="#C4B5FD" ink="#0B1026" />

                  {Array.from({ length: TINY_BASE }, (_, i) => {
                    const pop = now === "notJustExtra" || calm ? 1 : backOut(since("meaning", 1.8 + i * 0.14, 0.35));
                    const cx = barX + 2 + i * 33 + 14;
                    const cy = BUDI_Y + 2 + 18;
                    return (
                      <g key={`tb-${i}`} transform={`translate(${cx} ${cy}) scale(${pop})`}>
                        <rect
                          x="-14"
                          y="-18"
                          width="28"
                          height="36"
                          rx="6"
                          fill="#6366F1"
                          stroke={tinyMatchGlow ? "#E0F2FE" : "#C4B5FD"}
                          strokeWidth={tinyMatchGlow ? 2.8 : 1.5}
                          strokeOpacity={tinyMatchGlow ? glowPulse : 0.85}
                        />
                        <text y="1" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#FFFFFF">
                          {i + 1}
                        </text>
                      </g>
                    );
                  })}
                </g>
              ) : null}

              {tinyShowBudiExtra ? (
                <g>
                  {Array.from({ length: TINY_EXTRA }, (_, i) => {
                    const pop = now === "notJustExtra" || calm ? 1 : backOut(since("meaning", 2.9 + i * 0.25, 0.35));
                    const cx = barX + 138 + i * 33 + 14;
                    const cy = BUDI_Y + 2 + 18;
                    return (
                      <g key={`te-${i}`} transform={`translate(${cx} ${cy}) scale(${pop})`}>
                        <rect
                          x="-14"
                          y="-18"
                          width="28"
                          height="36"
                          rx="6"
                          fill="#FBBF24"
                          stroke={tinyExtraGlow ? "#FFFFFF" : "#FEF3C7"}
                          strokeWidth={tinyExtraGlow ? 2.8 : 1.6}
                          strokeOpacity={tinyExtraGlow ? glowPulse : 0.9}
                        />
                        <text y="1" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#0B1026">
                          {TINY_BASE + i + 1}
                        </text>
                      </g>
                    );
                  })}
                  <path
                    d={`M${barX + 138} ${BUDI_Y - 6} V${BUDI_Y - 12} H${barX + 199} V${BUDI_Y - 6}`}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <text x={barX + 168.5} y={BUDI_Y - 21} textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#FDE047">
                    +{TINY_EXTRA}
                  </text>
                </g>
              ) : null}

              {/* Concrete total bracket: 4 + 2 = 6 */}
              {tinyShowEquation ? (
                <g>
                  <path
                    d={`M${barX + 2} ${BUDI_Y + BAR_H + 8} V${BUDI_Y + BAR_H + 17} H${barX + 199} V${BUDI_Y + BAR_H + 8}`}
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <BigText x={barX + 100.5} y={344} size={22} color="#34D399">
                    {`${TINY_BASE} + ${TINY_EXTRA} = ${TINY_BASE + TINY_EXTRA}`}
                  </BigText>
                </g>
              ) : null}
            </g>
          ) : (
            <g>
              {/* Crowded 12 mini-cards that wrap neatly into Rina's cyan bar during `whyBar` */}
              {inWhyBar ? (
                <g opacity={1 - clamp01((cardWrapK - 0.5) / 0.5)}>
                  {Array.from({ length: INTRO_BASE }, (_, i) => {
                    const col = i % 6;
                    const row = Math.floor(i / 6);
                    const pop = calm ? 1 : backOut(since("whyBar", 0.1 + i * 0.11, 0.35));
                    const wob = calm ? 0 : Math.sin(wall * 5 + i) * 1.4;
                    const cx = barX + 10 + col * 22;
                    const cy = RINA_Y + 10 + row * 20 + wob;
                    return (
                      <g key={i} transform={`translate(${cx} ${cy}) scale(${pop})`}>
                        <rect x="-9" y="-8" width="18" height="16" rx="3" fill="#22D3EE" stroke="#E0F2FE" strokeWidth="1.4" />
                        <polygon points="0,-3.8 1.2,-1.1 3.8,-0.7 1.8,1.1 2.4,3.6 0,2.3 -2.4,3.6 -1.8,1.1 -3.8,-0.7 -1.2,-1.1" fill="#0B1026" opacity="0.6" />
                      </g>
                    );
                  })}
                </g>
              ) : null}

              {/* Solid Rina bar */}
              {cardWrapK > 0.05 ? (
                <g opacity={cardWrapK}>
                  <rect
                    x={barX}
                    y={RINA_Y}
                    width={Math.max(2, RINA_W * rinaBarK)}
                    height={BAR_H}
                    rx="9"
                    fill="#22D3EE"
                    stroke={showRinaGlow ? "#E0F2FE" : "none"}
                    strokeWidth={showRinaGlow ? 3 : 0}
                    strokeOpacity={showRinaGlow ? glowPulse : 1}
                  />
                  {rinaBarK > 0.7 ? (
                    <text
                      x={barX + RINA_W / 2}
                      y={RINA_Y + BAR_H / 2 + 1}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="20"
                      fontWeight="800"
                      fill="#0B1026"
                    >
                      {baseVal}
                    </text>
                  ) : null}
                </g>
              ) : null}

              {/* Dashed alignment guide */}
              {showAlignGuide ? (
                <line
                  x1={barX + RINA_W}
                  y1={RINA_Y - 4}
                  x2={barX + RINA_W}
                  y2={BUDI_Y + BAR_H + 8}
                  stroke="#E2E8F0"
                  strokeOpacity="0.6"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
              ) : null}

              {/* Curved copy-down arrow */}
              {showBudiSection && copyArrowK > 0.05 ? (
                <g opacity={copyArrowK}>
                  <path
                    d={`M${barX + RINA_W * 0.42} ${RINA_Y + BAR_H + 2} C${barX + RINA_W * 0.42} ${RINA_Y + BAR_H + 16} ${barX + RINA_W * 0.48} ${BUDI_Y - 16} ${barX + RINA_W * 0.48} ${BUDI_Y - 3}`}
                    fill="none"
                    stroke="#67E8F9"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <path
                    d={`M${barX + RINA_W * 0.48 - 5} ${BUDI_Y - 8} L${barX + RINA_W * 0.48} ${BUDI_Y - 2} L${barX + RINA_W * 0.48 + 5} ${BUDI_Y - 8}`}
                    fill="none"
                    stroke="#67E8F9"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <text x={barX + RINA_W * 0.48 + 10} y={RINA_Y + BAR_H + 17} fontSize="11.5" fontWeight="700" fill="#BAE6FD">
                    {t("movie.barModel.sameAsRina")}
                  </text>
                </g>
              ) : null}

              {/* Row 2: Budi */}
              {showBudiSection ? (
                <g>
                  <NameBadge x={barX} y={246} letter="B" name="Budi" color="#C4B5FD" ink="#0B1026" />

                  {turn === "pickLength" ? (
                    wrongShort ? (
                      <g transform={`translate(${shortShake} 0)`}>
                        <rect x={barX} y={BUDI_Y} width={SHORTER_W} height={BAR_H} rx="9" fill="#6366F1" />
                        <text x={barX + SHORTER_W / 2} y={BUDI_Y + BAR_H / 2 + 1} textAnchor="middle" dominantBaseline="central" fontSize="20" fontWeight="800" fill="#FFFFFF">
                          ?
                        </text>
                        <rect
                          x={barX + SHORTER_W + 3}
                          y={BUDI_Y}
                          width={RINA_W - SHORTER_W - 3}
                          height={BAR_H}
                          rx="9"
                          fill="#FB7185"
                          fillOpacity="0.16"
                          stroke="#FB7185"
                          strokeWidth="2.5"
                          strokeDasharray="5 3"
                        />
                        <text
                          x={barX + SHORTER_W + 3 + (RINA_W - SHORTER_W - 3) / 2}
                          y={BUDI_Y + BAR_H / 2 + 1}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="18"
                          fontWeight="800"
                          fill="#FDA4AF"
                        >
                          {extraVal}
                        </text>
                      </g>
                    ) : (
                      <g opacity={placeholderPulse}>
                        <rect
                          x={barX}
                          y={BUDI_Y}
                          width={RINA_W}
                          height={BAR_H}
                          rx="9"
                          fill="#6366F1"
                          fillOpacity="0.18"
                          stroke="#94A3B8"
                          strokeWidth="2.5"
                          strokeDasharray="6 4"
                        />
                        <text x={barX + RINA_W / 2} y={BUDI_Y + BAR_H / 2 + 1} textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="800" fill="#E2E8F0">
                          ?
                        </text>
                      </g>
                    )
                  ) : (
                    <g>
                      <rect
                        x={barX}
                        y={BUDI_Y}
                        width={Math.max(2, RINA_W * budiMatchK)}
                        height={BAR_H}
                        rx="9"
                        fill="#6366F1"
                        stroke={showCopyGlow ? "#E0F2FE" : "none"}
                        strokeWidth={showCopyGlow ? 2.5 : 0}
                        strokeOpacity={showCopyGlow ? glowPulse : 1}
                      />
                      {budiMatchK > 0.7 ? (
                        <text
                          x={barX + RINA_W / 2}
                          y={BUDI_Y + BAR_H / 2 + 1}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="20"
                          fontWeight="800"
                          fill="#FFFFFF"
                        >
                          {baseVal}
                        </text>
                      ) : null}

                      {extraW > 1 ? (
                        <g>
                          <rect
                            x={barX + RINA_W + 3}
                            y={BUDI_Y}
                            width={extraW}
                            height={BAR_H}
                            rx="9"
                            fill="#FBBF24"
                            stroke={showExtraGlow ? "#FFFFFF" : "none"}
                            strokeWidth={showExtraGlow ? 2.5 : 0}
                            strokeOpacity={showExtraGlow ? glowPulse : 1}
                          />
                          {extraBarK > 0.65 ? (
                            <>
                              <text
                                x={barX + RINA_W + 3 + extraW / 2}
                                y={BUDI_Y + BAR_H / 2 + 1}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontSize="18"
                                fontWeight="800"
                                fill="#0B1026"
                              >
                                +{extraVal}
                              </text>
                              <path
                                d={`M${barX + RINA_W + 5} ${BUDI_Y - 6} V${BUDI_Y - 12} H${barX + RINA_W + 1 + extraW} V${BUDI_Y - 6}`}
                                fill="none"
                                stroke="#FBBF24"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                              />
                              <text
                                x={barX + RINA_W + 3 + extraW / 2}
                                y={BUDI_Y - 21}
                                textAnchor="middle"
                                fontSize="12.5"
                                fontWeight="800"
                                fill="#FDE047"
                              >
                                {extraVal}
                              </text>
                            </>
                          ) : null}
                        </g>
                      ) : null}
                    </g>
                  )}
                </g>
              ) : null}

              {/* Bottom full bracket & equation (with left-to-right sweep on demoSolve) */}
              {showQuestionBracket || showSolvedBracket ? (
                <g>
                  <path
                    d={`M${barX} ${BUDI_Y + BAR_H + 8} V${BUDI_Y + BAR_H + 17} H${barX + (RINA_W + 3 + extraW) * demoSolveSweep} V${BUDI_Y + BAR_H + 8}`}
                    fill="none"
                    stroke={showSolvedBracket ? "#34D399" : "#FBBF24"}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <BigText
                    x={barX + (RINA_W + 3 + extraW) / 2}
                    y={344}
                    size={showSolvedBracket ? 22 : 26}
                    color={showSolvedBracket ? "#34D399" : "#FBBF24"}
                  >
                    {showSolvedBracket ? solvedEquation : "?"}
                  </BigText>
                </g>
              ) : null}
            </g>
          )}
        </g>
      ) : null}

      {/* Ali the Star Explorer */}
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
        {now === "whyBar" ? <IdeaBulb e={at("whyBar")} wall={wall} /> : null}
        {now === "demoWho" ? <PuzzledMarks e={at("demoWho")} wall={wall} /> : null}
        {now === "pickOp" ? <PuzzledMarks e={at("pickOp")} wall={wall} /> : null}
        {now === "solveFinal" ? <PuzzledMarks e={at("solveFinal")} wall={wall} /> : null}
      </AliActor>

      {/* Portaled 1-tap challenge controls */}
      {turn === "pickLength" && controls
        ? createPortal(<LengthChoices wrongShort={wrongShort} onShort={pickShort} onLong={pickLong} />, controls)
        : null}
      {turn === "pickOp" && controls
        ? createPortal(<OpChoices wrongSub={wrongSub} onAdd={pickAdd} onSub={pickSub} />, controls)
        : null}
      {turn === "solveFinal" && controls
        ? createPortal(
            <NumberChoices options={[CH3_BASE - CH3_EXTRA, CH3_TOTAL, CH3_BASE]} wrong={wrongQuiz} onPick={answerQuiz} />,
            controls
          )
        : null}

      {/* Calm celebrations */}
      <Confetti e={calm ? 0 : at("notJustExtra") - 3.3} x={boardCenterX} y={240} />
      <Confetti e={calm ? 0 : at("demoSolve") - 2.1} x={boardCenterX} y={240} />
      <Confetti e={calm ? 0 : at("lengthRight") - 0.05} x={boardCenterX} y={250} />
      <Confetti e={calm ? 0 : at("opRight") - 0.05} x={boardCenterX} y={240} />
      <Confetti e={calm ? 0 : at("grandDone") - 0.1} x={boardCenterX - 30} y={220} />
      <Confetti e={calm ? 0 : at("grandDone") - 0.3} x={boardCenterX + 30} y={205} />
    </SpaceStage>
  );
}

export const BAR_MODEL_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "demoSolve", at: 3.2 } };
