import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import {
  ExpressPairCard,
  FamilyBannerCard,
  STATION_Y,
  StationBarBoard,
  StationPlatform,
  StationSummaryCard,
} from "./numberStationArt";
import { Confetti } from "./props";
import { AliActor, cameraAt, IdeaBulb, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import type { MovieCue } from "./timeline";

type TicketKind = "correct" | "smallFirst" | "wrongWhole";

type Numbers = {
  /** Main fact family: a + b = whole, a < b < whole <= 10. */
  a: number;
  b: number;
  whole: number;
  /** Order of the 3 subtraction ticket buttons in Challenge 1. */
  predictOrder: readonly [TicketKind, TicketKind, TicketKind];
  /** Express train independent challenge: soloWhole - soloA = soloB and soloA + soloB = soloWhole. */
  soloA: number;
  soloB: number;
  soloWhole: number;
  soloOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right answer position varies across replays. */
export const STATION_NUMBERS: readonly Numbers[] = [
  {
    a: 3,
    b: 5,
    whole: 8,
    predictOrder: ["smallFirst", "correct", "wrongWhole"],
    soloA: 3,
    soloB: 6,
    soloWhole: 9,
    soloOptions: [3, 9, 6],
  },
  {
    a: 2,
    b: 7,
    whole: 9,
    predictOrder: ["correct", "smallFirst", "wrongWhole"],
    soloA: 2,
    soloB: 6,
    soloWhole: 8,
    soloOptions: [6, 2, 8],
  },
  {
    a: 4,
    b: 6,
    whole: 10,
    predictOrder: ["wrongWhole", "smallFirst", "correct"],
    soloA: 3,
    soloB: 7,
    soloWhole: 10,
    soloOptions: [3, 7, 10],
  },
];

export const ticketLabel = (n: Numbers, kind: TicketKind): string => {
  if (kind === "correct") return `${n.whole} − ${n.a} = ${n.b}`;
  if (kind === "smallFirst") return `${n.a} − ${n.whole} = ${n.b}`;
  return `${n.b} − ${n.a} = ${n.whole}`;
};

const buildCues = (n: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! A new trio of numbers just pulled into the Terra Pebble Number Station!",
          id: "Assalamualaikum, ini Ali lagi! Ada trio bilangan baru yang tiba di Stasiun Bilangan Planet Kerikil!",
        }
      : {
          en: "Hi, it's Ali! Welcome to the Number Station on Terra Pebble, where our rocket parts arrive by train.",
          id: "Assalamualaikum, ini Ali! Selamat datang di Stasiun Bilangan Planet Kerikil, tempat suku cadang roket datang naik kereta.",
        },
    min: 6.0,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "trio",
    say: {
      en: `Look! ${n.a}, ${n.b}, and ${n.whole} always travel together as one fact family. Four trains need number tickets from these three numbers!`,
      id: `Lihat! ${n.a}, ${n.b}, dan ${n.whole} selalu bepergian bersama sebagai satu keluarga fakta. Empat kereta butuh tiket dari ketiga bilangan ini!`,
    },
    min: 7.4,
    sfx: [{ at: 0.3, kind: "pop" }],
  },
  {
    id: "familyBar",
    say: {
      en: `On our bar model, parts ${n.a} and ${n.b} join to make the whole ${n.whole}. So the two addition tickets are ${n.a} plus ${n.b} equals ${n.whole}, and ${n.b} plus ${n.a} equals ${n.whole}!`,
      id: `Di model batang kita, bagian ${n.a} dan ${n.b} bergabung menjadi keseluruhan ${n.whole}. Jadi dua tiket penjumlahannya adalah ${n.a} tambah ${n.b} sama dengan ${n.whole}, dan ${n.b} tambah ${n.a} sama dengan ${n.whole}!`,
    },
    min: 8.6,
    sfx: [{ at: 0.3, kind: "idea" }, { at: 4.0, kind: "pop", step: 3 }],
  },
  {
    id: "warning",
    say: {
      en: `Now come the two subtraction trains! Careful — never write ${n.a} minus ${n.whole}! Subtraction always starts with the biggest number, the whole ${n.whole}.`,
      id: `Sekarang giliran dua kereta pengurangan! Hati-hati — jangan tulis ${n.a} kurang ${n.whole}! Pengurangan selalu dimulai dari bilangan terbesar, yaitu keseluruhan ${n.whole}.`,
    },
    min: 7.8,
    sfx: [{ at: 0.25, kind: "pop", step: 2 }],
  },
  {
    id: "predict",
    turn: true,
    say: {
      en: `Your turn! Which subtraction ticket belongs to the ${n.a}, ${n.b}, ${n.whole} family for Train 3?`,
      id: `Giliranmu! Tiket pengurangan mana yang cocok dengan keluarga ${n.a}, ${n.b}, ${n.whole} untuk Kereta 3?`,
    },
    min: 5.8,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "predicted",
    say: {
      en: `Yes, ${n.whole} minus ${n.a} equals ${n.b}! And addition checks it right away: ${n.a} plus ${n.b} equals ${n.whole}!`,
      id: `Benar, ${n.whole} kurang ${n.a} sama dengan ${n.b}! Dan penjumlahan langsung memeriksanya: ${n.a} tambah ${n.b} sama dengan ${n.whole}!`,
    },
    min: 6.4,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "buildTicket",
    turn: true,
    say: {
      en: "Now build Train 4's subtraction ticket! Use the same three numbers to make the other subtraction fact.",
      id: "Sekarang buat tiket pengurangan untuk Kereta 4! Pakai tiga bilangan yang sama untuk membuat pengurangan yang satunya lagi.",
    },
    min: 6.2,
  },
  {
    id: "built",
    say: {
      en: `Awesome! ${n.whole} minus ${n.b} equals ${n.a}! All four trains have tickets from the same three numbers: ${n.a}, ${n.b}, and ${n.whole}!`,
      id: `Hebat! ${n.whole} kurang ${n.b} sama dengan ${n.a}! Keempat kereta punya tiket dari tiga bilangan yang sama: ${n.a}, ${n.b}, dan ${n.whole}!`,
    },
    min: 7.4,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 3.0, kind: "pop", step: 4 }],
  },
  {
    id: "express",
    say: {
      en: `Express Train arriving! Look at these twin facts: ${n.soloWhole} minus ${n.soloA} equals what, and ${n.soloA} plus what equals ${n.soloWhole}? Both blanks are the same number!`,
      id: `Kereta Ekspres tiba! Lihat fakta kembar ini: ${n.soloWhole} kurang ${n.soloA} sama dengan berapa, dan ${n.soloA} tambah berapa sama dengan ${n.soloWhole}? Kedua kotak kosong isinya bilangan yang sama!`,
    },
    min: 8.6,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "solo",
    turn: true,
    say: {
      en: `This express train is all yours! What number fits both blanks in ${n.soloWhole} minus ${n.soloA} and ${n.soloA} plus blank equals ${n.soloWhole}?`,
      id: `Kereta ekspres ini tugasmu sendiri! Bilangan apa yang melengkapi ${n.soloWhole} kurang ${n.soloA} dan ${n.soloA} tambah berapa sama dengan ${n.soloWhole}?`,
    },
    min: 6.4,
  },
  {
    id: "soloSolved",
    say: {
      en: `Spot on, ${n.soloB}! ${n.soloWhole} minus ${n.soloA} equals ${n.soloB}, and ${n.soloA} plus ${n.soloB} equals ${n.soloWhole} — addition checks subtraction!`,
      id: `Tepat sekali, ${n.soloB}! ${n.soloWhole} kurang ${n.soloA} sama dengan ${n.soloB}, dan ${n.soloA} tambah ${n.soloB} sama dengan ${n.soloWhole} — penjumlahan memeriksa pengurangan!`,
    },
    min: 7.6,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "rule",
    say: {
      en: "Remember our rule: one fact family makes two additions and two subtractions — always put the whole first when you subtract, and use addition to check!",
      id: "Ingat aturannya: satu keluarga fakta membentuk dua penjumlahan dan dua pengurangan — selalu letakkan keseluruhan di depan saat mengurangi, lalu periksa dengan penjumlahan!",
    },
    min: 8.4,
    sfx: [{ at: 0.2, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "In real life, cashiers and builders check subtraction by adding back — if 9 coins minus 1 leaves 8, adding 1 and 8 makes 9 right back!",
      id: "Di kehidupan nyata, kasir dan pekerja memeriksa pengurangan dengan menjumlahkan kembali — kalau 9 koin kurang 1 sama dengan 8, maka 1 tambah 8 kembali jadi 9!",
    },
    min: 8.6,
  },
  {
    id: "bye",
    say: {
      en: "Every rocket train is on time! See you on the next mission!",
      id: "Semua kereta roket berangkat tepat waktu! Sampai jumpa di misi berikutnya!",
    },
    min: 5.0,
    sfx: [{ at: 0.2, kind: "tada" }],
  },
];

