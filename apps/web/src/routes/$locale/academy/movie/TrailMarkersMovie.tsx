import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { flight, LiftoffSmoke, PALETTES, PuzzledMarks, Rocket, sceneClock, SpaceStage } from "./stage";
import { backOut, clamp01, easeInOut, type MovieCue } from "./timeline";
import {
  gateX,
  LooseMarker,
  MarkerPost,
  RealLifeBoard,
  SkyBoard,
  StarTrailPath,
  TRAIL_Y,
  TrailHopArc,
  trailX,
  WarmupNumberLine,
  WindGust,
} from "./trailMarkersArt";

type Side = "before" | "after";

type Numbers = {
  /** Middle marker that stayed standing on the first trail. Its two neighbors (anchor - 1, anchor + 1) blew off. */
  anchor: number;
  /** Choices for Challenge 1 (predict just before): anchor - 1, anchor + 1 (swapped), anchor - 2 (two steps back). */
  predictOptions: readonly [number, number, number];
  /** Which fallen marker Ali picks up first in Challenge 2, so replays cannot be solved by rote left-then-right taps. */
  firstPlace: Side;
  /** Middle marker near the rocket for Challenge 3 (alone, with no outer trail markers shown). */
  alone: number;
  /** Choices for Challenge 3a (just after alone): alone + 1, alone - 1, alone, alone + 2. */
  aloneAfterOptions: readonly [number, number, number, number];
  /** Choices for Challenge 3b (just before alone): alone - 1, alone + 1, alone, alone - 2. */
  aloneBeforeOptions: readonly [number, number, number, number];
};

/** Fixed tested number sets for first play and "Watch again". Button positions vary across replays. */
export const TRAIL_NUMBERS: readonly Numbers[] = [
  {
    anchor: 14,
    predictOptions: [15, 13, 12],
    firstPlace: "before",
    alone: 8,
    aloneAfterOptions: [7, 10, 9, 8],
    aloneBeforeOptions: [9, 7, 6, 8],
  },
  {
    anchor: 9,
    predictOptions: [8, 7, 10],
    firstPlace: "after",
    alone: 17,
    aloneAfterOptions: [18, 16, 19, 17],
    aloneBeforeOptions: [18, 15, 17, 16],
  },
  {
    anchor: 18,
    predictOptions: [16, 19, 17],
    firstPlace: "before",
    alone: 11,
    aloneAfterOptions: [10, 12, 13, 11],
    aloneBeforeOptions: [10, 12, 9, 11],
  },
];

