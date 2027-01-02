import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons, TapHere } from "./answerButtons";
import { FogSummaryCard, MAP_Y, MapStand, SkySentenceCard, StarSkyBar } from "./foggyStarsArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti } from "./props";
import { AliActor, cameraAt, IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import type { MovieCue } from "./timeline";

type Numbers = {
  /** First foggy sky: seen + hidden = total (within 20). */
  total: number;
  seen: number;
  hidden: number;
  /** Target misconception: adding total + seen. */
  addedTrap: number;
  predictOptions: readonly [number, number, number];
  /** Second foggy sky (independent challenge). */
  soloTotal: number;
  soloSeen: number;
  soloHidden: number;
  soloAddedTrap: number;
  soloOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right answer position varies across replays. */
export const FOG_NUMBERS: readonly Numbers[] = [
  {
    total: 15,
    seen: 9,
    hidden: 6,
    addedTrap: 24,
    predictOptions: [24, 6, 9],
    soloTotal: 13,
    soloSeen: 8,
    soloHidden: 5,
    soloAddedTrap: 21,
    soloOptions: [8, 21, 5],
  },
  {
    total: 16,
    seen: 9,
    hidden: 7,
    addedTrap: 25,
    predictOptions: [7, 25, 9],
    soloTotal: 15,
    soloSeen: 11,
    soloHidden: 4,
    soloAddedTrap: 26,
    soloOptions: [4, 26, 11],
  },
  {
    total: 17,
    seen: 12,
    hidden: 5,
    addedTrap: 29,
    predictOptions: [12, 29, 5],
    soloTotal: 18,
    soloSeen: 11,
    soloHidden: 7,
    soloAddedTrap: 29,
    soloOptions: [29, 7, 11],
  },
];

const countUpList = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => from + i + 1).join(", ");

const buildCues = (n: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Fog rolled over another star chart on Terra Pebble!",
          id: "Assalamualaikum, ini Ali lagi! Kabut menutupi peta bintang lain di Planet Kerikil!",
        }
      : {
          en: "Hi, it's Ali! I'm checking our star map before our first rocket leaves Terra Pebble.",
          id: "Assalamualaikum, ini Ali! Aku sedang mengecek peta bintang sebelum roket pertama kita berangkat dari Planet Kerikil.",
        },
    min: 5.8,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "fog",
    say: {
      en: `Oh no, fog covers part of the sky! The map says ${n.total} stars in all, but we can only see ${n.seen}.`,
      id: `Wah, kabut menutupi sebagian langit! Peta menunjukkan ${n.total} bintang semuanya, tapi yang terlihat hanya ${n.seen}.`,
    },
    min: 6.8,
    sfx: [{ at: 0.3, kind: "oops" }],
  },
  {
    id: "barModel",
    say: {
      en: `Let's put this on a bar model! The whole bar is ${n.total} stars. One part is ${n.seen}, and the foggy part is missing: ${n.seen} plus what makes ${n.total}?`,
      id: `Ayo pakai model batang! Seluruh batang berisi ${n.total} bintang. Satu bagian ${n.seen}, dan bagian berkabut masih hilang: ${n.seen} tambah berapa jadi ${n.total}?`,
    },
    min: 8.0,
    sfx: [{ at: 0.3, kind: "idea" }, { at: 3.6, kind: "pop", step: 2 }],
  },
  {
    id: "warning",
    say: {
      en: `Careful — don't add ${n.total} and ${n.seen}! ${n.total} is already ALL the stars, so the hidden part must be smaller than ${n.total}.`,
      id: `Hati-hati — jangan menjumlahkan ${n.total} dan ${n.seen}! ${n.total} itu sudah SEMUA bintangnya, jadi bagian yang hilang pasti lebih kecil dari ${n.total}.`,
    },
    min: 7.4,
    sfx: [{ at: 0.25, kind: "pop", step: 3 }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: `Before we clear the fog, make your best guess! ${n.seen} plus how many hidden stars equals ${n.total}?`,
      id: `Sebelum kabutnya dibuka, coba tebak dulu! ${n.seen} tambah berapa bintang tersembunyi supaya jadi ${n.total}?`,
    },
    min: 5.8,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "predicted",
    say: {
      en: `${n.hidden}! Great guess! Now let's count on from ${n.seen} up to ${n.total} to clear the fog and check.`,
      id: `${n.hidden}! Tebakan bagus! Sekarang ayo hitung maju dari ${n.seen} sampai ${n.total} untuk membuka kabut dan memeriksa.`,
    },
    min: 6.4,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "clearFog",
    turn: true,
    say: {
      en: `Your turn! Tap Count on (+1) from ${n.seen} until you reach ${n.total}, then press Check!`,
      id: `Giliranmu! Tekan Hitung maju (+1) dari ${n.seen} sampai mencapai ${n.total}, lalu tekan Periksa!`,
    },
    min: 5.8,
  },
  {
    id: "cleared",
    say: {
      en: `Awesome! Starting at ${n.seen}, we counted ${countUpList(n.seen, n.total)} — that is ${n.hidden} hidden stars! ${n.seen} plus ${n.hidden} equals ${n.total}!`,
      id: `Hebat! Dari ${n.seen}, kita menghitung ${countUpList(n.seen, n.total)} — ada ${n.hidden} bintang tersembunyi! ${n.seen} tambah ${n.hidden} sama dengan ${n.total}!`,
    },
    min: 8.4,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 3.2, kind: "pop", step: 4 }],
  },
  {
    id: "secondSky",
    say: {
      en: `One more foggy patch on our flight path! The map says ${n.soloTotal} stars, and ${n.soloSeen} are shining clearly.`,
      id: `Satu bagian berkabut lagi di jalur roket kita! Peta menunjukkan ${n.soloTotal} bintang, dan ${n.soloSeen} bersinar jelas.`,
    },
    min: 6.6,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "solo",
    turn: true,
    say: {
      en: `This one is all yours! ${n.soloSeen} plus what makes ${n.soloTotal}? Count on from ${n.soloSeen}!`,
      id: `Yang ini tugasmu sendiri! ${n.soloSeen} tambah berapa jadi ${n.soloTotal}? Hitung maju dari ${n.soloSeen}!`,
    },
    min: 5.6,
  },
  {
    id: "soloSolved",
    say: {
      en: `Spot on! Count on from ${n.soloSeen}: ${countUpList(n.soloSeen, n.soloTotal)} — ${n.soloHidden} hidden stars! ${n.soloSeen} plus ${n.soloHidden} equals ${n.soloTotal}!`,
      id: `Tepat sekali! Hitung maju dari ${n.soloSeen}: ${countUpList(n.soloSeen, n.soloTotal)} — ${n.soloHidden} bintang tersembunyi! ${n.soloSeen} tambah ${n.soloHidden} sama dengan ${n.soloTotal}!`,
    },
    min: 8.0,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "rule",
    say: {
      en: "Remember our method: to find a missing part, start at the part you see and count on to the whole!",
      id: "Ingat caranya: untuk mencari bagian yang hilang, mulai dari bagian yang terlihat lalu hitung maju sampai keseluruhan!",
    },
    min: 6.8,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "Real fog hides real stars at night, and counting on helps in daily life too — if a 10-sticker page has 7 stickers, count 8, 9, 10 to see you need 3 more!",
      id: "Kabut sungguhan memang menutup bintang di malam hari, dan hitung maju juga berguna sehari-hari — kalau halaman stiker punya 10 tempat dan baru terisi 7, hitung 8, 9, 10: butuh 3 lagi!",
    },
    min: 9.2,
  },
  {
    id: "bye",
    say: {
      en: "Our star map is clear and ready for launch! See you next time!",
      id: "Peta bintang kita sudah bersih dan siap meluncur! Sampai jumpa lagi!",
    },
    min: 5.2,
    sfx: [{ at: 0.2, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.15, 165, 230],
  fog: [1, 200, 220],
  barModel: [1, 200, 220],
  predict: [1, 200, 220],
  clearFog: [1, 200, 220],
  secondSky: [1, 200, 220],
  rule: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  hello: { left: 25, right: 145 },
  fog: { left: 120, right: 35, mood: "puzzled", look: { x: 0.8, y: -0.2 } },
  barModel: { right: 145, mood: "wow", look: { x: 0.8, y: -0.1 } },
  warning: { left: 110, right: 110, look: { x: 0.8, y: 0.1 } },
  predict: { left: 130, look: { x: 0.8, y: 0.2 } },
  predicted: { left: 150, right: 150, mood: "wow" },
  clearFog: { right: 85, look: { x: 0.9, y: 0.2 } },
  cleared: { left: 150, right: 150, mood: "wow" },
  secondSky: { right: 90, look: { x: 0.9, y: 0.1 } },
  solo: { left: 130, look: { x: 0.8, y: 0.2 } },
  soloSolved: { left: 150, right: 150, mood: "wow" },
  rule: { left: 140, right: 140, mood: "wow" },
  real: { right: 95, look: { x: 0.7, y: -0.1 } },
  bye: { left: 30, right: 145 },
};

type Version = { numbers: Numbers; cues: MovieCue[] };
type ClearState = { run?: number; added: number };

function Scene({ at, wall, view, calm, talking, turn, runs, controls, solve, sfx, react, version }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { numbers, cues } = version;

  const [predictState, setPredictState] = useState<QuizState>({ wrong: [], at: -9 });
  const [clearState, setClearState] = useState<ClearState>({ added: 0 });
  const [soloState, setSoloState] = useState<QuizState>({ wrong: [], at: -9 });

  const { X, now, hop } = sceneClock({ at, calm }, cues, view);
  const camera = cameraAt({ at, calm }, cues, CAMERA);

  const starsUnit = (count: number) => t("movie.foggyStars.starsUnit", { count });

  const predictWrong = predictState.run === runs.predict ? predictState.wrong : [];
  const soloWrong = soloState.run === runs.solo ? soloState.wrong : [];

  const activeAdded = at("clearFog") >= 0 && at("cleared") < 0 && clearState.run === runs.clearFog ? clearState.added : 0;
  const maxAdded = numbers.hidden + 1;
  const currentTotal = numbers.seen + activeAdded;

  const isSecondSky = at("secondSky") >= 0;
  const isSummary = at("rule") >= 0;

  const handlePredict = (value: number) => {
    if (turn !== "predict" || predictWrong.includes(value)) return;
    if (value === numbers.hidden) {
      solve();
      return;
    }
    setPredictState({ run: runs.predict, wrong: [...predictWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.addedTrap) {
      react(t("movie.foggyStars.addedMistake", { total: numbers.total, seen: numbers.seen, sum: numbers.addedTrap }));
    } else {
      react(t("movie.foggyStars.seenMistake", { seen: numbers.seen, total: numbers.total }));
    }
  };

  const handleCountUp = () => {
    if (turn !== "clearFog") return;
    if (activeAdded >= maxAdded) {
      sfx("oops");
      react(t("movie.foggyStars.tooFar", { current: currentTotal, total: numbers.total }));
      return;
    }
    const next = activeAdded + 1;
    setClearState({ run: runs.clearFog, added: next });
    sfx("pop", next);
  };

  const handleStepBack = () => {
    if (turn !== "clearFog") return;
    if (activeAdded <= 0) {
      sfx("oops");
      react(t("movie.foggyStars.atStart", { seen: numbers.seen, total: numbers.total }));
      return;
    }
    const next = activeAdded - 1;
    setClearState({ run: runs.clearFog, added: next });
    sfx("pop", 0);
  };

  const handleReset = () => {
    if (turn !== "clearFog") return;
    setClearState({ run: runs.clearFog, added: 0 });
    sfx("whoosh");
  };

  const handleCheck = () => {
    if (turn !== "clearFog") return;
    if (currentTotal === numbers.total) {
      solve();
      return;
    }
    sfx("oops");
    if (activeAdded === 0) {
      react(t("movie.foggyStars.atStart", { seen: numbers.seen, total: numbers.total }));
    } else if (currentTotal < numbers.total) {
      react(t("movie.foggyStars.keepCounting", { current: currentTotal, added: starsUnit(activeAdded), total: numbers.total }));
    } else {
      react(t("movie.foggyStars.tooFar", { current: currentTotal, total: numbers.total }));
    }
  };

  const handleSolo = (value: number) => {
    if (turn !== "solo" || soloWrong.includes(value)) return;
    if (value === numbers.soloHidden) {
      solve();
      return;
    }
    setSoloState({ run: runs.solo, wrong: [...soloWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.soloAddedTrap) {
      react(t("movie.foggyStars.addedMistake", { total: numbers.soloTotal, seen: numbers.soloSeen, sum: numbers.soloAddedTrap }));
    } else {
      react(t("movie.foggyStars.seenMistake", { seen: numbers.soloSeen, total: numbers.soloTotal }));
    }
  };

  const activeTotal = isSecondSky ? numbers.soloTotal : numbers.total;
  const activeSeen = isSecondSky ? numbers.soloSeen : numbers.seen;
  const activeHidden = isSecondSky ? numbers.soloHidden : numbers.hidden;
  const isRevealed = isSecondSky ? at("soloSolved") >= 0 : at("cleared") >= 0;
  const barCleared = isSecondSky
    ? at("soloSolved") >= 0
      ? numbers.soloHidden
      : 0
    : at("cleared") >= 0
      ? numbers.hidden
      : activeAdded;
  const showCountStrip = (!isSecondSky && at("clearFog") >= 0) || (isSecondSky && at("soloSolved") >= 0);
  const showSeenPart = isSecondSky || calm || at("barModel") >= 1.2 || at("warning") >= 0;
  const showFogPart = isSecondSky || calm || at("barModel") >= 2.0 || at("warning") >= 0;

  const jump = hop("predicted", 3) + hop("cleared", 5) + hop("soloSolved", 5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X}>
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {!calm && now === "fog" && <PuzzledMarks e={at("fog")} wall={wall} />}
        {!calm && (now === "barModel" || now === "rule") && <IdeaBulb e={at(now)} wall={wall} />}
      </AliActor>

      {at("fog") >= 0 && !isSummary && (
        <SkySentenceCard
          x={X(258)}
          y={114}
          seen={activeSeen}
          total={activeTotal}
          hidden={activeHidden}
          showAnswer={isRevealed}
          subtitle={t(isRevealed ? "movie.foggyStars.sentenceSolved" : "movie.foggyStars.sentencePrompt", {
            seen: activeSeen,
            total: activeTotal,
            hidden: activeHidden,
          })}
        />
      )}

      {isSummary && (
        <FogSummaryCard
          x={X(258)}
          y={124}
          title={t(now === "real" ? "movie.foggyStars.realTitle" : "movie.foggyStars.ruleTitle")}
          line1={t(now === "real" ? "movie.foggyStars.realLine1" : "movie.foggyStars.ruleLine1")}
          line2={t(now === "real" ? "movie.foggyStars.realLine2" : "movie.foggyStars.ruleLine2")}
        />
      )}

      {at("fog") >= 0 && (
        <g>
          <MapStand x={X(258)} y={MAP_Y} />
          <StarSkyBar
            x={X(258)}
            y={MAP_Y}
            total={activeTotal}
            seen={activeSeen}
            cleared={barCleared}
            revealed={isRevealed}
            showCountStrip={showCountStrip}
            showSeenPart={showSeenPart}
            showFogPart={showFogPart}
            mapTitle={t(isSecondSky ? "movie.foggyStars.flightMap" : "movie.foggyStars.starMap")}
            wholeLabel={t("movie.foggyStars.wholeLabel", { total: activeTotal })}
            seenLabel={t("movie.foggyStars.seenLabel")}
            hiddenLabel={t("movie.foggyStars.hiddenLabel")}
            fogLabel={t("movie.foggyStars.fogLabel")}
            overflowCount={Math.max(0, barCleared - activeHidden)}
          />
        </g>
      )}

      {!calm && <Confetti e={at("cleared")} x={X(258)} y={MAP_Y - 120} />}
      {!calm && <Confetti e={at("soloSolved")} x={X(258)} y={MAP_Y - 120} />}

      {turn === "predict" &&
        controls &&
        createPortal(<NumberButtons options={numbers.predictOptions} wrong={predictWrong} onAnswer={handlePredict} />, controls)}

      {turn === "clearFog" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-xl flex-col items-center gap-1.5 px-3 pb-3 short:pb-2">
            <TapHere buttons />
            <div role="status" className="text-sm font-bold text-amber-200">
              {t("movie.foggyStars.countStatus", {
                current: currentTotal,
                added: starsUnit(activeAdded),
              })}
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5 short-wide:grid-cols-[3rem_3rem_1fr_1fr]">
              <button
                type="button"
                onClick={handleCountUp}
                aria-label={t("movie.foggyStars.countUp")}
                className={`min-h-12 min-w-12 rounded-2xl bg-sky-300 px-2 text-base font-extrabold text-slate-950 hover:bg-sky-200 ${FOCUS}`}
              >
                {t("movie.foggyStars.countUpShort")}
              </button>
              <button
                type="button"
                onClick={handleStepBack}
                aria-label={t("movie.foggyStars.stepBack")}
                className={`min-h-12 min-w-12 rounded-2xl bg-amber-300 px-2 text-base font-extrabold text-slate-950 hover:bg-amber-200 ${FOCUS}`}
              >
                {t("movie.foggyStars.stepBackShort")}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={t("movie.foggyStars.reset")}
                className={`min-h-12 min-w-12 rounded-2xl border-2 border-slate-500 bg-slate-800 px-2 text-sm font-extrabold text-white hover:bg-slate-700 ${FOCUS}`}
              >
                {t("movie.foggyStars.reset")}
              </button>
              <button
                type="button"
                onClick={handleCheck}
                className={`min-h-12 min-w-12 rounded-2xl bg-emerald-400 px-1 text-base short-wide:text-sm font-extrabold text-slate-950 hover:bg-emerald-300 ${FOCUS}`}
              >
                {t("movie.foggyStars.check")}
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
    poster: { cue: "barModel", at: 2.0 },
  };
};

export const FOGGY_STARS_MOVIE: LessonMovie = {
  ...makeMovie(FOG_NUMBERS[0]!, false),
  replays: FOG_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
