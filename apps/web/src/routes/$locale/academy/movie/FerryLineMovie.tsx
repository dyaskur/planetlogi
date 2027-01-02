import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { Ali, type AliPose } from "./Ali";
import { NumberButtons, PictureTap, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { OrdinalWord, ordinalBadge, ordinalWord, word } from "./numberWords";
import { DaySky } from "./outdoorArt";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { BoardingCars, CardinalVsOrdinalCard, carX, Harbor, LINE_Y, RealOrdinalsBoard, WaitingCar } from "./ferryLineArt";
import { SkyBoard } from "./starTrayArt";
import type { MovieCue } from "./timeline";

type Numbers = {
  /** Car for Challenge 1 (give one ticket). */
  firstTarget: number;
  /** Three ordinal buttons for Challenge 1. */
  firstOptions: readonly [number, number, number];
  /** Car for Challenge 2 (near the back, e.g. 9th). */
  secondTarget: number;
  /** Three ordinal buttons for Challenge 2. */
  secondOptions: readonly [number, number, number];
  /** Car for Challenge 3 (badges hidden, count from the front). */
  mysteryTarget: number;
  /** Three ordinal buttons for Challenge 3. */
  mysteryOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right button position varies across replays. */
export const LINE_NUMBERS: readonly Numbers[] = [
  {
    firstTarget: 4,
    firstOptions: [3, 4, 5],
    secondTarget: 9,
    secondOptions: [8, 9, 10],
    mysteryTarget: 7,
    mysteryOptions: [6, 8, 7],
  },
  {
    firstTarget: 3,
    firstOptions: [3, 2, 4],
    secondTarget: 8,
    secondOptions: [9, 7, 8],
    mysteryTarget: 6,
    mysteryOptions: [6, 5, 7],
  },
  {
    firstTarget: 5,
    firstOptions: [4, 6, 5],
    secondTarget: 10,
    secondOptions: [10, 8, 9],
    mysteryTarget: 8,
    mysteryOptions: [7, 8, 9],
  },
];

const POSITIONS = Array.from({ length: 10 }, (_, i) => i + 1);
/** Seconds into the `count` cue when Ali says the position `pos` and that car lights up. */
const countAt = (pos: number) => 3.6 + (pos - 1) * 0.85;

const buildCues = ({ firstTarget, secondTarget, mysteryTarget }: Numbers, again: boolean): MovieCue[] => {
  const inFront = mysteryTarget - 1;
  const behind = 10 - mysteryTarget;
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Ten more cars wait in line for the ferry to the island!",
            id: "Halo lagi, ini Ali! Ada sepuluh mobil lagi yang antre naik kapal feri ke pulau!",
          }
        : {
            en: "Hi, it's Ali! We are at the harbor. Ten cars wait in line for the ferry to the island!",
            id: "Halo, ini Ali! Kita ada di pelabuhan. Sepuluh mobil antre naik kapal feri ke pulau!",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "order",
      say: {
        en: `I found a ticket! It belongs to the ${ordinalWord("en", firstTarget)} car from the front. Let's give it back.`,
        id: `Aku menemukan tiket! Ini milik mobil ${ordinalWord("id", firstTarget)} dari depan. Ayo kita kembalikan.`,
      },
      min: 4.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "oopsFour",
      say: {
        en: `Wait! If I give tickets to ${word("en", firstTarget)} cars, that is a group of ${word("en", firstTarget)}! ${OrdinalWord("en", firstTarget)} means just ONE car, at spot ${word("en", firstTarget)}.`,
        id: `Tunggu! Kalau aku beri tiket ke ${word("id", firstTarget)} mobil, itu jumlahnya ${word("id", firstTarget)} mobil! ${OrdinalWord("id", firstTarget)} artinya hanya SATU mobil, di urutan ${ordinalWord("id", firstTarget)}.`,
      },
      min: 6.4,
      sfx: [{ at: 0.4, kind: "oops" }, { at: 3.4, kind: "idea" }],
    },
    {
      id: "count",
      say: {
        en: "Always start at the FRONT and count in order: first, second, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth!",
        id: "Selalu mulai dari DEPAN dan hitung urutannya: pertama, kedua, ketiga, keempat, kelima, keenam, ketujuh, kedelapan, kesembilan, kesepuluh!",
      },
      words: [
        { at: 0.05, say: { en: "Always start at the FRONT and count in order:", id: "Selalu mulai dari DEPAN dan hitung urutannya:" } },
        ...POSITIONS.map((pos) => ({ at: countAt(pos), say: { en: ordinalWord("en", pos), id: ordinalWord("id", pos) } })),
      ],
      min: countAt(11) + 0.4,
      sfx: POSITIONS.map((pos) => ({ at: countAt(pos), kind: "pop" as const, step: pos })),
    },
    {
      id: "flagFirst",
      turn: true,
      say: {
        en: `Your turn! Give the ticket to the ${ordinalWord("en", firstTarget)} car from the front. Tap that car, or tap its number!`,
        id: `Giliranmu! Berikan tiketnya ke mobil ${ordinalWord("id", firstTarget)} dari depan. Ketuk mobilnya, atau ketuk nomornya!`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "gotFirst",
      say: {
        en: `Yes! Just one ticket, for the ${ordinalWord("en", firstTarget)} car from the front. The driver says thank you!`,
        id: `Benar! Hanya satu tiket, untuk mobil ${ordinalWord("id", firstTarget)} dari depan. Pengemudinya berterima kasih!`,
      },
      min: 4.2,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "beyond",
      say: {
        en: `Now look farther down the line! My grandpa is in the ${ordinalWord("en", secondTarget)} car from the front.`,
        id: `Sekarang lihat lebih jauh ke belakang! Kakekku ada di mobil ${ordinalWord("id", secondTarget)} dari depan.`,
      },
      min: 5.0,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "findSecond",
      turn: true,
      say: {
        en: `Your turn! Find Grandpa in the ${ordinalWord("en", secondTarget)} car from the front. Tap that car, or tap its number!`,
        id: `Giliranmu! Cari Kakek di mobil ${ordinalWord("id", secondTarget)} dari depan. Ketuk mobilnya, atau ketuk nomornya!`,
      },
    },
    {
      id: "gotSecond",
      say: {
        en: `Great! Grandpa waves a blue flag from the ${ordinalWord("en", secondTarget)} car!`,
        id: `Hebat! Kakek melambaikan bendera biru dari mobil ${ordinalWord("id", secondTarget)}!`,
      },
      min: 4.0,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "mystery",
      turn: true,
      say: {
        en: "Last one! The numbers are hidden, and a seagull sits on one car. Count from the front. Which car is it?",
        id: "Yang terakhir! Nomornya tersembunyi, dan seekor burung camar hinggap di satu mobil. Hitung dari depan. Mobil ke berapa itu?",
      },
      sfx: [{ at: 0.2, kind: "pop", step: 2 }],
    },
    {
      id: "gotMystery",
      say: {
        en: `Spot on, the ${ordinalWord("en", mysteryTarget)} car! There are ${word("en", inFront)} cars in front of it and ${word("en", behind)} behind it. That makes ten in all.`,
        id: `Tepat sekali, mobil ${ordinalWord("id", mysteryTarget)}! Ada ${word("id", inFront)} mobil di depannya dan ${word("id", behind)} di belakangnya. Semuanya sepuluh mobil.`,
      },
      min: 5.6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: `Remember: ${word("en", firstTarget)} means a group of ${word("en", firstTarget)}, but ${ordinalWord("en", firstTarget)} means ONE thing, at spot ${word("en", firstTarget)} from the front!`,
        id: `Ingat ya: ${word("id", firstTarget)} artinya jumlahnya ${word("id", firstTarget)}, tetapi ${ordinalWord("id", firstTarget)} artinya SATU benda, di urutan ${ordinalWord("id", firstTarget)} dari depan!`,
      },
      min: 5.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You use this every day: first, second and third in a race, or your spot in a line. Always wait for your turn!",
        id: "Kamu memakainya setiap hari: juara pertama, kedua, dan ketiga saat lomba, atau urutanmu saat antre. Selalu tunggu giliranmu, ya!",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.4, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Time to go! The cars drive onto the ferry in order, from first to tenth. Now name positions on your own. Bye!",
        id: "Waktunya berangkat! Mobil naik ke kapal berurutan, dari pertama sampai kesepuluh. Sekarang coba sebutkan urutan sendiri, ya. Dadah!",
      },
      min: 6.0,
      sfx: [{ at: 0.4, kind: "whoosh" }, { at: 3.6, kind: "tada" }],
    },
  ];
};

