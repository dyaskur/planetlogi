import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BiscuitTin, SkyEquationCard, SummaryCard, TIN_Y, TinBench } from "./moonBiscuitsArt";
import { Confetti, HintHand } from "./props";
import { AliActor, cameraAt, IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import type { MovieCue } from "./timeline";

type Numbers = {
  /** First tin: start - eat = left (no regrouping). */
  start: number;
  eat: number;
  left: number;
  /** Swapped-place mistake: taking eatOnes from startTens and eatTens from startOnes. */
  swapped: number;
  /** Forgot-ones mistake: only subtracting the tens. */
  onlyTens: number;
  predictOptions: readonly [number, number, number];
  /** Second tin (independent challenge). */
  soloStart: number;
  soloEat: number;
  soloLeft: number;
  soloSwapped: number;
  soloOnlyTens: number;
  soloOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right answer position varies across replays. */
export const BISCUIT_NUMBERS: readonly Numbers[] = [
  {
    start: 48,
    eat: 23,
    left: 25,
    swapped: 16,
    onlyTens: 28,
    predictOptions: [16, 25, 28],
    soloStart: 56,
    soloEat: 32,
    soloLeft: 24,
    soloSwapped: 33,
    soloOnlyTens: 26,
    soloOptions: [33, 26, 24],
  },
  {
    start: 59,
    eat: 24,
    left: 35,
    swapped: 17,
    onlyTens: 39,
    predictOptions: [35, 17, 39],
    soloStart: 67,
    soloEat: 41,
    soloLeft: 26,
    soloSwapped: 53,
    soloOnlyTens: 27,
    soloOptions: [26, 53, 27],
  },
  {
    start: 67,
    eat: 31,
    left: 36,
    swapped: 54,
    onlyTens: 37,
    predictOptions: [54, 37, 36],
    soloStart: 58,
    soloEat: 23,
    soloLeft: 35,
    soloSwapped: 26,
    soloOnlyTens: 38,
    soloOptions: [26, 35, 38],
  },
];

const tensOf = (n: number) => Math.floor(n / 10);
const onesOf = (n: number) => n % 10;
const enTens = (n: number) => (n === 1 ? "1 ten" : `${n} tens`);
const enOnes = (n: number) => (n === 1 ? "1 one" : `${n} ones`);

const buildCues = (n: Numbers, again: boolean): MovieCue[] => {
  const sT = tensOf(n.start);
  const sO = onesOf(n.start);
  const eT = tensOf(n.eat);
  const eO = onesOf(n.eat);
  const lT = tensOf(n.left);
  const lO = onesOf(n.left);

  const s2T = tensOf(n.soloStart);
  const s2O = onesOf(n.soloStart);
  const e2T = tensOf(n.soloEat);
  const e2O = onesOf(n.soloEat);
  const l2T = tensOf(n.soloLeft);
  const l2O = onesOf(n.soloLeft);

  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! We have a fresh tin of moon biscuits for our rocket on Terra Pebble!",
            id: "Halo lagi, ini Ali! Kita punya sekaleng baru biskuit bulan untuk roket kita di Planet Kerikil!",
          }
        : {
            en: "Hi, it's Ali! I'm packing moon biscuits for our first rocket on Terra Pebble.",
            id: "Halo, ini Ali! Aku sedang menyiapkan biskuit bulan untuk roket pertama kita di Planet Kerikil.",
          },
      min: 5.5,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "tin",
      say: {
        en: `This biscuit tin holds ${n.start} moon biscuits: ${sT} packs of ten, and ${sO} loose ones.`,
        id: `Kaleng biskuit ini berisi ${n.start} biskuit bulan: ${sT} bungkus isi sepuluh, dan ${sO} biskuit satuan.`,
      },
      min: 6.4,
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "crew",
      say: {
        en: `The night crew got hungry and ate ${n.eat} biscuits — that is ${enTens(eT)} and ${enOnes(eO)}!`,
        id: `Kru malam lapar dan memakan ${n.eat} biskuit — yaitu ${eT} puluhan dan ${eO} satuan!`,
      },
      min: 6.2,
      sfx: [{ at: 0.3, kind: "oops" }],
    },
    {
      id: "split",
      say: {
        en: "To see how many are left, keep the columns separate: tens with tens, and ones with ones!",
        id: "Agar mudah melihat sisanya, pisahkan kolomnya: puluhan dengan puluhan, dan satuan dengan satuan!",
      },
      min: 6.8,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "warning",
      say: {
        en: `Careful — never take ${enOnes(eO)} from the tens! Take tens from tens, and ones from ones.`,
        id: `Hati-hati — jangan ambil ${eO} satuan dari kolom puluhan! Kurangi puluhan dari puluhan, dan satuan dari satuan.`,
      },
      min: 6.8,
      sfx: [{ at: 0.25, kind: "pop", step: 2 }],
    },
    {
      id: "predict",
      turn: true,
      say: {
        en: `Before we take them out, make your best guess! What is ${n.start} minus ${n.eat}?`,
        id: `Sebelum kita keluarkan, coba tebak dulu! Berapa ${n.start} kurang ${n.eat}?`,
      },
      min: 5.5,
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "predicted",
      say: {
        en: `${n.left}! Nice guess! Now let's take the biscuits out of the tin to check.`,
        id: `${n.left}! Tebakan hebat! Sekarang ayo keluarkan biskuitnya dari kaleng untuk membuktikan.`,
      },
      min: 5.6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "takeAway",
      turn: true,
      say: {
        en: `Your turn! Take away ${enTens(eT)} and ${enOnes(eO)} from the tin, then press Check!`,
        id: `Giliranmu! Ambil ${eT} puluhan dan ${eO} satuan dari kaleng, lalu tekan Periksa!`,
      },
      min: 5.8,
    },
    {
      id: "checked",
      say: {
        en: `Spot on! ${enTens(sT)} minus ${enTens(eT)} leaves ${enTens(lT)}. ${enOnes(sO)} minus ${enOnes(eO)} leaves ${enOnes(lO)} — ${n.left} biscuits left!`,
        id: `Tepat sekali! ${sT} puluhan kurang ${eT} puluhan jadi ${lT} puluhan. ${sO} satuan kurang ${eO} satuan jadi ${lO} satuan — sisa ${n.left} biskuit!`,
      },
      min: 8.6,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 3.2, kind: "pop", step: 4 }],
    },
    {
      id: "secondTin",
      say: {
        en: `One more tin for launch! It holds ${n.soloStart} biscuits, and the crew eats ${n.soloEat}.`,
        id: `Satu kaleng lagi untuk peluncuran! Isinya ${n.soloStart} biskuit, dan kru memakan ${n.soloEat}.`,
      },
      min: 6.2,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "solo",
      turn: true,
      say: {
        en: `This tin is all yours! What is ${n.soloStart} minus ${n.soloEat}?`,
        id: `Kaleng ini tugasmu sendiri! Berapa ${n.soloStart} kurang ${n.soloEat}?`,
      },
      min: 5.2,
    },
    {
      id: "soloSolved",
      say: {
        en: `Yes, ${n.soloLeft}! ${s2T} minus ${e2T} is ${enTens(l2T)}, and ${s2O} minus ${e2O} is ${enOnes(l2O)}!`,
        id: `Benar, ${n.soloLeft}! ${s2T} kurang ${e2T} jadi ${l2T} puluhan, dan ${s2O} kurang ${e2O} jadi ${l2O} satuan!`,
      },
      min: 6.8,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "rule",
      say: {
        en: "Remember our rule: subtract tens from tens, and ones from ones!",
        id: "Ingat aturannya: kurangi puluhan dengan puluhan, dan satuan dengan satuan!",
      },
      min: 5.8,
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "Real astronauts pack snacks in counted pouches too. Splitting tens and ones also helps when you count pocket money or share snacks!",
        id: "Astronaut sungguhan juga membawa camilan dalam kemasan terhitung. Memisahkan puluhan dan satuan juga membantu saat menghitung uang saku atau berbagi camilan!",
      },
      min: 8.6,
    },
    {
      id: "bye",
      say: {
        en: "Our rocket snacks are ready for blast off! See you next time!",
        id: "Camilan roket kita siap meluncur! Sampai jumpa di misi berikutnya!",
      },
      min: 5.2,
      sfx: [{ at: 0.2, kind: "tada" }],
    },
  ];
};