const CAMERA: Record<string, CameraShot> = {
  hello: [1.15, 165, 230],
  trio: [1, 200, 220],
  familyBar: [1, 200, 220],
  predict: [1, 200, 220],
  buildTicket: [1, 200, 220],
  express: [1, 200, 220],
  rule: [1, 200, 220],
};

const POSES: Record<string, AliPose> = {
  hello: { left: 25, right: 145 },
  trio: { right: 90, look: { x: 0.9, y: 0.2 } },
  familyBar: { right: 145, mood: "wow", look: { x: 0.8, y: -0.1 } },
  warning: { left: 110, right: 110, look: { x: 0.8, y: 0.1 } },
  predict: { left: 130, look: { x: 0.8, y: 0.2 } },
  predicted: { left: 150, right: 150, mood: "wow" },
  buildTicket: { right: 85, look: { x: 0.9, y: 0.2 } },
  built: { left: 150, right: 150, mood: "wow" },
  express: { right: 90, look: { x: 0.9, y: 0.1 } },
  solo: { left: 130, look: { x: 0.8, y: 0.2 } },
  soloSolved: { left: 150, right: 150, mood: "wow" },
  rule: { left: 140, right: 140, mood: "wow" },
  real: { right: 95, look: { x: 0.7, y: -0.1 } },
  bye: { left: 30, right: 145 },
};