const LOOK_RIGHT = { x: 1, y: 0.35 };
const LOOK_DOWN = { x: 0.3, y: 1 };
const LOOK_UP = { x: 0.6, y: -0.7 };

const POSES: Record<string, AliPose> = {
  order: { right: 135, look: LOOK_RIGHT },
  oopsFour: { left: 125, right: 125, mood: "puzzled", look: LOOK_DOWN },
  count: { right: 145, look: LOOK_RIGHT },
  flagFirst: { right: 120, look: LOOK_DOWN },
  gotFirst: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  beyond: { right: 145, look: LOOK_RIGHT },
  findSecond: { right: 125, look: LOOK_RIGHT },
  gotSecond: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  mystery: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  gotMystery: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { turn?: string; run?: number; wrong: number[] };
const NO_TRIES: Tries = { wrong: [] };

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
  controls,
}: MovieSceneProps & { version: Version }) {
  const { t, i18n } = useTranslation("academy");
  const locale: Locale = i18n.language?.startsWith("id") ? "id" : "en";
  const [state, setState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { firstTarget, firstOptions, secondTarget, secondOptions, mysteryTarget, mysteryOptions } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  // --- The challenges: find one car ---------------------------------------------
  const [target, options] =
    turn === "flagFirst" ? [firstTarget, firstOptions] : turn === "findSecond" ? [secondTarget, secondOptions] : [mysteryTarget, mysteryOptions];
  const { wrong } = turn && state.turn === turn && state.run === runs[turn] ? state : NO_TRIES;
  const pick = (pos: number) => {
    if (!turn) return;
    if (pos === target) {
      solve();
      return;
    }
    const hint = turn === "mystery" ? "countAgain" : turn === "flagFirst" ? "wrongSpot" : pos < target ? "tooEarly" : "tooLate";
    sfx("oops");
    react(t(`movie.ferryLine.${hint}`, { picked: ordinalBadge(locale, pos), target: ordinalBadge(locale, target) }));
    setState({ turn, run: runs[turn], wrong: [...wrong.filter((tried) => tried !== pos), pos] });
  };

  // --- What the ten cars show --------------------------------------------------
  // During `count`, highlight cars 1..10 in sequence
  const countStep = now === "count" ? POSITIONS.filter((pos) => at("count") >= countAt(pos)).length : 0;
  // During `oopsFour`, briefly show wrong tickets on 1..firstTarget, then only on firstTarget
  const oopsWrong = now === "oopsFour" && !calm && at("oopsFour") < 3.3;
  const oopsOnlyOne = now === "oopsFour" && (calm || at("oopsFour") >= 3.3);
  /** Cars are bigger where the line has more room. */
  const gap = X(carX(2)) - X(carX(1));
  const scale = Math.min(1.45, gap / 35);

  // Ali pose & bounce
  const celebrate = hop("gotFirst", 2) + hop("gotSecond", 2) + hop("gotMystery", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt = now === "oopsFour" ? at("oopsFour") : now === "mystery" ? at("mystery") : -1;

  // SkyBoard position
  const boardX = X(146);
  const boardY = 34;

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.day} X={X} sky={<DaySky view={view} wall={wall} sun={44} />}>
      <Harbor view={view} X={X} wall={wall} calm={calm} frontLabel={t("movie.ferryLine.front")} />
      {now === "bye" ? <BoardingCars view={view} X={X} e={at("bye")} calm={calm} scale={scale} badge={(pos) => ordinalBadge(locale, pos)} /> : null}

      {/* Ali on the quay, above the front of the line */}
      <g transform={`translate(${X(98)}, ${291 - celebrate}) scale(0.84)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} outdoor />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {(now === "oopsFour" || now === "recap") && (
        <CardinalVsOrdinalCard
          x={boardX}
          y={boardY}
          target={firstTarget}
          groupLabel={t("movie.ferryLine.groupCount", { count: firstTarget })}
          ordinalLabel={t("movie.ferryLine.singleOrdinal", { ordinal: ordinalBadge(locale, firstTarget) })}
          alpha={show(since(now, 0, 0.4))}
        />
      )}

      {now === "count" && (
        <SkyBoard x={boardX} y={boardY} w={236} h={82} alpha={show(since("count", 0, 0.4))}>
          <BigText x={boardX + 118} y={boardY + 32} size={15} color="#FDE68A">
            {t("movie.ferryLine.countOrderTitle")}
          </BigText>
          <text x={boardX + 118} y={boardY + 60} textAnchor="middle" fontSize={13} fontWeight="800" fill="#E0E7FF">
            {`${ordinalBadge(locale, 1)} → ${ordinalBadge(locale, 2)} → ${ordinalBadge(locale, 3)} → … → ${ordinalBadge(locale, 10)}`}
          </text>
        </SkyBoard>
      )}

      {now === "gotMystery" && (
        <SkyBoard x={boardX} y={boardY} w={236} h={84} alpha={show(since("gotMystery", 0, 0.4))}>
          <BigText x={boardX + 118} y={boardY + 34} size={18} color="#86EFAC">
            {ordinalBadge(locale, mysteryTarget)}
          </BigText>
          <text x={boardX + 118} y={boardY + 62} textAnchor="middle" fontSize={11.5} fontWeight="800" fill="#E0E7FF">
            {t("movie.ferryLine.lineSummary", {
              front: mysteryTarget - 1,
              behind: 10 - mysteryTarget,
            })}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <RealOrdinalsBoard
          x={boardX - 6}
          y={boardY}
          first={ordinalBadge(locale, 1)}
          second={ordinalBadge(locale, 2)}
          third={ordinalBadge(locale, 3)}
          podiumLabel={t("movie.ferryLine.podium")}
          lineLabel={t("movie.ferryLine.line")}
          alpha={show(since("real", 0, 0.4))}
        />
      )}

      {/* Ten cars from 1st (front, left) to 10th */}
      {now === "bye" ? null : POSITIONS.map((pos) => (
        <WaitingCar
          key={pos}
          pos={pos}
          x={X(carX(pos))}
          scale={scale}
          badge={ordinalBadge(locale, pos)}
          wall={wall}
          calm={calm}
          badgeHidden={turn === "mystery"}
          highlighted={
            pos === countStep ||
            (turn !== "mystery" && pos === wrong.at(-1)) ||
            (now === "gotMystery" && pos === mysteryTarget)
          }
          ticket={((after("gotFirst") && !after("mystery")) || oopsOnlyOne) && pos === firstTarget}
          wrongTicket={oopsWrong && pos <= firstTarget}
          flag={now === "gotSecond" && pos === secondTarget}
          gull={after("mystery") && !after("recap") && pos === mysteryTarget}
        />
      ))}

      {turn && <PictureTap view={view} onTap={() => react(t(turn === "mystery" ? "movie.tapYellow" : "movie.ferryLine.tapCar"))} />}
      {/* The learner can tap the cars too. The buttons below do the same and are bigger. */}
      {(turn === "flagFirst" || turn === "findSecond") &&
        POSITIONS.map((pos) => (
          <rect
            key={pos}
            x={X(carX(pos)) - gap / 2}
            y={LINE_Y - 38 * scale}
            width={gap}
            height={84 * scale}
            fill="transparent"
            className="cursor-pointer"
            data-testid={`tap-car-${pos}`}
            aria-hidden="true"
            onClick={() => pick(pos)}
          />
        ))}

      {/* Celebrations */}
      {!calm && <Confetti e={at("gotFirst")} x={X(carX(firstTarget))} y={LINE_Y - 70} />}
      {!calm && <Confetti e={at("gotSecond")} x={X(carX(secondTarget))} y={LINE_Y - 70} />}
      {!calm && <Confetti e={at("gotMystery")} x={X(carX(mysteryTarget))} y={LINE_Y - 70} />}

      {/* Portal buttons below subtitles */}
      {turn &&
        controls &&
        createPortal(
          <>
            <TapHere />
            <NumberButtons options={options} wrong={wrong} onAnswer={pick} label={(pos) => ordinalBadge(locale, pos)} />
          </>,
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
    poster: { cue: "gotFirst", at: 1.5 },
    ambience: "harbor",
  };
};

export const FERRY_LINE_MOVIE: LessonMovie = {
  ...makeMovie(LINE_NUMBERS[0]!, false),
  replays: LINE_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