const CAMERA: Record<string, CameraShot> = {
  hello: [1.15, 165, 230],
  tin: [1, 200, 220],
  split: [1, 200, 220],
  predict: [1, 200, 220],
  takeAway: [1, 200, 220],
  secondTin: [1, 200, 220],
  rule: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  hello: { left: 25, right: 145 },
  tin: { right: 85, look: { x: 0.9, y: 0.2 } },
  crew: { left: 120, right: 35, mood: "puzzled", look: { x: 0.8, y: 0 } },
  split: { right: 145, mood: "wow", look: { x: 0.8, y: -0.2 } },
  warning: { left: 110, right: 110, look: { x: 0.8, y: 0.1 } },
  predict: { left: 130, look: { x: 0.8, y: 0.2 } },
  predicted: { left: 150, right: 150, mood: "wow" },
  takeAway: { right: 80, look: { x: 0.9, y: 0.3 } },
  checked: { left: 150, right: 150, mood: "wow" },
  secondTin: { right: 90, look: { x: 0.9, y: 0.1 } },
  solo: { left: 130, look: { x: 0.8, y: 0.2 } },
  soloSolved: { left: 150, right: 150, mood: "wow" },
  rule: { left: 140, right: 140, mood: "wow" },
  real: { right: 95, look: { x: 0.7, y: -0.1 } },
  bye: { left: 30, right: 145 },
};