const buildCues = ({ anchor, firstPlace, alone }: Numbers, again: boolean): MovieCue[] => {
  const before = anchor - 1;
  const after = anchor + 1;
  const firstMarker = firstPlace === "before" ? before : after;
  const aloneBefore = alone - 1;
  const aloneAfter = alone + 1;

  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Another gust just blew two markers off the Star Trail!",
            id: "Assalamualaikum, ini Ali lagi! Angin kencang kembali meniup dua penanda di Jalur Bintang!",
          }
        : {
            en: "Hi, it's Ali! I'm following the Star Trail on Terra Pebble to my rocket.",
            id: "Assalamualaikum, ini Ali! Aku mengikuti Jalur Bintang di Planet Kerikil menuju roketku.",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "gust",
      say: {
        en: `Whoa, a space wind gust! It blew two markers right off the trail beside ${word("en", anchor)}!`,
        id: `Waduh, ada angin kencang! Dua penanda di samping ${word("id", anchor)} ikut terbang!`,
      },
      min: 5.2,
      sfx: [{ at: 0.3, kind: "whoosh" }, { at: 1.5, kind: "thud" }],
    },
    {
      id: "stuck",
      say: {
        en: "I can't walk on until both markers are back in the right holes!",
        id: "Aku belum bisa lanjut kalau kedua penanda belum kembali ke lubang yang tepat!",
      },
      min: 4.6,
      sfx: [{ at: 0.2, kind: "oops" }],
    },
    {
      id: "modelIntro",
      say: {
        en: "A number line can help! Look at four in the middle. Numbers grow as we move right.",
        id: "Garis bilangan bisa membantu! Lihat angka empat di tengah. Ke kanan angkanya makin besar.",
      },
      min: 5.6,
      sfx: [{ at: 0.25, kind: "idea" }],
    },
    {
      id: "modelBack",
      say: {
        en: "Look one step back to the left. Three comes just before four!",
        id: "Lihat satu langkah mundur ke kiri. Tiga tepat sebelum empat!",
      },
      min: 5.2,
      sfx: [{ at: 0.4, kind: "pop", step: 1 }],
    },
    {
      id: "modelAhead",
      say: {
        en: "Now look one step ahead to the right. Five comes just after four!",
        id: "Sekarang lihat satu langkah maju ke kanan. Lima tepat sesudah empat!",
      },
      min: 5.2,
      sfx: [{ at: 0.4, kind: "pop", step: 3 }],
    },
    {
      id: "backToTrail",
      say: {
        en: `Now let's look at ${word("en", anchor)} on our trail. One empty hole is on each side.`,
        id: `Sekarang lihat ${word("id", anchor)} di jalur kita. Ada satu lubang kosong di tiap sisinya.`,
      },
      min: 5.0,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "predictBefore",
      turn: true,
      say: {
        en: `Take a guess first! What number comes just before ${word("en", anchor)}?`,
        id: `Coba tebak dulu! Bilangan apa yang tepat sebelum ${word("id", anchor)}?`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "predicted",
      say: {
        en: `${Word("en", before)}? Smart thinking! Look, I found both fallen markers in the dust!`,
        id: `${Word("id", before)}? Pintar! Lihat, aku menemukan kedua penanda di debu bintang!`,
      },
      min: 4.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "placeMarkers",
      turn: true,
      say: {
        en: `Let's put them in the right holes! I'm holding marker ${word("en", firstMarker)}. Which hole does it belong in?`,
        id: `Ayo pasang penandanya ke lubang yang tepat! Aku memegang penanda ${word("id", firstMarker)}. Lubang mana yang cocok?`,
      },
      sfx: [{ at: 0.15, kind: "pop" }],
    },
    {
      id: "trailFixed",
      say: {
        en: `${Word("en", before)}, ${word("en", anchor)}, ${word("en", after)}! ${Word("en", before)} is just before ${word("en", anchor)}, and ${word("en", after)} is just after ${word("en", anchor)}!`,
        id: `${Word("id", before)}, ${word("id", anchor)}, ${word("id", after)}! ${Word("id", before)} tepat sebelum ${word("id", anchor)}, dan ${word("id", after)} tepat sesudah ${word("id", anchor)}!`,
      },
      min: 6.2,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 1.0, kind: "pop", step: 1 }, { at: 1.7, kind: "pop", step: 3 }],
    },
    {
      id: "ridgeIntro",
      say: {
        en: `Almost at my rocket! Here is marker ${word("en", alone)}, and both sides are missing too.`,
        id: `Hampir sampai di roketku! Di sini ada penanda ${word("id", alone)}, dan kedua sisinya juga kosong.`,
      },
      min: 5.4,
      sfx: [{ at: 0.2, kind: "whoosh" }, { at: 1.3, kind: "thud" }],
    },
    {
      id: "aloneAfter",
      turn: true,
      say: {
        en: `This part is all yours! What number comes just after ${word("en", alone)}?`,
        id: `Bagian ini tugasmu sendiri! Bilangan apa yang tepat sesudah ${word("id", alone)}?`,
      },
    },
    {
      id: "gotAloneAfter",
      say: {
        en: `Yes, ${word("en", aloneAfter)}! One step ahead of ${word("en", alone)} is ${word("en", aloneAfter)}.`,
        id: `Benar, ${word("id", aloneAfter)}! Satu langkah maju dari ${word("id", alone)} adalah ${word("id", aloneAfter)}.`,
      },
      min: 4.2,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "aloneBefore",
      turn: true,
      say: {
        en: `Now for the other side! What number comes just before ${word("en", alone)}?`,
        id: `Sekarang sisi satunya! Bilangan apa yang tepat sebelum ${word("id", alone)}?`,
      },
    },
    {
      id: "gotAloneBefore",
      say: {
        en: `${Word("en", aloneBefore)}! ${Word("en", aloneBefore)}, ${word("en", alone)}, ${word("en", aloneAfter)} — the whole Star Trail is ready!`,
        id: `${Word("id", aloneBefore)}! ${Word("id", aloneBefore)}, ${word("id", alone)}, ${word("id", aloneAfter)} — seluruh Jalur Bintang sudah siap!`,
      },
      min: 5.2,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: "Remember: on a number line, look one step back for just before, and one step ahead for just after!",
        id: "Ingat ya: di garis bilangan, mundur satu langkah untuk tepat sebelum, dan maju satu langkah untuk tepat sesudah!",
      },
      min: 6.0,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You use before and after in real life too — flipping one page back or ahead in a storybook, or reading a ruler!",
        id: "Kamu juga memakainya sehari-hari — membalik halaman buku cerita ke belakang atau depan, atau membaca penggaris!",
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Now you can name the number just before and after up to twenty! Try some more on your own. Bye!",
        id: "Sekarang kamu bisa menyebutkan bilangan sebelum dan sesudah sampai dua puluh! Coba lagi sendiri, ya. Dadah!",
      },
      min: 5.0,
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const LOOK_RIGHT = { x: 1, y: 0.3 };
const LOOK_DOWN = { x: 0.4, y: 1 };
const LOOK_UP = { x: 0.5, y: -0.9 };

