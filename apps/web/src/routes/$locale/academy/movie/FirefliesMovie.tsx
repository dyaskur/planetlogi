import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { BUSH_X, CrayonCard, HidingBush, NightGarden, OPEN_X, OpenFireflies, PartWholeBarCard } from "./firefliesArt";
import { NightSky } from "./outdoorArt";
import { SkyBoard } from "./starTrayArt";
import { easeInOut, type MovieCue } from "./timeline";

type Numbers = {
  /** Game 1: whole, visible part, hidden part (firstOptions includes shown as misconception and whole as trap). */
  whole: number;
  shown: number;
  hidden: number;
  firstOptions: readonly [number, number, number];
  /** Game 2: guided subtraction practice. */
  secondWhole: number;
  secondShown: number;
  secondHidden: number;
  secondOptions: readonly [number, number, number];
  /** Game 3: independent missing-part challenge. */
  thirdWhole: number;
  thirdShown: number;
  thirdHidden: number;
  thirdOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Position of the right button varies across replays. */
export const FIREFLY_NUMBERS: readonly Numbers[] = [
  {
    whole: 9,
    shown: 5,
    hidden: 4,
    firstOptions: [5, 4, 9],
    secondWhole: 8,
    secondShown: 3,
    secondHidden: 5,
    secondOptions: [3, 6, 5],
    thirdWhole: 7,
    thirdShown: 2,
    thirdHidden: 5,
    thirdOptions: [2, 5, 4],
  },
  {
    whole: 8,
    shown: 5,
    hidden: 3,
    firstOptions: [3, 5, 8],
    secondWhole: 10,
    secondShown: 4,
    secondHidden: 6,
    secondOptions: [6, 4, 5],
    thirdWhole: 6,
    thirdShown: 4,
    thirdHidden: 2,
    thirdOptions: [4, 3, 2],
  },
  {
    whole: 7,
    shown: 3,
    hidden: 4,
    firstOptions: [3, 7, 4],
    secondWhole: 9,
    secondShown: 6,
    secondHidden: 3,
    secondOptions: [6, 3, 4],
    thirdWhole: 10,
    thirdShown: 7,
    thirdHidden: 3,
    thirdOptions: [3, 7, 4],
  },
];

/** Seconds after the start of a cue when some fireflies go behind the bush. */
const HIDE_AT = 2.4;
/** The same, at the end of the second game. */
const HIDE_AGAIN_AT = 3.4;

const buildCues = (
  { whole, shown, hidden, secondWhole, secondShown, secondHidden, thirdWhole, thirdShown, thirdHidden }: Numbers,
  again: boolean
): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! The fireflies are back in Grandpa's garden. They want to play hide and seek again!",
          id: "Halo lagi, ini Ali! Kunang-kunangnya datang lagi ke kebun Kakek. Mereka mau main petak umpet lagi!",
        }
      : {
          en: "Hi, it's Ali! It is night in Grandpa's garden. Look, fireflies! We don't catch them, we just enjoy their light.",
          id: "Halo, ini Ali! Sudah malam di kebun Kakek. Lihat, ada kunang-kunang! Kita tidak menangkapnya, cukup melihat cahayanya.",
        },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "cover",
    say: {
      en: `I counted ${word("en", whole)} fireflies in all. Then some of them hid behind the bush! Now we see only ${word("en", shown)}.`,
      id: `Aku sudah menghitung: semuanya ada ${word("id", whole)} kunang-kunang. Lalu sebagian bersembunyi di balik semak! Sekarang yang terlihat hanya ${word("id", shown)}.`,
    },
    min: 6.2,
    sfx: [{ at: HIDE_AT, kind: "whoosh" }],
  },
  {
    id: "barMethod",
    say: {
      en: `Careful! ${Word("en", shown)} is the part we see, not the part that hides. Take the part we see away from the whole: ${whole} minus ${shown}.`,
      id: `Hati-hati! ${Word("id", shown)} adalah bagian yang terlihat, bukan yang bersembunyi. Kurangi keseluruhan dengan bagian yang terlihat: ${whole} kurang ${shown}.`,
    },
    min: 6.6,
    sfx: [{ at: 0.3, kind: "idea" }, { at: 3.0, kind: "pop", step: 2 }],
  },
  {
    id: "guessFirst",
    turn: true,
    say: {
      en: `Your turn! There are ${word("en", whole)} fireflies in all, and we see ${word("en", shown)}. How many are behind the bush?`,
      id: `Giliranmu! Semuanya ada ${word("id", whole)} kunang-kunang, dan yang terlihat ${word("id", shown)}. Berapa yang ada di balik semak?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "revealFirst",
    say: {
      en: `Here they come: ${word("en", hidden)} fireflies were hiding! ${whole} minus ${shown} equals ${hidden}, and ${shown} plus ${hidden} equals ${whole}!`,
      id: `Itu dia! Ada ${word("id", hidden)} kunang-kunang yang bersembunyi. ${whole} kurang ${shown} sama dengan ${hidden}, dan ${shown} tambah ${hidden} sama dengan ${whole}!`,
    },
    min: 6.2,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 0.5, kind: "whoosh" }],
  },
  {
    id: "secondIntro",
    say: {
      en: `They play again! Now there are ${word("en", secondWhole)} fireflies in all. Some hide, and we see ${word("en", secondShown)}.`,
      id: `Mereka main lagi! Sekarang semuanya ada ${word("id", secondWhole)} kunang-kunang. Sebagian bersembunyi, dan yang terlihat ${word("id", secondShown)}.`,
    },
    min: 5.2,
    sfx: [{ at: HIDE_AT, kind: "whoosh" }],
  },
  {
    id: "guessSecond",
    turn: true,
    say: {
      en: `Find the missing part! The whole is ${word("en", secondWhole)}, and one part is ${word("en", secondShown)}. How many are hiding?`,
      id: `Cari bagian yang hilang! Keseluruhannya ${word("id", secondWhole)}, dan satu bagiannya ${word("id", secondShown)}. Berapa yang bersembunyi?`,
    },
  },
  {
    id: "revealSecond",
    say: {
      en: `Yes, ${word("en", secondHidden)}! ${secondWhole} minus ${secondShown} equals ${secondHidden}, so ${word("en", secondHidden)} fireflies were hiding!`,
      id: `Benar, ${word("id", secondHidden)}! ${secondWhole} kurang ${secondShown} sama dengan ${secondHidden}, jadi ${word("id", secondHidden)} kunang-kunang bersembunyi!`,
    },
    min: 5.0,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "guessThird",
    turn: true,
    say: {
      en: `Last one, all yours! There are ${word("en", thirdWhole)} fireflies in all, and we see ${word("en", thirdShown)}. What is the missing part?`,
      id: `Yang terakhir, kamu sendiri! Semuanya ada ${word("id", thirdWhole)} kunang-kunang, dan yang terlihat ${word("id", thirdShown)}. Berapa bagian yang hilang?`,
    },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "revealThird",
    say: {
      en: `Spot on, ${word("en", thirdHidden)}! ${thirdWhole} minus ${thirdShown} equals ${thirdHidden}!`,
      id: `Tepat sekali, ${word("id", thirdHidden)}! ${thirdWhole} kurang ${thirdShown} sama dengan ${thirdHidden}!`,
    },
    min: 5.0,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "recap",
    say: {
      en: "Remember: to find a missing part, take the part you know away from the whole!",
      id: "Ingat ya: untuk mencari bagian yang hilang, kurangi keseluruhan dengan bagian yang kamu tahu!",
    },
    min: 6.0,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "You can use this at home: a box holds eight crayons, and three are on your desk. So five are still in the box!",
      id: "Kamu bisa memakainya di rumah: satu kotak berisi delapan krayon, dan tiga ada di mejamu. Jadi, lima masih ada di dalam kotak!",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
  },
  {
    id: "bye",
    say: {
      en: "Now you can find any missing part up to ten! It is late, so the fireflies rest, and we do too. Bye!",
      id: "Sekarang kamu bisa mencari bagian yang hilang sampai sepuluh! Sudah malam, kunang-kunang beristirahat, kita juga. Dadah!",
    },
    min: 5.0,
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const LOOK_RIGHT = { x: 1, y: 0.3 };
const LOOK_UP = { x: 0.6, y: -0.7 };

const POSES: Record<string, AliPose> = {
  cover: { left: 120, right: 120, mood: "puzzled", look: LOOK_RIGHT },
  barMethod: { right: 140, look: LOOK_UP },
  guessFirst: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  revealFirst: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  secondIntro: { right: 135, look: LOOK_RIGHT },
  guessSecond: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  revealSecond: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  guessThird: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  revealThird: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[]; pickedShown?: boolean };
const NO_TRIES: Tries = { wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Three accessible number buttons in a single row (all >= 48x48 px). */
function ThreeChoices({
  options,
  wrong,
  onPick,
}: {
  options: readonly number[];
  wrong: number[];
  onPick: (value: number) => void;
}) {
  return (
    <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 px-3 pb-3 short:pb-2">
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
  const [firstState, setFirstState] = useState(NO_TRIES);
  const [secondState, setSecondState] = useState(NO_TRIES);
  const [thirdState, setThirdState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const {
    whole,
    shown,
    hidden,
    firstOptions,
    secondWhole,
    secondShown,
    secondHidden,
    secondOptions,
    thirdWhole,
    thirdShown,
    thirdHidden,
    thirdOptions,
  } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = (state: Tries, id: string) => (state.run === runs[id] ? state : NO_TRIES);
  const firstTries = mine(firstState, "guessFirst");
  const secondTries = mine(secondState, "guessSecond");
  const thirdTries = mine(thirdState, "guessThird");

  const checkPick = (
    id: string,
    tries: Tries,
    set: (next: Tries) => void,
    value: number,
    gameWhole: number,
    gameShown: number,
    gameHidden: number
  ) => {
    if (value === gameHidden) {
      solve();
      return;
    }
    const hint =
      value === gameShown
        ? t("movie.fireflies.shownMistake", { shown: gameShown, whole: gameWhole })
        : value === gameWhole
          ? t("movie.fireflies.wholeMistake", { whole: gameWhole, shown: gameShown })
          : t("movie.fireflies.subtractHint", { whole: gameWhole, shown: gameShown });
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value],
      pickedShown: value === gameShown,
    });
  };

  // Which game the garden shows
  const onThird = after("guessThird") && !after("recap");
  const onSecond = after("secondIntro") && !after("guessThird");
  // From the crayon example to the end, the fireflies show the same numbers as the crayons: 8 - 3 = 5.
  const onReal = after("real");
  const gameWhole = onReal ? 8 : onThird ? thirdWhole : onSecond ? secondWhole : whole;
  const gameShown = onReal ? 3 : onThird ? thirdShown : onSecond ? secondShown : shown;
  const gameHidden = onReal ? 5 : onThird ? thirdHidden : onSecond ? secondHidden : hidden;

  const revealCue = onThird ? "revealThird" : onSecond ? "revealSecond" : "revealFirst";
  const isRevealed = after(revealCue) || after("recap");
  /** 0 → 1 while firefly `i` flies, from `delay` seconds after the start of a cue. */
  const fly = (i: number, id: string, delay: number) => (calm ? Number(at(id) >= delay) : easeInOut(since(id, delay + i * 0.1, 0.8)));
  /** How far firefly `i` is out of the bush, from 0 to 1. */
  const out = (i: number) => {
    if (onThird) return isRevealed ? fly(i, "revealThird", 0) : 0;
    // After the second game they go back behind the bush, so the third one starts with the question.
    if (onSecond) return isRevealed ? fly(i, "revealSecond", 0) - fly(i, "revealSecond", HIDE_AGAIN_AT) : 1 - fly(i, "secondIntro", HIDE_AT);
    return isRevealed ? fly(i, "revealFirst", 0) : 1 - fly(i, "cover", HIDE_AT);
  };

  const highlightShown =
    (turn === "guessFirst" && Boolean(firstTries.pickedShown)) ||
    (turn === "guessSecond" && Boolean(secondTries.pickedShown)) ||
    (turn === "guessThird" && Boolean(thirdTries.pickedShown));

  // Ali pose & celebration
  const celebrate = hop("revealFirst", 2) + hop("revealSecond", 2) + hop("revealThird", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt =
    now === "cover"
      ? at("cover")
      : now === "guessFirst"
        ? at("guessFirst")
        : now === "guessSecond"
          ? at("guessSecond")
          : now === "guessThird"
            ? at("guessThird")
            : -1;

  const boardX = X(148);
  const boardY = 26;
  const showBarCard = after("barMethod") && !after("recap");

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.night} X={X} sky={<NightSky view={view} wall={wall} />}>
      <NightGarden view={view} X={X} sign={`${t("movie.fireflies.whole")}: ${gameWhole}`} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(64)}, ${334 - celebrate}) scale(0.92)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} outdoor="night" />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {showBarCard && (
        <PartWholeBarCard
          x={boardX}
          y={boardY}
          whole={gameWhole}
          shown={gameShown}
          hidden={gameHidden}
          revealed={isRevealed}
          alpha={show(since("barMethod", 0, 0.4))}
        />
      )}

      {now === "recap" && (
        <SkyBoard x={boardX - 8} y={boardY} w={244} h={108} alpha={show(since("recap", 0, 0.4))}>
          <BigText x={boardX + 114} y={boardY + 30} size={13.5} color="#FDE68A">
            {t("movie.fireflies.recapTitle")}
          </BigText>
          <text x={boardX + 114} y={boardY + 60} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#86EFAC">
            {t("movie.fireflies.recapFormula")}
          </text>
          <text x={boardX + 114} y={boardY + 86} textAnchor="middle" fontSize="13" fontWeight="700" fill="#C4B5FD">
            {`${whole} − ${shown} = ${hidden}`}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <CrayonCard x={boardX} y={boardY} title={t("movie.fireflies.realTitle")} line={t("movie.fireflies.realLine")} alpha={show(since("real", 0, 0.4))} />
      )}

      <OpenFireflies x={X(OPEN_X)} count={gameShown} wall={wall} calm={calm} marked={highlightShown} />
      <HidingBush x={X(BUSH_X)} count={gameHidden} out={out} found={isRevealed} wall={wall} calm={calm} />

      {/* Celebrations */}
      {!calm && <Confetti e={at("revealFirst")} x={X(BUSH_X)} y={236} />}
      {!calm && <Confetti e={at("revealSecond")} x={X(BUSH_X)} y={236} />}
      {!calm && <Confetti e={at("revealThird")} x={X(BUSH_X)} y={236} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "guessFirst" &&
        controls &&
        createPortal(
          <ThreeChoices
            options={firstOptions}
            wrong={firstTries.wrong}
            onPick={(v) => checkPick("guessFirst", firstTries, setFirstState, v, whole, shown, hidden)}
          />,
          controls
        )}

      {turn === "guessSecond" &&
        controls &&
        createPortal(
          <ThreeChoices
            options={secondOptions}
            wrong={secondTries.wrong}
            onPick={(v) => checkPick("guessSecond", secondTries, setSecondState, v, secondWhole, secondShown, secondHidden)}
          />,
          controls
        )}

      {turn === "guessThird" &&
        controls &&
        createPortal(
          <ThreeChoices
            options={thirdOptions}
            wrong={thirdTries.wrong}
            onPick={(v) => checkPick("guessThird", thirdTries, setThirdState, v, thirdWhole, thirdShown, thirdHidden)}
          />,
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
    poster: { cue: "revealFirst", at: 1.5 },
    ambience: "crickets",
  };
};

export const FIREFLIES_MOVIE: LessonMovie = {
  ...makeMovie(FIREFLY_NUMBERS[0]!, false),
  replays: FIREFLY_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
