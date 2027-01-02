import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons, TapHere } from "./answerButtons";
import { CampBench, StickerCampTray, StickerSentenceCard, StickerSummaryCard, TRAY_Y } from "./campStickersArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti } from "./props";
import { AliActor, cameraAt, IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import type { MovieCue } from "./timeline";

type Numbers = {
  /** First sheet: start - give = left (within 10, give !== left). */
  start: number;
  give: number;
  left: number;
  predictOptions: readonly [number, number, number];
  /** Second sheet (independent challenge, within 10). */
  soloStart: number;
  soloGive: number;
  soloLeft: number;
  soloOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right answer position varies across replays. */
export const CAMP_NUMBERS: readonly Numbers[] = [
  {
    start: 9,
    give: 4,
    left: 5,
    predictOptions: [4, 5, 9],
    soloStart: 10,
    soloGive: 3,
    soloLeft: 7,
    soloOptions: [10, 3, 7],
  },
  {
    start: 8,
    give: 3,
    left: 5,
    predictOptions: [5, 3, 8],
    soloStart: 10,
    soloGive: 4,
    soloLeft: 6,
    soloOptions: [6, 4, 10],
  },
  {
    start: 10,
    give: 3,
    left: 7,
    predictOptions: [3, 10, 7],
    soloStart: 7,
    soloGive: 2,
    soloLeft: 5,
    soloOptions: [2, 5, 7],
  },
];

const countBackList = (from: number, steps: number) =>
  Array.from({ length: steps }, (_, i) => from - i - 1).join(", ");

const buildCues = (n: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Another group of cadets just arrived at Terra Pebble base camp!",
          id: "Assalamualaikum, ini Ali lagi! Rombongan kadet baru baru saja tiba di kamp dasar Planet Kerikil!",
        }
      : {
          en: "Hi, it's Ali! Welcome to base camp on Terra Pebble, where our first rocket is getting ready.",
          id: "Assalamualaikum, ini Ali! Selamat datang di kamp dasar Planet Kerikil, tempat roket pertama kita bersiap.",
        },
    min: 5.8,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "sheet",
    say: {
      en: `I have ${n.start} golden star stickers on my sheet, and I want to give ${n.give} stickers to new cadets!`,
      id: `Aku punya ${n.start} stiker bintang emas di lembaranku, dan aku mau memberi ${n.give} stiker untuk kadet baru!`,
    },
    min: 6.6,
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "plan",
    say: {
      en: `When we give stickers away, we take them off the sheet and count back from ${n.start}: ${n.start} minus ${n.give}!`,
      id: `Saat memberi stiker, kita melepaskannya dari lembaran lalu hitung mundur dari ${n.start}: ${n.start} kurang ${n.give}!`,
    },
    min: 6.8,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "warning",
    say: {
      en: `Careful — ${n.give} is the number we give away! To find how many are left, count the stickers that STAY on my sheet.`,
      id: `Hati-hati — ${n.give} itu jumlah yang diberikan! Untuk mencari sisanya, hitung stiker yang TERSISA di lembaranku.`,
    },
    min: 7.0,
    sfx: [{ at: 0.25, kind: "pop", step: 2 }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: `Before we peel any stickers, make your best guess! If I start with ${n.start} and give away ${n.give}, how many stay?`,
      id: `Sebelum kita kupas stikernya, coba tebak dulu! Jika aku punya ${n.start} stiker lalu memberikan ${n.give}, berapa yang tersisa?`,
    },
    min: 6.0,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "predicted",
    say: {
      en: `${n.left}! Nice guess! Let's peel ${n.give} stickers into the cadets' box and count back to check.`,
      id: `${n.left}! Tebakan bagus! Ayo kupas ${n.give} stiker ke kotak kadet lalu hitung mundur untuk membuktikan.`,
    },
    min: 6.2,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "peelStickers",
    turn: true,
    say: {
      en: `Your turn! Peel off ${n.give} stickers for the cadets, watch the count go back from ${n.start}, then press Check!`,
      id: `Giliranmu! Kupas ${n.give} stiker untuk kadet, perhatikan hitungan mundur dari ${n.start}, lalu tekan Periksa!`,
    },
    min: 6.2,
  },
  {
    id: "peeled",
    say: {
      en: `Awesome! Start at ${n.start} and count back ${n.give}: ${countBackList(n.start, n.give)}. ${n.left} star stickers stay on my sheet!`,
      id: `Hebat! Mulai dari ${n.start} lalu hitung mundur ${n.give}: ${countBackList(n.start, n.give)}. Tersisa ${n.left} stiker bintang di lembaranku!`,
    },
    min: 8.2,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 3.0, kind: "pop", step: 4 }],
  },
  {
    id: "secondSheet",
    say: {
      en: `One more cadet squad! This sheet has ${n.soloStart} star stickers, and we give away ${n.soloGive}.`,
      id: `Satu regu kadet lagi! Lembaran ini berisi ${n.soloStart} stiker bintang, dan kita berikan ${n.soloGive}.`,
    },
    min: 6.2,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "solo",
    turn: true,
    say: {
      en: `This one is all yours! Start with ${n.soloStart} and take away ${n.soloGive}. How many stickers stay?`,
      id: `Yang ini tugasmu sendiri! Mulai dari ${n.soloStart} dan ambil ${n.soloGive}. Berapa stiker yang tersisa?`,
    },
    min: 5.8,
  },
  {
    id: "soloSolved",
    say: {
      en: `Spot on! Count back ${n.soloGive} from ${n.soloStart}: ${countBackList(n.soloStart, n.soloGive)} — ${n.soloLeft} stickers stay!`,
      id: `Tepat sekali! Hitung mundur ${n.soloGive} dari ${n.soloStart}: ${countBackList(n.soloStart, n.soloGive)} — tersisa ${n.soloLeft} stiker!`,
    },
    min: 7.4,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "rule",
    say: {
      en: "Remember: taking away means counting back to see what stays! Take away 0 and all 10 stay; take away all 10 and 0 stay.",
      id: "Ingat ya: mengurangi artinya hitung mundur untuk melihat sisanya! Ambil 0, semua 10 tetap ada; ambil semua 10, sisanya 0.",
    },
    min: 7.6,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "Taking away helps every day — when you share blocks, eat grapes from a bowl, or hand out stickers, count what stays, not what went away!",
      id: "Pengurangan berguna setiap hari — saat berbagi balok, makan buah dari mangkuk, atau membagi stiker, hitung yang tersisa, bukan yang diberikan!",
    },
    min: 8.6,
  },
  {
    id: "bye",
    say: {
      en: "The new cadets love their stickers! See you on the next mission!",
      id: "Para kadet baru suka sekali dengan stikernya! Sampai jumpa di misi berikutnya!",
    },
    min: 5.2,
    sfx: [{ at: 0.2, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.15, 165, 230],
  sheet: [1, 200, 220],
  plan: [1, 200, 220],
  predict: [1, 200, 220],
  peelStickers: [1, 200, 220],
  secondSheet: [1, 200, 220],
  rule: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  hello: { left: 25, right: 145 },
  sheet: { right: 90, look: { x: 0.9, y: 0.2 } },
  plan: { right: 145, mood: "wow", look: { x: 0.8, y: -0.1 } },
  warning: { left: 110, right: 110, look: { x: 0.8, y: 0.1 } },
  predict: { left: 130, look: { x: 0.8, y: 0.2 } },
  predicted: { left: 150, right: 150, mood: "wow" },
  peelStickers: { right: 85, look: { x: 0.9, y: 0.2 } },
  peeled: { left: 150, right: 150, mood: "wow" },
  secondSheet: { right: 90, look: { x: 0.9, y: 0.1 } },
  solo: { left: 130, look: { x: 0.8, y: 0.2 } },
  soloSolved: { left: 150, right: 150, mood: "wow" },
  rule: { left: 140, right: 140, mood: "wow" },
  real: { right: 95, look: { x: 0.7, y: -0.1 } },
  bye: { left: 30, right: 145 },
};

type Version = { numbers: Numbers; cues: MovieCue[] };
type PeelState = { run?: number; peeled: number };

function Scene({ at, wall, view, calm, talking, turn, runs, controls, solve, sfx, react, version }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { numbers, cues } = version;

  const [predictState, setPredictState] = useState<QuizState>({ wrong: [], at: -9 });
  const [peelState, setPeelState] = useState<PeelState>({ peeled: 0 });
  const [soloState, setSoloState] = useState<QuizState>({ wrong: [], at: -9 });

  const { X, now, hop } = sceneClock({ at, calm }, cues, view);
  const camera = cameraAt({ at, calm }, cues, CAMERA);

  const stickersUnit = (count: number) => t("movie.campStickers.stickersUnit", { count });
  const moreStickers = (count: number) => t("movie.campStickers.moreStickers", { count });

  const predictWrong = predictState.run === runs.predict ? predictState.wrong : [];
  const soloWrong = soloState.run === runs.solo ? soloState.wrong : [];

  const activePeeled = at("peelStickers") >= 0 && at("peeled") < 0 && peelState.run === runs.peelStickers ? peelState.peeled : 0;
  const isSecondSheet = at("secondSheet") >= 0;
  const isSummary = at("rule") >= 0;

  const handlePredict = (value: number) => {
    if (turn !== "predict" || predictWrong.includes(value)) return;
    if (value === numbers.left) {
      solve();
      return;
    }
    setPredictState({ run: runs.predict, wrong: [...predictWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.give) {
      react(t("movie.campStickers.givenMistake", { give: numbers.give, start: numbers.start }));
    } else if (value === numbers.start) {
      react(t("movie.campStickers.startMistake", { start: numbers.start, give: numbers.give }));
    } else {
      react(t("movie.campStickers.countBackHint", { start: numbers.start, give: numbers.give }));
    }
  };

  const handlePeelOne = () => {
    if (turn !== "peelStickers") return;
    if (activePeeled >= numbers.start) {
      sfx("oops");
      react(t("movie.campStickers.noneLeft", { give: numbers.give }));
      return;
    }
    const next = activePeeled + 1;
    setPeelState({ run: runs.peelStickers, peeled: next });
    sfx("pop", next);
  };

  const handlePutBackOne = () => {
    if (turn !== "peelStickers") return;
    if (activePeeled <= 0) {
      sfx("oops");
      react(t("movie.campStickers.nonePeeled", { give: numbers.give }));
      return;
    }
    const next = activePeeled - 1;
    setPeelState({ run: runs.peelStickers, peeled: next });
    sfx("pop", 0);
  };

  const handleReset = () => {
    if (turn !== "peelStickers") return;
    setPeelState({ run: runs.peelStickers, peeled: 0 });
    sfx("whoosh");
  };

  const handleCheck = () => {
    if (turn !== "peelStickers") return;
    if (activePeeled === numbers.give) {
      solve();
      return;
    }
    sfx("oops");
    if (activePeeled === 0) {
      react(t("movie.campStickers.nonePeeled", { give: numbers.give }));
    } else if (activePeeled < numbers.give) {
      const more = numbers.give - activePeeled;
      react(t("movie.campStickers.peelMore", { have: stickersUnit(activePeeled), more: moreStickers(more), need: numbers.give }));
    } else {
      const extra = activePeeled - numbers.give;
      react(t("movie.campStickers.peelTooMany", { have: stickersUnit(activePeeled), extra: stickersUnit(extra), need: numbers.give }));
    }
  };

  const handleSolo = (value: number) => {
    if (turn !== "solo" || soloWrong.includes(value)) return;
    if (value === numbers.soloLeft) {
      solve();
      return;
    }
    setSoloState({ run: runs.solo, wrong: [...soloWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.soloGive) {
      react(t("movie.campStickers.givenMistake", { give: numbers.soloGive, start: numbers.soloStart }));
    } else if (value === numbers.soloStart) {
      react(t("movie.campStickers.startMistake", { start: numbers.soloStart, give: numbers.soloGive }));
    } else {
      react(t("movie.campStickers.countBackHint", { start: numbers.soloStart, give: numbers.soloGive }));
    }
  };

  const trayStart = isSecondSheet ? numbers.soloStart : numbers.start;
  const trayGive = isSecondSheet ? numbers.soloGive : numbers.give;
  const trayLeft = isSecondSheet ? numbers.soloLeft : numbers.left;
  const isRevealed = isSecondSheet ? at("soloSolved") >= 0 : at("peeled") >= 0;
  const trayPeeled = isSecondSheet ? (at("soloSolved") >= 0 ? numbers.soloGive : 0) : at("peeled") >= 0 ? numbers.give : activePeeled;
  const trayClosed = (isSecondSheet && at("soloSolved") < 0) || (turn === "predict" && at("predicted") < 0);
  const showTrail = (!isSecondSheet && at("peelStickers") >= 0) || (isSecondSheet && at("soloSolved") >= 0);

  const jump = hop("predicted", 3) + hop("peeled", 5) + hop("soloSolved", 5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X}>
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {!calm && now === "warning" && <PuzzledMarks e={at("warning")} wall={wall} />}
        {!calm && (now === "plan" || now === "rule") && <IdeaBulb e={at(now)} wall={wall} />}
      </AliActor>

      {at("sheet") >= 0 && !isSummary && (
        <StickerSentenceCard
          x={X(258)}
          y={114}
          start={trayStart}
          give={trayGive}
          left={trayLeft}
          showAnswer={isRevealed}
          subtitle={t(isRevealed ? "movie.campStickers.sentenceSolved" : "movie.campStickers.sentencePrompt", {
            start: trayStart,
            give: trayGive,
            left: trayLeft,
          })}
        />
      )}

      {isSummary && (
        <StickerSummaryCard
          x={X(258)}
          y={124}
          title={t(at("real") >= 0 ? "movie.campStickers.realTitle" : "movie.campStickers.ruleTitle")}
          line1={t(at("real") >= 0 ? "movie.campStickers.realLine1" : "movie.campStickers.ruleLine1")}
          line2={t(at("real") >= 0 ? "movie.campStickers.realLine2" : "movie.campStickers.ruleLine2")}
        />
      )}

      {at("sheet") >= 0 && (
        <g>
          <CampBench x={X(258)} y={TRAY_Y} />
          <StickerCampTray
            x={X(258)}
            y={TRAY_Y}
            start={trayStart}
            peeled={trayPeeled}
            closed={trayClosed}
            showTrail={showTrail}
            trayTitle={t(isSecondSheet ? "movie.campStickers.squadTray" : "movie.campStickers.campTray")}
            aliSheetLabel={t("movie.campStickers.aliSheet")}
            cadetsBoxLabel={t("movie.campStickers.cadetsBox")}
          />
        </g>
      )}

      {!calm && <Confetti e={at("peeled")} x={X(258)} y={TRAY_Y - 120} />}
      {!calm && <Confetti e={at("soloSolved")} x={X(258)} y={TRAY_Y - 120} />}

      {turn === "predict" &&
        controls &&
        createPortal(<NumberButtons options={numbers.predictOptions} wrong={predictWrong} onAnswer={handlePredict} />, controls)}

      {turn === "peelStickers" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-xl flex-col items-center gap-1.5 px-3 pb-3 short:pb-2">
            <TapHere buttons />
            <div role="status" className="text-sm font-bold text-amber-200">
              {t("movie.campStickers.peelStatus", {
                given: activePeeled,
                left: numbers.start - activePeeled,
              })}
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5 short-wide:grid-cols-[3rem_3rem_1fr_1fr]">
              <button
                type="button"
                onClick={handlePeelOne}
                aria-label={t("movie.campStickers.peelOne")}
                className={`min-h-12 min-w-12 rounded-2xl bg-sky-300 px-2 text-base font-extrabold text-slate-950 hover:bg-sky-200 ${FOCUS}`}
              >
                {t("movie.campStickers.peelOneShort")}
              </button>
              <button
                type="button"
                onClick={handlePutBackOne}
                aria-label={t("movie.campStickers.putBackOne")}
                className={`min-h-12 min-w-12 rounded-2xl bg-amber-300 px-2 text-base font-extrabold text-slate-950 hover:bg-amber-200 ${FOCUS}`}
              >
                {t("movie.campStickers.putBackOneShort")}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={t("movie.campStickers.reset")}
                className={`min-h-12 min-w-12 rounded-2xl border-2 border-slate-500 bg-slate-800 px-1 text-xs font-extrabold leading-tight text-white hover:bg-slate-700 sm:text-sm ${FOCUS}`}
              >
                {t("movie.campStickers.reset")}
              </button>
              <button
                type="button"
                onClick={handleCheck}
                className={`min-h-12 min-w-12 rounded-2xl bg-emerald-400 px-1 text-base short-wide:text-sm font-extrabold text-slate-950 hover:bg-emerald-300 ${FOCUS}`}
              >
                {t("movie.campStickers.check")}
              </button>
            </div>
          </div>,
          controls
        )}

      {turn === "solo" &&
        controls &&
        createPortal(<NumberButtons options={numbers.soloOptions} wrong={soloWrong} onAnswer={handleSolo} />, controls)}
    </SpaceStage>
  );
}

const makeMovie = (numbers: Numbers, again: boolean): LessonMovie => {
  const version: Version = { numbers, cues: buildCues(numbers, again) };
  return {
    cues: version.cues,
    Scene: (props) => <Scene {...props} version={version} />,
    poster: { cue: "plan", at: 2.0 },
  };
};

export const CAMP_STICKERS_MOVIE: LessonMovie = {
  ...makeMovie(CAMP_NUMBERS[0]!, false),
  replays: CAMP_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