const POSES: Record<string, AliPose> = {
  gust: { left: 130, right: 130, mood: "wow", look: LOOK_RIGHT },
  stuck: { left: 120, right: 120, mood: "puzzled", look: LOOK_DOWN },
  modelIntro: { right: 140, look: LOOK_UP },
  modelBack: { right: 140, look: LOOK_UP },
  modelAhead: { right: 140, look: LOOK_UP },
  backToTrail: { right: 90, look: LOOK_RIGHT },
  predictBefore: { left: 125, mood: "puzzled", look: LOOK_RIGHT },
  predicted: { left: 145, right: 145, mood: "wow", look: LOOK_RIGHT },
  placeMarkers: { right: 110, look: LOOK_RIGHT },
  trailFixed: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  ridgeIntro: { left: 120, right: 120, mood: "puzzled", look: LOOK_RIGHT },
  aloneAfter: { right: 125, mood: "puzzled", look: LOOK_RIGHT },
  gotAloneAfter: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  aloneBefore: { left: 125, mood: "puzzled", look: LOOK_RIGHT },
  gotAloneBefore: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[] };
type PlaceState = {
  run?: number;
  beforePlaced: boolean;
  afterPlaced: boolean;
  placedAt: { before: number; after: number };
  wrongSide?: Side;
  wrongAt: number;
};

