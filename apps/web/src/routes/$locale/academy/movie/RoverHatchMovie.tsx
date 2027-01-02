import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand } from "./props";
import { RealLifeShapes, RoverHull, ShapeGlyph, StartFlag, TraceablePolygon } from "./shapesArt";
import { AliActor, cameraAt, flight, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { backOut, easeInOut, type MovieCue } from "./timeline";

type ShapeSides = 3 | 4 | 5 | 6;

type Numbers = {
  /** Straight sides of the first rover hatch hole. */
  first: ShapeSides;
  /** Three patch choices shown in Challenge 1. The matching patch moves position across replays. */
  patches: readonly [ShapeSides, ShapeSides, ShapeSides];
  /** Straight sides of the second rover window solved alone in Challenge 3. */
  second: ShapeSides;
  /** Number buttons for Challenge 3. Always contains `second` and `second + 1` (counting side 1 twice). */
  choices: readonly [number, number, number, number];
};

/** First play matches the rover hexagon story; replays vary both holes and move the right patch. */
export const HATCH_NUMBERS: readonly Numbers[] = [
  { first: 6, patches: [3, 4, 6], second: 4, choices: [3, 4, 5, 6] },
  { first: 4, patches: [4, 6, 3], second: 5, choices: [3, 4, 5, 6] },
  { first: 5, patches: [3, 5, 6], second: 3, choices: [3, 4, 5, 6] },
];

const SHAPE_NAME: Record<Locale, Record<ShapeSides, string>> = {
  en: { 3: "triangle", 4: "square", 5: "pentagon", 6: "hexagon" },
  id: { 3: "segitiga", 4: "persegi", 5: "segi lima", 6: "segi enam" },
};

const PATCH_COLORS: Record<ShapeSides, string> = {
  3: "#F97316",
  4: "#38BDF8",
  5: "#A78BFA",
  6: "#34D399",
};

const buildCues = ({ first, second }: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Another dusty wind is blowing on Terra Pebble, and my rover has a new hole!",
          id: "Assalamualaikum, ini Ali lagi! Angin berdebu bertiup lagi di Planet Kerikil, dan pintu roverku berlubang lagi!",
        }
      : {
          en: "Hi, it's Ali! I'm getting my rover ready on Terra Pebble to carry rocket parts.",
          id: "Assalamualaikum, ini Ali! Aku sedang menyiapkan roverku di Planet Kerikil untuk membawa bagian roket.",
        },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "wind",
    say: {
      en: "Whoosh! Cold wind is blowing right through a hole in the rover's hatch!",
      id: "Wussh! Angin dingin masuk lewat lubang di pintu rover!",
    },
    min: 4,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "patches",
    say: {
      en: "Good thing I brought three metal patches! Each patch has a different number of straight sides.",
      id: "Untung aku membawa tiga penutup logam! Setiap penutup punya jumlah sisi lurus yang berbeda.",
    },
    min: 4.6,
    sfx: [
      { at: 0.5, kind: "pop", step: 0 },
      { at: 1.0, kind: "pop", step: 2 },
      { at: 1.5, kind: "pop", step: 4 },
    ],
  },
  {
    id: "straight",
    say: {
      en: "A straight side goes straight from one corner to the next. If we match the sides, the patch will fit!",
      id: "Sisi lurus membentang lurus dari satu titik sudut ke titik sudut berikutnya. Kalau jumlah sisinya cocok, penutupnya pasti pas!",
    },
    min: 5.2,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "flag",
    say: {
      en: "Let's put a little flag on the first side so we remember where we started and never count it twice.",
      id: "Ayo pasang bendera kecil di sisi pertama supaya kita ingat tempat mulai dan tidak menghitungnya dua kali.",
    },
    min: 5.2,
    sfx: [{ at: 0.5, kind: "pop", step: 3 }],
  },
  {
    id: "guess",
    turn: true,
    say: {
      en: "Before we count every side, which patch do you think fits this hole? Take a guess!",
      id: "Sebelum kita hitung semua sisinya, penutup mana yang menurutmu pas di lubang ini? Coba tebak!",
    },
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "guessed",
    say: {
      en: "Good guess! Let's trace every straight side of the hole to be completely sure.",
      id: "Tebakan bagus! Ayo telusuri setiap sisi lurus lubang ini untuk memastikannya.",
    },
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "trace",
    turn: true,
    say: {
      en: "Tap a straight side to place your start flag, then tap each straight side once. Don't count side one twice, then fit the patch!",
      id: "Ketuk satu sisi lurus untuk memasang bendera awal, lalu ketuk setiap sisi lurus satu kali. Jangan hitung sisi satu dua kali, lalu pasang penutupnya!",
    },
  },
  {
    id: "sealed",
    say: {
      en: `${Word("en", first)} straight sides! The ${SHAPE_NAME.en[first]} patch snaps right in, and the wind stops!`,
      id: `${Word("id", first)} sisi lurus! Penutup ${SHAPE_NAME.id[first]} langsung pas, dan anginnya berhenti!`,
    },
    min: 4.8,
    sfx: [
      { at: 0.1, kind: "tada" },
      { at: 1.0, kind: "thud" },
    ],
  },
  {
    id: "whyFlag",
    say: {
      en: `Stopping before the flag kept us from counting side one twice. That gave us the exact count: ${word("en", first)}!`,
      id: `Karena berhenti sebelum bendera, kita tidak menghitung sisi satu dua kali. Jumlah sisinya tepat: ${word("id", first)}!`,
    },
    min: 5.2,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "window",
    say: {
      en: "Wait — there is one more open panel on the other side of the rover!",
      id: "Tunggu — masih ada satu lubang lagi di sisi lain rover!",
    },
    min: 4,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "alone",
    turn: true,
    say: {
      en: "This one is all yours! Count its straight sides — you can tap sides to mark them — then pick the number.",
      id: "Yang ini tugasmu sendiri! Hitung sisi lurusnya — kamu boleh mengetuk sisi untuk menandainya — lalu pilih angkanya.",
    },
  },
  {
    id: "aloneSolved",
    say: {
      en: `Yes, ${word("en", second)} straight sides! The ${SHAPE_NAME.en[second]} patch seals the rover tight!`,
      id: `Benar, ${word("id", second)} sisi lurus! Penutup ${SHAPE_NAME.id[second]} menutup rover dengan rapat!`,
    },
    min: 4.8,
    sfx: [
      { at: 0.1, kind: "tada" },
      { at: 1.0, kind: "thud" },
    ],
  },
  {
    id: "recap",
    say: {
      en: "To count sides on any 2D shape, mark where you start, count each straight side once, and stop before the flag.",
      id: "Untuk menghitung sisi bangun datar, tandai sisi awal, hitung setiap sisi lurus satu kali, lalu berhenti sebelum bendera.",
    },
    min: 5.8,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "circle",
    say: {
      en: "What about a round wheel? A circle is curved all the way around, so it has zero straight sides!",
      id: "Bagaimana dengan roda bundar? Lingkaran melengkung penuh di sekelilingnya, jadi punya nol sisi lurus!",
    },
    min: 5.4,
    sfx: [{ at: 0.4, kind: "pop", step: 4 }],
  },
  {
    id: "real",
    say: {
      en: "You see shapes everywhere: a triangle road sign has three sides, a book cover has four sides, and a wheel has zero straight sides!",
      id: "Bangun datar ada di mana-mana: rambu segitiga punya tiga sisi, sampul buku punya empat sisi, dan roda punya nol sisi lurus!",
    },
    min: 6.2,
    sfx: [
      { at: 0.4, kind: "pop", step: 1 },
      { at: 2.4, kind: "pop", step: 3 },
      { at: 4.2, kind: "pop", step: 5 },
    ],
  },
  {
    id: "bye",
    say: {
      en: "The rover is sealed and ready to roll! Now try counting sides on your own. Bye!",
      id: "Rovernya sudah rapat dan siap jalan! Sekarang coba hitung sisi bangun datar sendiri, ya. Dadah!",
    },
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const AT_HATCH = { x: 1, y: 0.2 };
const UP = { x: 0.8, y: -1 };
const POSES: Record<string, AliPose> = {
  wind: { left: 70, right: 70, mood: "wow", look: AT_HATCH },
  patches: { right: 110, look: AT_HATCH },
  straight: { right: 120, look: AT_HATCH },
  flag: { right: 130, look: AT_HATCH },
  guess: { left: 135, mood: "puzzled", look: AT_HATCH },
  guessed: { right: 130, look: AT_HATCH },
  trace: { right: 90, look: AT_HATCH },
  sealed: { left: 150, right: 150, mood: "wow", look: AT_HATCH },
  whyFlag: { right: 130, look: UP },
  window: { left: 80, right: 110, mood: "wow", look: AT_HATCH },
  alone: { left: 135, mood: "puzzled", look: AT_HATCH },
  aloneSolved: { left: 150, right: 150, mood: "wow", look: AT_HATCH },
  recap: { right: 140, look: UP },
  circle: { right: 140, look: UP },
  real: { right: 140, look: UP },
};

type TriesState = { run?: number; wrong: number[] };
type TraceState = { run?: number; order: number[] };
const NO_TRIES: TriesState = { wrong: [] };
const NO_TRACE: TraceState = { order: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

function PatchButtons({
  patches,
  wrong,
  onAnswer,
}: {
  patches: readonly ShapeSides[];
  wrong: number[];
  onAnswer: (sides: ShapeSides) => void;
}) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-2 px-3 pb-3 short:pb-2">
      <TapHere />
      {patches.map((sides) => {
        const off = wrong.includes(sides);
        const name = t(`movie.roverHatch.shapes.${sides}`);
        return (
          <button
            key={sides}
            type="button"
            aria-disabled={off}
            aria-label={t("movie.roverHatch.patchButton", { shape: name })}
            onClick={() => onAnswer(sides)}
            className={`inline-flex min-h-16 min-w-12 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-1.5 font-extrabold short:min-h-14 ${FOCUS} ${
              off
                ? "border-2 border-slate-500 bg-slate-800 text-slate-300"
                : "bg-[#FDE68A] text-[#111827] hover:bg-white"
            }`}
          >
            <svg viewBox="-26 -26 52 52" className="h-8 w-8 shrink-0 short:h-7 short:w-7" aria-hidden="true">
              <g opacity={off ? 0.45 : 1}>
                <ShapeGlyph sides={sides} radius={20} fill={PATCH_COLORS[sides]} stroke="#0B1026" strokeWidth={2.5} />
              </g>
              {off ? <path d="M-18 18 L18 -18" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" /> : null}
            </svg>
            <span className={`text-xs leading-tight sm:text-sm ${off ? "line-through decoration-2" : ""}`}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}

function SideNumberButtons({
  options,
  wrong,
  onAnswer,
}: {
  options: readonly number[];
  wrong: number[];
  onAnswer: (value: number) => void;
}) {
  return (
    <div className="mx-auto grid max-w-xl grid-cols-4 gap-2 px-3 pb-3 short:pb-2">
      <TapHere />
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onAnswer(value)}
            className={`min-h-14 min-w-12 rounded-2xl text-2xl font-extrabold short:min-h-12 ${FOCUS} ${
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
  controls,
}: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [guessing, setGuessing] = useState<TriesState>(NO_TRIES);
  const [tracing, setTracing] = useState<TraceState>(NO_TRACE);
  const [aloneTries, setAloneTries] = useState<TriesState>(NO_TRIES);
  const [aloneMarks, setAloneMarks] = useState<TraceState>(NO_TRACE);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { first, patches, second, choices } = numbers;
  const after = (id: string) => at(id) >= 0;
  const pop = (k: number) => (calm ? Math.ceil(k) : backOut(k));
  const show = (k: number) => (calm ? Math.ceil(k) : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [view.w > 500 ? 1.24 : 1.12, view.w > 500 ? 150 : 185, 212],
    wind: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = <T extends { run?: number }>(state: T, id: string, none: T) => (state.run === runs[id] ? state : none);
  const guess = mine(guessing, "guess", NO_TRIES);
  const trace = mine(tracing, "trace", NO_TRACE);
  const own = mine(aloneTries, "alone", NO_TRIES);
  const marks = mine(aloneMarks, "alone", NO_TRACE);

  // --- Challenge 1: predict which patch fits the hole -------------------------
  const answerGuess = (sides: ShapeSides) => {
    if (turn !== "guess" || guess.wrong.includes(sides)) return;
    if (sides === first) {
      solve();
      return;
    }
    sfx("oops");
    const key = sides < first ? "movie.roverHatch.guessTooFew" : "movie.roverHatch.guessTooMany";
    react(t(key, { shape: t(`movie.roverHatch.shapeWords.${sides}`), count: sides }));
    setGuessing({
      run: runs.guess,
      wrong: [...guess.wrong, sides],
    });
  };

  // --- Challenge 2: trace every straight side one by one ----------------------
  const pressTraceEdge = (edgeIndex: number) => {
    if (turn !== "trace") return;
    const pos = trace.order.indexOf(edgeIndex);
    if (pos === 0) {
      sfx("oops");
      react(
        trace.order.length === first
          ? t("movie.roverHatch.startSideTwiceDone")
          : t("movie.roverHatch.startSideTwice")
      );
      return;
    }
    if (pos > 0) {
      sfx("oops");
      react(
        trace.order.length === first
          ? t("movie.roverHatch.allSidesCounted", { count: first })
          : t("movie.roverHatch.sideAlreadyCounted", { num: pos + 1 })
      );
      return;
    }
    const order = [...trace.order, edgeIndex];
    setTracing({ run: runs.trace, order });
    sfx("pop", order.length);
    if (order.length === first) {
      react(t("movie.roverHatch.allSidesCounted", { count: first }));
    } else if (order.length === 1) {
      react(t("movie.roverHatch.firstSideMarked"));
    } else {
      react(t("movie.roverHatch.countedSoFar", { count: order.length }));
    }
  };

  const confirmTrace = () => {
    if (turn !== "trace") return;
    if (trace.order.length === 0) {
      sfx("oops");
      react(t("movie.roverHatch.traceStartFirst"));
      return;
    }
    if (trace.order.length < first) {
      sfx("oops");
      react(t("movie.roverHatch.traceMoreSides", { count: trace.order.length }));
      return;
    }
    solve();
  };

  // --- Challenge 3: count straight sides on the second window alone -----------
  const pressAloneEdge = (edgeIndex: number) => {
    if (turn !== "alone") return;
    if (marks.order.includes(edgeIndex)) {
      sfx("oops");
      if (marks.order[0] === edgeIndex) {
        react(t("movie.roverHatch.aloneStartTwice"));
      } else if (marks.order.length === second) {
        react(t("movie.roverHatch.aloneAllMarked"));
      } else {
        react(t("movie.roverHatch.aloneAlreadyMarked"));
      }
      return;
    }
    const order = [...marks.order, edgeIndex];
    setAloneMarks({ run: runs.alone, order });
    sfx("pop", order.length);
    if (order.length === 1) {
      react(t("movie.roverHatch.aloneFlagPlaced"));
    } else if (order.length === second) {
      react(t("movie.roverHatch.aloneAllMarked"));
    }
  };

  const answerAlone = (value: number) => {
    if (turn !== "alone" || own.wrong.includes(value)) return;
    if (value === second) {
      solve();
      return;
    }
    sfx("oops");
    let hint: string;
    if (value === second + 1) {
      hint = t("movie.roverHatch.aloneCountedTwice", { value });
    } else if (value === first) {
      hint = t("movie.roverHatch.aloneFirstHatch", { value });
    } else if (value < second) {
      hint = t("movie.roverHatch.aloneTooFew", { value });
    } else {
      hint = t("movie.roverHatch.aloneTooMany", { value });
    }
    react(hint);
    setAloneTries({
      run: runs.alone,
      wrong: [...own.wrong, value],
    });
  };

  // --- Scene choreography -----------------------------------------------------
  const roverX = X(265);
  const roverY = 232;
  const swap = calm ? (after("window") ? 1 : 0) : easeInOut(since("window", 0.1, 1.1));
  const showBoard = now === "recap" || now === "circle" || now === "real";
  const patch1Fly = after("sealed") ? (calm ? 1 : easeInOut(since("sealed", 0.15, 0.85))) : 0;
  const patch2Fly = after("aloneSolved") ? (calm ? 1 : easeInOut(since("aloneSolved", 0.15, 0.85))) : 0;
  const sealed1 = patch1Fly >= 1;
  const sealed2 = patch2Fly >= 1;
  const wind1 = after("wind") && !sealed1 && swap < 0.5 ? show(since("wind", 0.1, 0.4)) * (1 - patch1Fly) : 0;
  const wind2 = after("window") && !sealed2 && swap > 0.5 ? show(since("window", 0.5, 0.4)) * (1 - patch2Fly) : 0;

  // Keep completed marks visible immediately after solve() even when paused (no 1-frame reset).
  const traceDone = after("sealed") || (after("trace") && turn !== "trace");
  const aloneDone = after("aloneSolved") || (after("alone") && turn !== "alone");

  const firstOrder = traceDone
    ? trace.order.length === first
      ? trace.order
      : Array.from({ length: first }, (_, i) => i)
    : turn === "trace"
      ? trace.order
      : after("flag") && !after("trace")
        ? [0]
        : [];

  const secondOrder = aloneDone
    ? marks.order.length === second
      ? marks.order
      : Array.from({ length: second }, (_, i) => i)
    : turn === "alone"
      ? marks.order
      : [];

  const jump = Math.min(12, hop("sealed", 3) + hop("aloneSolved", 3) + hop("bye", 2));
  const patch1Pos = flight(patch1Fly, { x: roverX - 10, y: 74 }, { x: roverX, y: roverY + 22 }, 26);
  const patch2Pos = flight(patch2Fly, { x: roverX - 10, y: 74 }, { x: roverX, y: roverY + 22 }, 26);

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 64, y: 42, scale: 0.7 }}>
      {/* Rover panel 1: first hatch */}
      {swap < 1 ? (
        <g transform={`translate(${-swap * view.w * 1.2} 0)`}>
          <RoverHull x={roverX} y={roverY} wind={wind1} wall={calm ? 0 : wall} calm={calm} sealed={sealed1}>
            <TraceablePolygon
              sides={first}
              radius={60}
              fill={sealed1 ? PATCH_COLORS[first] : "#0B1026"}
              markedOrder={firstOrder}
              startEdgeIndex={firstOrder[0]}
              showNumbers={true}
              interactive={turn === "trace"}
              edgeLabel={(_edgeIdx, countPos) =>
                countPos === 1
                  ? t("movie.roverHatch.sideStartLabel")
                  : countPos > 1
                    ? t("movie.roverHatch.sideNumberedLabel", { num: countPos })
                    : t("movie.roverHatch.sideUncountedLabel")
              }
              onPressEdge={pressTraceEdge}
              center={
                <text
                  data-testid="hatch-count"
                  y="7"
                  textAnchor="middle"
                  fontSize="26"
                  fontWeight="800"
                  fill={sealed1 ? "#0B1026" : "#FDE68A"}
                  pointerEvents="none"
                >
                  {traceDone ? String(first) : turn === "trace" && trace.order.length > 0 ? String(trace.order.length) : "?"}
                </text>
              }
            />
          </RoverHull>

          {/* Patch tray shown during `patches`, `straight`, `flag`, and `guess` */}
          {after("patches") && !after("trace") && show(since("patches", 0, 0.4)) > 0 ? (
            <g transform={`translate(${roverX} 68)`} opacity={show(since("patches", 0, 0.4))}>
              <rect x="-106" y="-32" width="212" height="64" rx="16" fill="#1E1B4B" fillOpacity="0.88" stroke="#818CF8" strokeWidth="2.5" />
              {patches.map((sides, i) => {
                const k = pop(since("patches", 0.4 + i * 0.4, 0.35));
                return k > 0 ? (
                  <g key={sides} transform={`translate(${(i - 1) * 66} 0) scale(${k})`}>
                    <ShapeGlyph sides={sides} radius={20} fill={PATCH_COLORS[sides]} stroke="#FFFFFF" strokeWidth={2.5} corners={after("straight")} />
                  </g>
                ) : null;
              })}
            </g>
          ) : null}

          {/* Flying patch snapping into the first hatch */}
          {after("sealed") && !sealed1 ? (
            <g transform={`translate(${patch1Pos.x} ${patch1Pos.y}) scale(${0.5 + 0.5 * patch1Fly})`}>
              <ShapeGlyph sides={first} radius={60} fill={PATCH_COLORS[first]} stroke="#FFFFFF" strokeWidth={3} />
            </g>
          ) : null}

          {/* Hint hand on first side if child has not started tracing */}
          {turn === "trace" && trace.order.length === 0 && at("trace") > 1.5 ? (
            <HintHand x={roverX + 38} y={roverY - 26} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
          ) : null}
        </g>
      ) : null}

      {/* Rover panel 2: second hatch (alone) */}
      {swap > 0 ? (
        <g transform={`translate(${(1 - swap) * view.w * 1.2} 0)`}>
          <RoverHull x={roverX} y={roverY} wind={wind2} wall={calm ? 0 : wall} calm={calm} sealed={sealed2}>
            <TraceablePolygon
              sides={second}
              radius={60}
              fill={sealed2 ? PATCH_COLORS[second] : "#0B1026"}
              markedOrder={secondOrder}
              startEdgeIndex={secondOrder[0]}
              showNumbers={aloneDone}
              interactive={turn === "alone"}
              edgeLabel={(_edgeIdx, countPos) =>
                countPos === 1
                  ? t("movie.roverHatch.sideStartLabel")
                  : countPos > 1
                    ? t("movie.roverHatch.sideMarkedLabel")
                    : t("movie.roverHatch.sideUncountedLabel")
              }
              onPressEdge={pressAloneEdge}
              center={
                <text
                  data-testid="window-count"
                  y="7"
                  textAnchor="middle"
                  fontSize="26"
                  fontWeight="800"
                  fill={sealed2 ? "#0B1026" : "#FDE68A"}
                  pointerEvents="none"
                >
                  {aloneDone ? String(second) : "?"}
                </text>
              }
            />
          </RoverHull>

          {/* Flying patch snapping into the second window */}
          {after("aloneSolved") && !sealed2 ? (
            <g transform={`translate(${patch2Pos.x} ${patch2Pos.y}) scale(${0.5 + 0.5 * patch2Fly})`}>
              <ShapeGlyph sides={second} radius={60} fill={PATCH_COLORS[second]} stroke="#FFFFFF" strokeWidth={3} />
            </g>
          ) : null}
        </g>
      ) : null}

      <AliActor at={at} wall={calm ? 0 : wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "guess" || now === "alone" ? <PuzzledMarks e={calm ? 9 : at(now)} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      {/* Teaching / Recap / Real-life board at top, well clear of Ali (y≈136) and rover antenna (y=116) */}
      {showBoard ? (
        <g transform="translate(200 58)" opacity={show(since(now, 0, 0.3))}>
          <rect x="-174" y="-43" width="348" height="86" rx="18" fill="#0B1026" fillOpacity="0.94" stroke="#818CF8" strokeWidth="3" />
          {now === "recap" ? (
            <g>
              <g transform="translate(-126 0)">
                <ShapeGlyph sides={6} radius={20} fill="#34D399" stroke="#FFFFFF" strokeWidth={2.5} corners />
                <StartFlag x={20} y={-18} scale={0.85} />
              </g>
              <text x="-76" y="-6" textAnchor="start" fontSize="16" fontWeight="800" fill="#FDE68A">
                {t("movie.roverHatch.recapRule")}
              </text>
              <text x="-76" y="18" textAnchor="start" fontSize="14" fontWeight="700" fill="#E2E8F0">
                {t("movie.roverHatch.recapSub")}
              </text>
            </g>
          ) : null}
          {now === "circle" ? (
            <g>
              <g transform="translate(-92 0)">
                <ShapeGlyph sides={0} radius={23} fill="#A78BFA" stroke="#FFFFFF" strokeWidth={3} />
              </g>
              <BigText x={-26} y={2} size={34} color="#FBBF24">
                0
              </BigText>
              <text x="4" y="6" textAnchor="start" fontSize="16" fontWeight="800" fill="#E2E8F0">
                {t("movie.roverHatch.zeroStraightSides")}
              </text>
            </g>
          ) : null}
          {now === "real" ? (
            <g transform="translate(0 2)">
              <RealLifeShapes
                signLabel={t("movie.roverHatch.realSign")}
                bookLabel={t("movie.roverHatch.realBook")}
                wheelLabel={t("movie.roverHatch.realWheel")}
              />
            </g>
          ) : null}
        </g>
      ) : null}

      <Confetti e={calm ? 0 : at("sealed")} x={roverX} y={roverY} />
      <Confetti e={calm ? 0 : at("aloneSolved")} x={roverX} y={roverY} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <PatchButtons patches={patches} wrong={guess.wrong} onAnswer={answerGuess} />
            ) : turn === "trace" ? (
              <div className="mx-auto flex max-w-xl justify-center px-3 pb-3 short:pb-2">
                <button
                  type="button"
                  onClick={confirmTrace}
                  className={`min-h-14 w-full max-w-xs rounded-2xl px-5 text-lg font-extrabold short:min-h-12 ${FOCUS} ${
                    trace.order.length === first
                      ? "bg-[#34D399] text-[#0B1026] hover:bg-[#6EE7B7]"
                      : "bg-[#FDE68A] text-[#111827] hover:bg-white"
                  }`}
                >
                  {t("movie.roverHatch.fitPatch")}
                </button>
              </div>
            ) : (
              <SideNumberButtons options={choices} wrong={own.wrong} onAnswer={answerAlone} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = HATCH_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "flag", at: 2 },
  };
});

export const ROVER_HATCH_MOVIE: LessonMovie = { ...firstPlay!, replays };