type Version = { numbers: Numbers; cues: MovieCue[] };
type TakeState = { run?: number; tens: number; ones: number };

function Scene({ at, wall, view, calm, talking, turn, runs, controls, solve, sfx, react, version }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { numbers, cues } = version;
  const sT = tensOf(numbers.start);
  const sO = onesOf(numbers.start);
  const eT = tensOf(numbers.eat);
  const eO = onesOf(numbers.eat);

  const [predictState, setPredictState] = useState<QuizState>({ wrong: [], at: -9 });
  const [takeState, setTakeState] = useState<TakeState>({ tens: 0, ones: 0 });
  const [soloState, setSoloState] = useState<QuizState>({ wrong: [], at: -9 });

  const { X, now, hop } = sceneClock({ at, calm }, cues, view);
  const camera = cameraAt({ at, calm }, cues, CAMERA);

  const tensLabel = (count: number) => t("movie.moonBiscuits.tensUnit", { count });
  const onesLabel = (count: number) => t("movie.moonBiscuits.onesUnit", { count });

  const predictWrong = predictState.run === runs.predict ? predictState.wrong : [];
  const soloWrong = soloState.run === runs.solo ? soloState.wrong : [];

  const activeTake = takeState.run === runs.takeAway ? takeState : { tens: 0, ones: 0 };
  const takenTens = at("checked") >= 0 && at("secondTin") < 0 ? eT : activeTake.tens;
  const takenOnes = at("checked") >= 0 && at("secondTin") < 0 ? eO : activeTake.ones;

  const isSecondTin = at("secondTin") >= 0;
  const isSummary = at("rule") >= 0;

  const handlePredict = (value: number) => {
    if (turn !== "predict" || predictWrong.includes(value)) return;
    if (value === numbers.left) {
      solve();
      return;
    }
    setPredictState({ run: runs.predict, wrong: [...predictWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.swapped) {
      react(t("movie.moonBiscuits.swappedHint", { eatTens: tensLabel(eT), eatOnes: onesLabel(eO) }));
    } else if (value === numbers.onlyTens) {
      react(t("movie.moonBiscuits.onlyTensHint", { eatOnes: onesLabel(eO) }));
    } else {
      react(t("movie.moonBiscuits.splitHint", { start: numbers.start, eat: numbers.eat }));
    }
  };

  const handleTakeTen = () => {
    if (turn !== "takeAway") return;
    if (activeTake.tens >= sT) {
      sfx("oops");
      react(t("movie.moonBiscuits.noMoreTens"));
      return;
    }
    const next = activeTake.tens + 1;
    setTakeState({ run: runs.takeAway, tens: next, ones: activeTake.ones });
    sfx("pop", next);
  };

  const handleTakeOne = () => {
    if (turn !== "takeAway") return;
    if (activeTake.ones >= sO) {
      sfx("oops");
      react(t("movie.moonBiscuits.noMoreOnes"));
      return;
    }
    const next = activeTake.ones + 1;
    setTakeState({ run: runs.takeAway, tens: activeTake.tens, ones: next });
    sfx("pop", next + 3);
  };

  const handleReset = () => {
    if (turn !== "takeAway") return;
    setTakeState({ run: runs.takeAway, tens: 0, ones: 0 });
    sfx("whoosh");
  };

  const handleCheck = () => {
    if (turn !== "takeAway") return;
    if (activeTake.tens === eT && activeTake.ones === eO) {
      solve();
      return;
    }
    sfx("oops");
    const swappedPick =
      activeTake.tens === eO && activeTake.tens !== eT && (activeTake.ones === eT || activeTake.tens > eT);

    if (activeTake.tens === 0 && activeTake.ones === 0) {
      react(t("movie.moonBiscuits.noneTaken", { eatTens: tensLabel(eT), eatOnes: onesLabel(eO) }));
    } else if (swappedPick) {
      react(
        t("movie.moonBiscuits.tookOnesFromTens", {
          pickedTens: tensLabel(activeTake.tens),
          onesDigit: eO,
          eatTens: tensLabel(eT),
          eatOnes: onesLabel(eO),
        })
      );
    } else if (activeTake.tens < eT) {
      react(t("movie.moonBiscuits.needMoreTens", { have: tensLabel(activeTake.tens), need: tensLabel(eT) }));
    } else if (activeTake.tens > eT) {
      react(t("movie.moonBiscuits.tooManyTens", { have: tensLabel(activeTake.tens), need: tensLabel(eT) }));
    } else if (activeTake.ones < eO) {
      react(t("movie.moonBiscuits.needMoreOnes", { have: onesLabel(activeTake.ones), need: onesLabel(eO) }));
    } else {
      react(t("movie.moonBiscuits.tooManyOnes", { have: onesLabel(activeTake.ones), need: onesLabel(eO) }));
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
    const e2T = tensOf(numbers.soloEat);
    const e2O = onesOf(numbers.soloEat);
    if (value === numbers.soloSwapped) {
      react(t("movie.moonBiscuits.swappedHint", { eatTens: tensLabel(e2T), eatOnes: onesLabel(e2O) }));
    } else if (value === numbers.soloOnlyTens) {
      react(t("movie.moonBiscuits.onlyTensHint", { eatOnes: onesLabel(e2O) }));
    } else {
      react(t("movie.moonBiscuits.splitHint", { start: numbers.soloStart, eat: numbers.soloEat }));
    }
  };

  const tinStart = isSecondTin ? numbers.soloStart : numbers.start;
  const tinEat = isSecondTin ? numbers.soloEat : numbers.eat;
  const tinAnswer = isSecondTin ? numbers.soloLeft : numbers.left;
  const tinTotalTens = tensOf(tinStart);
  const tinTotalOnes = onesOf(tinStart);
  const tinTakenTens = isSecondTin ? (at("soloSolved") >= 0 ? tensOf(tinEat) : 0) : takenTens;
  const tinTakenOnes = isSecondTin ? (at("soloSolved") >= 0 ? onesOf(tinEat) : 0) : takenOnes;

  const tinClosed = (isSecondTin && at("soloSolved") < 0) || (turn === "predict" && at("predicted") < 0);
  const showBoard = at("tin") >= 0 && !isSummary;
  const showAnswer = (!isSecondTin && at("checked") >= 0) || (isSecondTin && at("soloSolved") >= 0);
  const showSplit = (!isSecondTin && at("split") >= 0) || (isSecondTin && at("soloSolved") >= 0);

  const highlightCol: "tens" | "ones" | null =
    now === "split"
      ? at("split") < 3.4
        ? "tens"
        : "ones"
      : now === "warning"
        ? "tens"
        : turn === "takeAway"
          ? activeTake.tens < eT
            ? "tens"
            : activeTake.ones < eO
              ? "ones"
              : null
          : null;

  const jump = hop("predicted", 3) + hop("checked", 5) + hop("soloSolved", 5);
  const showTakeHint = turn === "takeAway" && activeTake.tens === 0 && activeTake.ones === 0 && at("takeAway") > 4;

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X}>
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {!calm && now === "crew" && <PuzzledMarks e={at("crew")} wall={wall} />}
        {!calm && (now === "split" || now === "rule") && <IdeaBulb e={at(now)} wall={wall} />}
      </AliActor>

      {showBoard && (
        <SkyEquationCard
          x={X(258)}
          y={114}
          start={tinStart}
          eat={tinEat}
          answer={tinAnswer}
          showAnswer={showAnswer}
          showSplit={showSplit}
          tensShort={t("movie.moonBiscuits.tensShort")}
          onesShort={t("movie.moonBiscuits.onesShort")}
        />
      )}

      {isSummary && (
        <SummaryCard
          x={X(258)}
          y={128}
          title={t(now === "real" ? "movie.moonBiscuits.realTitle" : "movie.moonBiscuits.ruleTitle")}
          line1={t(now === "real" ? "movie.moonBiscuits.realLine1" : "movie.moonBiscuits.ruleLine1")}
          line2={t(now === "real" ? "movie.moonBiscuits.realLine2" : "movie.moonBiscuits.ruleLine2")}
        />
      )}

      {at("tin") >= 0 && (
        <g>
          <TinBench x={X(258)} y={TIN_Y} />
          <BiscuitTin
            x={X(258)}
            y={TIN_Y}
            totalTens={tinTotalTens}
            totalOnes={tinTotalOnes}
            takenTens={tinTakenTens}
            takenOnes={tinTakenOnes}
            tensLabel={t("movie.moonBiscuits.tensShort")}
            onesLabel={t("movie.moonBiscuits.onesShort")}
            tinTitle={t(isSecondTin ? "movie.moonBiscuits.launchTin" : "movie.moonBiscuits.nightTin")}
            closed={tinClosed}
            highlightCol={highlightCol}
          />
          {showTakeHint && <HintHand x={X(258) - 56} y={TIN_Y - 56} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />}
        </g>
      )}

      {!calm && <Confetti e={at("checked")} x={X(258)} y={TIN_Y - 120} />}
      {!calm && <Confetti e={at("soloSolved")} x={X(258)} y={TIN_Y - 120} />}

      {turn === "predict" &&
        controls &&
        createPortal(<NumberButtons options={numbers.predictOptions} wrong={predictWrong} onAnswer={handlePredict} />, controls)}

      {turn === "takeAway" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-xl flex-col items-center gap-1.5 px-3 pb-3 short:pb-2">
            <div role="status" className="text-sm font-bold text-amber-200">
              {t("movie.moonBiscuits.takenStatus", {
                tens: tensLabel(activeTake.tens),
                ones: onesLabel(activeTake.ones),
              })}
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={handleTakeTen}
                aria-label={t("movie.moonBiscuits.takeTen")}
                className={`min-h-12 min-w-12 rounded-2xl bg-amber-300 px-2 text-base font-extrabold text-slate-950 hover:bg-amber-200 ${FOCUS}`}
              >
                {t("movie.moonBiscuits.takeTenShort")}
              </button>
              <button
                type="button"
                onClick={handleTakeOne}
                aria-label={t("movie.moonBiscuits.takeOne")}
                className={`min-h-12 min-w-12 rounded-2xl bg-sky-300 px-2 text-base font-extrabold text-slate-950 hover:bg-sky-200 ${FOCUS}`}
              >
                {t("movie.moonBiscuits.takeOneShort")}
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label={t("movie.moonBiscuits.putBack")}
                className={`min-h-12 min-w-12 rounded-2xl border-2 border-slate-500 bg-slate-800 px-2 text-sm font-extrabold text-white hover:bg-slate-700 ${FOCUS}`}
              >
                {t("movie.moonBiscuits.putBack")}
              </button>
              <button
                type="button"
                onClick={handleCheck}
                className={`min-h-12 min-w-12 rounded-2xl bg-emerald-400 px-2 text-base font-extrabold text-slate-950 hover:bg-emerald-300 ${FOCUS}`}
              >
                {t("movie.moonBiscuits.check")}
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
    poster: { cue: "split", at: 2.0 },
  };
};

export const MOON_BISCUITS_MOVIE: LessonMovie = {
  ...makeMovie(BISCUIT_NUMBERS[0]!, false),
  replays: BISCUIT_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