const NO_TRIES: Tries = { wrong: [] };
const NO_PLACE: PlaceState = { beforePlaced: false, afterPlaced: false, placedAt: { before: -9, after: -9 }, wrongAt: -9 };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Accessible row of 3 or 4 big number buttons (every button >= 48x48 px). */
function ChoiceButtons({ options, wrong, onPick }: { options: readonly number[]; wrong: number[]; onPick: (value: number) => void }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-2 px-3 pb-3 short:pb-2 short-wide:gap-1.5 ${options.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
      <TapHere />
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

/** Two directional hole buttons for placing the fallen markers (never colour alone). */
function HoleControls({ anchor, onChoose }: { anchor: number; onChoose: (side: Side) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-lg grid-cols-2 gap-2.5 px-3 pb-3 short:pb-2 short-wide:gap-1.5">
      <button
        type="button"
        onClick={() => onChoose("before")}
        className={`inline-flex min-h-14 min-w-12 items-center justify-center gap-1.5 rounded-2xl bg-[#FB923C] px-2.5 text-base font-extrabold text-[#0B1026] hover:bg-[#FDBA74] sm:text-lg short:min-h-12 short-wide:px-2 short-wide:text-sm ${FOCUS}`}
      >
        <ArrowLeft className="h-5 w-5 shrink-0 stroke-[3]" aria-hidden="true" />
        {t("movie.trailMarkers.beforeButton", { anchor })}
      </button>
      <button
        type="button"
        onClick={() => onChoose("after")}
        className={`inline-flex min-h-14 min-w-12 items-center justify-center gap-1.5 rounded-2xl bg-[#34D399] px-2.5 text-base font-extrabold text-[#0B1026] hover:bg-[#6EE7B7] sm:text-lg short:min-h-12 short-wide:px-2 short-wide:text-sm ${FOCUS}`}
      >
        {t("movie.trailMarkers.afterButton", { anchor })}
        <ArrowRight className="h-5 w-5 shrink-0 stroke-[3]" aria-hidden="true" />
      </button>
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
  const [predictState, setPredictState] = useState(NO_TRIES);
  const [placeState, setPlaceState] = useState(NO_PLACE);
  const [aloneAfterState, setAloneAfterState] = useState(NO_TRIES);
  const [aloneBeforeState, setAloneBeforeState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { anchor, predictOptions, firstPlace, alone, aloneAfterOptions, aloneBeforeOptions } = numbers;
  const before = anchor - 1;
  const afterVal = anchor + 1;
  const secondPlace: Side = firstPlace === "before" ? "after" : "before";

  const past = (id: string) => at(id) >= 0;
  const pop = (k: number) => (calm ? 1 : backOut(k));
  const show = (k: number) => (calm ? 1 : k);

  const mine = <T extends { run?: number }>(state: T, id: string, none: T) => (state.run === runs[id] ? state : none);
  const predict = mine(predictState, "predictBefore", NO_TRIES);
  const placed = mine(placeState, "placeMarkers", NO_PLACE);
  const ownAfter = mine(aloneAfterState, "aloneAfter", NO_TRIES);
  const ownBefore = mine(aloneBeforeState, "aloneBefore", NO_TRIES);

  const miss = (id: string, tries: Tries, set: (next: Tries) => void, value: number, hint: string) => {
    sfx("oops");
    react(hint);
    set({ run: runs[id], wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value] });
  };

  // --- Challenge 1: predict just before anchor ---------------------------------
  const handlePredict = (value: number) => {
    if (value === before) {
      solve();
      return;
    }
    const hint =
      value === afterVal
        ? t("movie.trailMarkers.predictSwapped", { value, anchor })
        : t("movie.trailMarkers.predictTwoBack", { value, anchor });
    miss("predictBefore", predict, setPredictState, value, hint);
  };

  // --- Challenge 2: hands-on placement of both fallen markers -----------------
  const firstPlaced = firstPlace === "before" ? placed.beforePlaced : placed.afterPlaced;
  const currentSide: Side = firstPlaced ? secondPlace : firstPlace;
  const currentMarker = currentSide === "before" ? before : afterVal;
  const waitingMarker = currentSide === "before" ? afterVal : before;
  const bothWaiting = !placed.beforePlaced && !placed.afterPlaced;

  const handlePlace = (side: Side) => {
    if (turn !== "placeMarkers") return;
    if (side === currentSide) {
      const next: PlaceState = {
        run: runs.placeMarkers,
        beforePlaced: placed.beforePlaced || side === "before",
        afterPlaced: placed.afterPlaced || side === "after",
        placedAt: {
          before: side === "before" ? wall : placed.placedAt.before,
          after: side === "after" ? wall : placed.placedAt.after,
        },
        wrongAt: -9,
      };
      setPlaceState(next);
      if (next.beforePlaced && next.afterPlaced) {
        sfx("pop", 5);
        solve();
      } else {
        sfx("pop", 3);
        const prompt = t("movie.trailMarkers.nextMarker", {
          placed: currentMarker,
          next: waitingMarker,
          anchor,
        });
        react(prompt, prompt);
      }
      return;
    }
    sfx("oops");
    setPlaceState({ ...placed, run: runs.placeMarkers, wrongSide: side, wrongAt: wall });
    const hint =
      currentSide === "before"
        ? t("movie.trailMarkers.placeBeforeWrong", { marker: currentMarker, anchor })
        : t("movie.trailMarkers.placeAfterWrong", { marker: currentMarker, anchor });
    react(hint);
  };

  // --- Challenge 3a & 3b: independent just-after, then just-before -------------
  const handleAloneAfter = (value: number) => {
    if (value === alone + 1) {
      solve();
      return;
    }
    const hint =
      value === alone - 1
        ? t("movie.trailMarkers.aloneAfterSwapped", { value, anchor: alone })
        : value === alone
          ? t("movie.trailMarkers.aloneAfterSame", { anchor: alone })
          : t("movie.trailMarkers.aloneAfterTooFar", { value, anchor: alone });
    miss("aloneAfter", ownAfter, setAloneAfterState, value, hint);
  };

  const handleAloneBefore = (value: number) => {
    if (value === alone - 1) {
      solve();
      return;
    }
    const hint =
      value === alone + 1
        ? t("movie.trailMarkers.aloneBeforeSwapped", { value, anchor: alone })
        : value === alone
          ? t("movie.trailMarkers.aloneBeforeSame", { anchor: alone })
          : t("movie.trailMarkers.aloneBeforeTooFar", { value, anchor: alone });
    miss("aloneBefore", ownBefore, setAloneBeforeState, value, hint);
  };

  // --- Which section of the Star Trail is shown --------------------------------
  const onGate = past("ridgeIntro");
  const gustProgress = now === "gust" ? since("gust", 0.25, 2.2) : past("gust") ? 1 : 0;

  // First trail: before/after markers never show numerals before the learner solves predictBefore & places them.
  const blowProgress = now === "gust" ? since("gust", 0.65, 1.5) : 0;
  const beforeBlown = !past("gust") || (!calm && now === "gust" && blowProgress === 0);
  const inPlaceOrAfter = past("placeMarkers");
  const trailBeforeFilled = (inPlaceOrAfter && placed.beforePlaced) || past("trailFixed");
  const trailAfterFilled = (inPlaceOrAfter && placed.afterPlaced) || past("trailFixed");
  const gateAfterFilled = past("gotAloneAfter");
  const gateBeforeFilled = past("gotAloneBefore");

  // Bounce feedback on wrong hole during placeMarkers (skipped in calm mode)
  const wrongShake =
    !calm && turn === "placeMarkers" && placed.wrongSide && wall - placed.wrongAt < 0.45
      ? Math.sin((wall - placed.wrongAt) * 42) * 7 * (1 - (wall - placed.wrongAt) / 0.45)
      : 0;

  // Smooth flight animation when a marker lands in its hole (also completes after the second placement solves)
  const heldOrigin = { x: 200, y: 164 };
  const beforeFlight = inPlaceOrAfter && placed.beforePlaced ? (calm ? 1 : clamp01((wall - placed.placedAt.before) / 0.4)) : 0;
  const afterFlight = inPlaceOrAfter && placed.afterPlaced ? (calm ? 1 : clamp01((wall - placed.placedAt.after) / 0.4)) : 0;
  const beforeFlying = inPlaceOrAfter && !onGate && placed.beforePlaced && beforeFlight < 1;
  const afterFlying = inPlaceOrAfter && !onGate && placed.afterPlaced && afterFlight < 1;
  const anyFlying = beforeFlying || afterFlying;

  // Ali pose & celebration
  const walkIn = calm ? 1 : easeInOut(since("hello", 0, 0.9));
  const celebrate = hop("trailFixed", 2) + hop("gotAloneAfter", 2) + hop("gotAloneBefore", 2) + hop("bye", 2);
  const basePose = POSES[now] ?? {};
  const wave = now === "hello" || now === "bye" ? 142 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const aliPose: AliPose = wave ? { ...basePose, right: wave } : basePose;
  const aliX = X(54) - (1 - walkIn) * 160;
  const aliY = 278 - Math.min(20, celebrate);

  const showWarmup = now === "modelIntro" || now === "modelBack" || now === "modelAhead" || now === "recap";
  const warmupPhase = now === "modelIntro" ? "base" : now === "modelBack" ? "before" : "both";
  const showTrailArcs = !onGate && (past("trailFixed") || (inPlaceOrAfter && (placed.beforePlaced || placed.afterPlaced)));
  const showGateArcs = onGate && (gateAfterFilled || gateBeforeFilled);

  const rocketX = X(354);
  const rocketScale = onGate ? 0.54 : 0.44;

  const heldBob = calm ? 0 : Math.sin(wall * 3.2) * 4;
  const beforeHoleTarget = { x: trailX(-1), y: TRAIL_Y - 26 };
  const afterHoleTarget = { x: trailX(1), y: TRAIL_Y - 26 };

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 344, y: 48, scale: 0.68 }}>
      {/* Rocket waiting ahead on Terra Pebble */}
      <g transform={`translate(${rocketX} ${onGate ? 278 : 264}) scale(${rocketScale})`} opacity={onGate ? 0.96 : 0.76}>
        <Rocket flame={now === "bye" ? 0.75 : 0} wall={calm ? 0 : wall} screen={gateBeforeFilled ? t("movie.trailMarkers.rocketGo") : "?"} />
      </g>

      {/* Star Trail number line */}
      <StarTrailPath nearRocket={onGate} />

      {!onGate ? (
        <g data-testid="main-trail">
          {/* Outer left marker (anchor - 2) */}
          <g transform={`translate(${trailX(-2)} ${TRAIL_Y})`}>
            <MarkerPost value={anchor - 2} filled={true} outer={true} testId="marker-outer-left" />
          </g>

          {/* Left hole / before marker (anchor - 1) */}
          <g transform={`translate(${trailX(-1)} ${TRAIL_Y})`}>
            {turn === "placeMarkers" && !placed.beforePlaced ? (
              <SceneButton label={t("movie.trailMarkers.beforeHole", { anchor })} onPress={() => handlePlace("before")}>
                <rect x="-38" y="-68" width="76" height="98" fill="transparent" />
                <MarkerPost value={before} filled={false} side="before" highlight={true} testId="marker-before" />
              </SceneButton>
            ) : (
              <MarkerPost
                value={before}
                filled={trailBeforeFilled && !beforeFlying}
                standingBlank={beforeBlown}
                side="before"
                highlight={trailBeforeFilled}
                scale={placed.beforePlaced ? 1 : past("trailFixed") ? pop(since("trailFixed", 0, 0.35)) : 1}
                testId="marker-before"
              />
            )}
          </g>

          {/* Center anchor marker */}
          <g transform={`translate(${trailX(0)} ${TRAIL_Y})`}>
            <MarkerPost value={anchor} filled={true} anchor={true} testId="marker-anchor" />
          </g>

          {/* Right hole / after marker (anchor + 1) */}
          <g transform={`translate(${trailX(1)} ${TRAIL_Y})`}>
            {turn === "placeMarkers" && !placed.afterPlaced ? (
              <SceneButton label={t("movie.trailMarkers.afterHole", { anchor })} onPress={() => handlePlace("after")}>
                <rect x="-38" y="-68" width="76" height="98" fill="transparent" />
                <MarkerPost value={afterVal} filled={false} side="after" highlight={true} testId="marker-after" />
              </SceneButton>
            ) : (
              <MarkerPost
                value={afterVal}
                filled={trailAfterFilled && !afterFlying}
                standingBlank={beforeBlown}
                side="after"
                highlight={trailAfterFilled}
                scale={placed.afterPlaced ? 1 : past("trailFixed") ? pop(since("trailFixed", 0, 0.35)) : 1}
                testId="marker-after"
              />
            )}
          </g>

          {/* Outer right marker (anchor + 2) */}
          <g transform={`translate(${trailX(2)} ${TRAIL_Y})`}>
            <MarkerPost value={anchor + 2} filled={true} outer={true} testId="marker-outer-right" />
          </g>

          {/* Hop arcs once placed / fixed */}
          {showTrailArcs && trailBeforeFilled && !beforeFlying ? (
            <TrailHopArc fromX={trailX(0)} toX={trailX(-1)} direction="before" scale={pop(since(past("trailFixed") ? "trailFixed" : "placeMarkers", 0, 0.35))} />
          ) : null}
          {showTrailArcs && trailAfterFilled && !afterFlying ? (
            <TrailHopArc fromX={trailX(0)} toX={trailX(1)} direction="after" scale={pop(since(past("trailFixed") ? "trailFixed" : "placeMarkers", 0, 0.35))} />
          ) : null}

          {/* Two blank markers tumbling away in the wind (no numbers shown during gust!) */}
          {!calm && now === "gust" && blowProgress > 0 && blowProgress < 1 ? (
            <g opacity={1 - blowProgress}>
              <g transform={`translate(${trailX(-1) + blowProgress * 180} ${TRAIL_Y - 28 - Math.sin(blowProgress * Math.PI) * 70}) rotate(${blowProgress * 65})`}>
                <rect x="-26" y="-22" width="52" height="44" rx="12" fill="#312E81" stroke="#A5B4FC" strokeWidth="2.5" />
                <text y="9" textAnchor="middle" fontSize="24" fontWeight="800" fill="#CBD5E1">
                  ?
                </text>
              </g>
              <g transform={`translate(${trailX(1) + blowProgress * 170} ${TRAIL_Y - 28 - Math.sin(blowProgress * Math.PI) * 85}) rotate(${blowProgress * 80})`}>
                <rect x="-26" y="-22" width="52" height="44" rx="12" fill="#312E81" stroke="#A5B4FC" strokeWidth="2.5" />
                <text y="9" textAnchor="middle" fontSize="24" fontWeight="800" fill="#CBD5E1">
                  ?
                </text>
              </g>
            </g>
          ) : null}

          {/* Fallen markers shown on predicted and placeMarkers */}
          {now === "predicted" ? (
            <g>
              <LooseMarker value={before} x={162} y={178 + heldBob} rotate={-8} scale={pop(since("predicted", 0.15, 0.4))} />
              <LooseMarker value={afterVal} x={238} y={178 - heldBob} rotate={8} scale={pop(since("predicted", 0.3, 0.4))} />
            </g>
          ) : null}

          {turn === "placeMarkers" ? (
            <g>
              {/* Currently held marker waiting to be placed (waits until any in-flight marker lands so numerals never overlap) */}
              {!anyFlying ? (
                <LooseMarker
                  value={currentMarker}
                  x={heldOrigin.x + wrongShake}
                  y={heldOrigin.y + heldBob}
                  active={true}
                  badge={t("movie.trailMarkers.holding", { value: currentMarker })}
                  testId="held-marker"
                />
              ) : null}
              {/* Second fallen marker waiting its turn on the right */}
              {bothWaiting ? (
                <LooseMarker value={waitingMarker} x={286} y={176} rotate={7} scale={0.78} testId="waiting-marker" />
              ) : anyFlying ? (
                <LooseMarker value={currentMarker} x={286} y={176} rotate={7} scale={0.78} testId="waiting-marker" />
              ) : null}
            </g>
          ) : null}

          {/* In-flight marker snapping into its socket */}
          {beforeFlying ? (
            <LooseMarker value={before} {...flight(beforeFlight, heldOrigin, beforeHoleTarget, 48)} active={true} />
          ) : null}
          {afterFlying ? (
            <LooseMarker value={afterVal} {...flight(afterFlight, heldOrigin, afterHoleTarget, 48)} active={true} />
          ) : null}

          {/* Gentle hint hand if the learner pauses during hands-on placement */}
          {turn === "placeMarkers" && at("placeMarkers") > 2.5 ? (
            <HintHand
              x={currentSide === "before" ? trailX(-1) : trailX(1)}
              y={TRAIL_Y - 12}
              press={calm ? 0 : Math.abs(Math.sin(wall * 3))}
            />
          ) : null}
        </g>
      ) : (
        /* Second trail section near the rocket (Challenge 3 — alone, no outer markers) */
        <g data-testid="gate-trail">
          <g transform={`translate(${gateX(-1)} ${TRAIL_Y})`}>
            <MarkerPost
              value={alone - 1}
              filled={gateBeforeFilled}
              side="before"
              highlight={gateBeforeFilled || turn === "aloneBefore"}
              scale={gateBeforeFilled ? pop(since("gotAloneBefore", 0, 0.35)) : 1}
              testId="gate-before"
            />
          </g>
          <g transform={`translate(${gateX(0)} ${TRAIL_Y})`}>
            <MarkerPost value={alone} filled={true} anchor={true} testId="gate-anchor" />
          </g>
          <g transform={`translate(${gateX(1)} ${TRAIL_Y})`}>
            <MarkerPost
              value={alone + 1}
              filled={gateAfterFilled}
              side="after"
              highlight={gateAfterFilled || turn === "aloneAfter"}
              scale={gateAfterFilled ? pop(since("gotAloneAfter", 0, 0.35)) : 1}
              testId="gate-after"
            />
          </g>

          {showGateArcs && gateBeforeFilled ? (
            <TrailHopArc fromX={gateX(0)} toX={gateX(-1)} direction="before" scale={pop(since("gotAloneBefore", 0.15, 0.35))} />
          ) : null}
          {showGateArcs && gateAfterFilled ? (
            <TrailHopArc fromX={gateX(0)} toX={gateX(1)} direction="after" scale={pop(since("gotAloneAfter", 0.15, 0.35))} />
          ) : null}
        </g>
      )}

      {/* Wind gust ribbons */}
      {now === "gust" ? <WindGust progress={gustProgress} calm={calm} /> : null}

      {/* Ali standing beside the Star Trail */}
      <g data-testid="ali-actor" transform={`translate(${aliX} ${aliY}) scale(0.74)`}>
        <Ali pose={aliPose} wall={calm ? 0 : wall} talking={talking} calm={calm} />
        {!calm && (now === "stuck" || now === "predictBefore" || now === "aloneAfter" || now === "aloneBefore") ? (
          <PuzzledMarks e={at(now)} wall={wall} />
        ) : null}
      </g>

      {/* Teaching SkyBoards */}
      {showWarmup ? (
        <SkyBoard opacity={show(since(now === "recap" ? "recap" : "modelIntro", 0, 0.35))}>
          <WarmupNumberLine
            phase={now === "recap" ? "both" : warmupPhase}
            beforeLabel={t("movie.trailMarkers.beforeTag")}
            afterLabel={t("movie.trailMarkers.afterTag")}
          />
        </SkyBoard>
      ) : null}

      {now === "real" ? (
        <SkyBoard opacity={show(since("real", 0, 0.35))}>
          <RealLifeBoard bookLabel={t("movie.trailMarkers.bookLabel")} rulerLabel={t("movie.trailMarkers.rulerLabel")} />
        </SkyBoard>
      ) : null}

      {/* Celebratory sequence callout */}
      {now === "trailFixed" ? (
        <BigText x={200} y={84} size={40 * pop(since("trailFixed", 0.25, 0.4))} color="#FBBF24">
          {before} · {anchor} · {afterVal}
        </BigText>
      ) : null}

      {now === "gotAloneBefore" ? (
        <BigText x={200} y={84} size={40 * pop(since("gotAloneBefore", 0.25, 0.4))} color="#FBBF24">
          {alone - 1} · {alone} · {alone + 1}
        </BigText>
      ) : null}

      <LiftoffSmoke e={calm ? 0 : now === "bye" ? at("bye") : 0} x={rocketX} y={278} size={0.5} />
      <Confetti e={calm ? 0 : at("trailFixed")} x={200} y={260} />
      <Confetti e={calm ? 0 : at("gotAloneAfter")} x={gateX(1)} y={TRAIL_Y - 60} />
      <Confetti e={calm ? 0 : at("gotAloneBefore")} x={200} y={250} />

      {/* Accessible HTML controls portalled below subtitles */}
      {turn && controls
        ? createPortal(
            turn === "predictBefore" ? (
              <ChoiceButtons options={predictOptions} wrong={predict.wrong} onPick={handlePredict} />
            ) : turn === "placeMarkers" ? (
              <HoleControls anchor={anchor} onChoose={handlePlace} />
            ) : turn === "aloneAfter" ? (
              <ChoiceButtons options={aloneAfterOptions} wrong={ownAfter.wrong} onPick={handleAloneAfter} />
            ) : (
              <ChoiceButtons options={aloneBeforeOptions} wrong={ownBefore.wrong} onPick={handleAloneBefore} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = TRAIL_NUMBERS.map((numbers, i): LessonMovie => {
  const version: Version = { numbers, cues: buildCues(numbers, i > 0) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "backToTrail", at: 1.5 },
  };
});

export const TRAIL_MARKERS_MOVIE: LessonMovie = { ...firstPlay!, replays };