type Version = { numbers: Numbers; cues: MovieCue[] };
type PredictState = { run?: number; wrong: TicketKind[] };
type BuildState = { run?: number; slots: number[] };

function Scene({ at, wall, view, calm, talking, turn, runs, controls, solve, sfx, react, version }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { numbers, cues } = version;

  const [predictState, setPredictState] = useState<PredictState>({ wrong: [] });
  const [buildState, setBuildState] = useState<BuildState>({ slots: [] });
  const [soloState, setSoloState] = useState<QuizState>({ wrong: [], at: -9 });

  const { X, now, hop } = sceneClock({ at, calm }, cues, view);
  const camera = cameraAt({ at, calm }, cues, CAMERA);

  const predictWrong = predictState.run === runs.predict ? predictState.wrong : [];
  const activeSlots = at("buildTicket") >= 0 && at("built") < 0 && buildState.run === runs.buildTicket ? buildState.slots : [];
  const soloWrong = soloState.run === runs.solo ? soloState.wrong : [];

  const isExpress = at("express") >= 0;
  const isSummary = at("rule") >= 0;

  const handlePredict = (kind: TicketKind) => {
    if (turn !== "predict" || predictWrong.includes(kind)) return;
    if (kind === "correct") {
      solve();
      return;
    }
    setPredictState({ run: runs.predict, wrong: [...predictWrong, kind] });
    sfx("oops");
    if (kind === "smallFirst") {
      react(t("movie.numberStation.smallFirstMistake", { a: numbers.a, whole: numbers.whole }));
    } else {
      react(t("movie.numberStation.wrongWholeMistake", { b: numbers.b, a: numbers.a, whole: numbers.whole }));
    }
  };

  const handlePickTile = (value: number) => {
    if (turn !== "buildTicket") return;
    if (activeSlots.length === 0) {
      if (value !== numbers.whole) {
        sfx("oops");
        react(t("movie.numberStation.startWithWhole", { picked: value, whole: numbers.whole }));
        return;
      }
      setBuildState({ run: runs.buildTicket, slots: [value] });
      sfx("pop", 1);
      return;
    }
    if (activeSlots.length === 1) {
      if (value === numbers.whole) {
        sfx("oops");
        react(t("movie.numberStation.wholeAlreadyFirst", { whole: numbers.whole, b: numbers.b }));
        return;
      }
      if (value === numbers.a) {
        sfx("oops");
        react(t("movie.numberStation.alreadyUsedTrain3", { whole: numbers.whole, a: numbers.a, b: numbers.b }));
        return;
      }
      setBuildState({ run: runs.buildTicket, slots: [activeSlots[0]!, value] });
      sfx("pop", 2);
      return;
    }
    if (activeSlots.length === 2) {
      if (value !== numbers.a) {
        sfx("oops");
        react(t("movie.numberStation.checkWithAdd", { b: numbers.b, whole: numbers.whole }));
        return;
      }
      setBuildState({ run: runs.buildTicket, slots: [activeSlots[0]!, activeSlots[1]!, value] });
      solve();
    }
  };

  const handleResetBuild = () => {
    if (turn !== "buildTicket") return;
    setBuildState({ run: runs.buildTicket, slots: [] });
    sfx("whoosh");
  };

  const handleSolo = (value: number) => {
    if (turn !== "solo" || soloWrong.includes(value)) return;
    if (value === numbers.soloB) {
      solve();
      return;
    }
    setSoloState({ run: runs.solo, wrong: [...soloWrong, value], at: wall });
    sfx("oops");
    if (value === numbers.soloA) {
      react(t("movie.numberStation.soloPartMistake", { a: numbers.soloA, whole: numbers.soloWhole }));
    } else {
      react(t("movie.numberStation.soloWholeMistake", { a: numbers.soloA, whole: numbers.soloWhole }));
    }
  };

  const draftTicket =
    turn === "buildTicket" && activeSlots.length > 0
      ? `${activeSlots[0] ?? "?"} − ${activeSlots[1] ?? "?"} = ${activeSlots[2] ?? "?"}`
      : null;

  const boardA = isExpress ? numbers.soloA : numbers.a;
  const boardB = isExpress ? numbers.soloB : numbers.b;
  const boardWhole = isExpress ? numbers.soloWhole : numbers.whole;

  const showAddTickets = isExpress ? at("soloSolved") >= 0 : at("familyBar") >= 0;
  const showSub1 = isExpress ? at("soloSolved") >= 0 : at("predicted") >= 0;
  const showSub2 = isExpress ? at("soloSolved") >= 0 : at("built") >= 0;

  const jump = hop("predicted", 3) + hop("built", 5) + hop("soloSolved", 5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X}>
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {!calm && now === "warning" && <PuzzledMarks e={at("warning")} wall={wall} />}
        {!calm && (now === "familyBar" || now === "rule") && <IdeaBulb e={at(now)} wall={wall} />}
      </AliActor>

      {at("trio") >= 0 && !isExpress && !isSummary && (
        <FamilyBannerCard
          x={X(258)}
          y={114}
          a={numbers.a}
          b={numbers.b}
          whole={numbers.whole}
          subtitle={t("movie.numberStation.familySubtitle")}
        />
      )}

      {isExpress && !isSummary && (
        <ExpressPairCard
          x={X(258)}
          y={118}
          a={numbers.soloA}
          b={numbers.soloB}
          whole={numbers.soloWhole}
          showAnswer={at("soloSolved") >= 0}
          title={t("movie.numberStation.expressTitle")}
          prompt={t(at("soloSolved") >= 0 ? "movie.numberStation.expressSolved" : "movie.numberStation.expressPrompt")}
        />
      )}

      {isSummary && (
        <StationSummaryCard
          x={X(258)}
          y={124}
          title={t(at("real") >= 0 ? "movie.numberStation.realTitle" : "movie.numberStation.ruleTitle")}
          line1={t(at("real") >= 0 ? "movie.numberStation.realLine1" : "movie.numberStation.ruleLine1")}
          line2={t(at("real") >= 0 ? "movie.numberStation.realLine2" : "movie.numberStation.ruleLine2")}
        />
      )}

      {at("trio") >= 0 && (
        <g>
          <StationPlatform x={X(258)} y={STATION_Y} />
          <StationBarBoard
            x={X(258)}
            y={STATION_Y}
            a={boardA}
            b={isExpress && at("soloSolved") < 0 ? null : boardB}
            whole={boardWhole}
            showAddTickets={showAddTickets}
            showSub1={showSub1}
            showSub2={showSub2}
            draftTicket={draftTicket}
            stationTitle={t(isExpress ? "movie.numberStation.expressStation" : "movie.numberStation.mainStation")}
            wholeLabel={t("movie.numberStation.wholeLabel", { whole: boardWhole })}
            partALabel={t("movie.numberStation.partLabel")}
            partBLabel={t(isExpress && at("soloSolved") < 0 ? "movie.numberStation.missingLabel" : "movie.numberStation.partLabel")}
            ticketPending={t("movie.numberStation.ticketPending")}
          />
        </g>
      )}

      {!calm && <Confetti e={at("built")} x={X(258)} y={STATION_Y - 120} />}
      {!calm && <Confetti e={at("soloSolved")} x={X(258)} y={STATION_Y - 120} />}

      {turn === "predict" &&
        controls &&
        createPortal(
          <div className="mx-auto grid max-w-xl grid-cols-3 gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1">
            <TapHere />
            {numbers.predictOrder.map((kind) => {
              const label = ticketLabel(numbers, kind);
              const off = predictWrong.includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  aria-disabled={off}
                  onClick={() => handlePredict(kind)}
                  className={`min-h-12 min-w-12 rounded-2xl px-1 text-sm font-extrabold sm:text-base short-wide:text-xs ${FOCUS} ${
                    off
                      ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4"
                      : "bg-[#FDE68A] text-[#111827] hover:bg-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>,
          controls
        )}

      {turn === "buildTicket" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-xl flex-col items-center gap-1.5 px-3 pb-3 short:pb-2">
            <TapHere buttons />
            <div role="status" className="text-sm font-bold text-amber-200">
              {t("movie.numberStation.buildStatus", {
                first: activeSlots[0] ?? "?",
                second: activeSlots[1] ?? "?",
                third: activeSlots[2] ?? "?",
              })}
            </div>
            <div className="grid w-full grid-cols-4 gap-1.5">
              {[numbers.a, numbers.b, numbers.whole].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handlePickTile(num)}
                  className={`min-h-12 min-w-12 rounded-2xl bg-[#FDE68A] px-2 text-2xl font-extrabold text-[#111827] hover:bg-white ${FOCUS}`}
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={handleResetBuild}
                aria-label={t("movie.numberStation.reset")}
                className={`min-h-12 min-w-12 rounded-2xl border-2 border-slate-500 bg-slate-800 px-1 text-xs font-extrabold leading-tight text-white hover:bg-slate-700 sm:text-sm ${FOCUS}`}
              >
                {t("movie.numberStation.reset")}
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
    poster: { cue: "familyBar", at: 2.0 },
  };
};

export const NUMBER_STATION_MOVIE: LessonMovie = {
  ...makeMovie(STATION_NUMBERS[0]!, false),
  replays: STATION_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
