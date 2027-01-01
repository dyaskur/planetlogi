import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { easeInOut, type MovieCue } from "./timeline";
import { BOX_Y, BoxBench, PartWholeBarCard, PartWholeBox, SkyBoard } from "./hiddenStarsArt";

type Numbers = {
  /** Box 1: whole, visible part, hidden part (firstOptions includes shown as misconception and whole as trap). */
  whole: number;
  shown: number;
  hidden: number;
  firstOptions: readonly [number, number, number];
  /** Box 2: guided subtraction practice. */
  secondWhole: number;
  secondShown: number;
  secondHidden: number;
  secondOptions: readonly [number, number, number];
  /** Box 3: independent missing-part challenge. */
  thirdWhole: number;
  thirdShown: number;
  thirdHidden: number;
  thirdOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Position of the right button varies across replays. */
export const BOX_NUMBERS: readonly Numbers[] = [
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

const buildCues = (
  { whole, shown, hidden, secondWhole, secondShown, secondHidden, thirdWhole, thirdShown, thirdHidden }: Numbers,
  again: boolean
): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! Our part-whole star box has a new set of hidden stars!",
          id: "Halo lagi, ini Ali! Kotak bagian-keseluruhan kita punya bintang tersembunyi yang baru!",
        }
      : {
          en: "Hi, it's Ali! This part-whole star box holds our rocket's stars — and a sliding lid just covered one side!",
          id: "Halo, ini Ali! Kotak bagian-keseluruhan ini menyimpan bintang roket kita — dan penutup geser baru saja menutupi satu sisinya!",
        },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "cover",
    say: {
      en: `The box holds ${word("en", whole)} stars in all. Only ${word("en", shown)} stars show on the open side — the rest are hidden under the lid!`,
      id: `Kotak ini berisi ${word("id", whole)} bintang semuanya. Hanya ${word("id", shown)} bintang yang terlihat di sisi terbuka — sisanya tersembunyi di bawah tutup!`,
    },
    min: 6.2,
    sfx: [{ at: 0.4, kind: "thud" }],
  },
  {
    id: "barMethod",
    say: {
      en: `Careful — ${word("en", shown)} is the part we already see, not the hidden part! Subtract the shown part from the whole: ${whole} minus ${shown}.`,
      id: `Hati-hati — ${word("id", shown)} adalah bagian yang sudah terlihat, bukan bagian yang tersembunyi! Kurangi keseluruhan dengan bagian yang terlihat: ${whole} kurang ${shown}.`,
    },
    min: 6.6,
    sfx: [{ at: 0.3, kind: "idea" }, { at: 3.0, kind: "pop", step: 2 }],
  },
  {
    id: "guessFirst",
    turn: true,
    say: {
      en: `Your turn! The whole box has ${word("en", whole)} stars and ${word("en", shown)} are shown. How many stars are hidden under the lid?`,
      id: `Giliranmu! Seluruh kotak berisi ${word("id", whole)} bintang dan ${word("id", shown)} terlihat. Berapa bintang yang tersembunyi di bawah tutup?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "revealFirst",
    say: {
      en: `Let's slide open the lid — ${word("en", hidden)} hidden stars! ${whole} minus ${shown} equals ${hidden}, and ${shown} plus ${hidden} equals ${whole}!`,
      id: `Ayo buka tutupnya — ${word("id", hidden)} bintang tersembunyi! ${whole} kurang ${shown} sama dengan ${hidden}, dan ${shown} tambah ${hidden} sama dengan ${whole}!`,
    },
    min: 6.2,
    sfx: [{ at: 0.05, kind: "tada" }, { at: 0.5, kind: "whoosh" }],
  },
  {
    id: "secondIntro",
    say: {
      en: `Ready for the next box? This one holds ${word("en", secondWhole)} stars in all, and ${word("en", secondShown)} are showing.`,
      id: `Siap untuk kotak berikutnya? Kotak ini berisi ${word("id", secondWhole)} bintang semuanya, dan ${word("id", secondShown)} terlihat.`,
    },
    min: 5.2,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "guessSecond",
    turn: true,
    say: {
      en: `Find the missing part! The whole is ${word("en", secondWhole)} and one part is ${word("en", secondShown)}. How many are hidden?`,
      id: `Cari bagian yang hilang! Keseluruhannya ${word("id", secondWhole)} dan satu bagiannya ${word("id", secondShown)}. Berapa yang tersembunyi?`,
    },
  },
  {
    id: "revealSecond",
    say: {
      en: `Yes, ${word("en", secondHidden)}! ${secondWhole} minus ${secondShown} equals ${secondHidden} hidden stars!`,
      id: `Benar, ${word("id", secondHidden)}! ${secondWhole} kurang ${secondShown} sama dengan ${secondHidden} bintang tersembunyi!`,
    },
    min: 5.0,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "guessThird",
    turn: true,
    say: {
      en: `Last box — all yours! ${Word("en", thirdWhole)} stars in all, ${word("en", thirdShown)} shown. What is the missing part?`,
      id: `Kotak terakhir — tugasmu sendiri! ${Word("id", thirdWhole)} bintang semuanya, ${word("id", thirdShown)} terlihat. Berapa bagian yang hilang?`,
    },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "revealThird",
    say: {
      en: `Spot on — ${word("en", thirdHidden)} hidden stars! ${thirdWhole} minus ${thirdShown} equals ${thirdHidden}!`,
      id: `Tepat sekali — ${word("id", thirdHidden)} bintang tersembunyi! ${thirdWhole} kurang ${thirdShown} sama dengan ${thirdHidden}!`,
    },
    min: 5.0,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "recap",
    say: {
      en: "Remember the golden rule: to find a missing part, subtract the known part from the whole!",
      id: "Ingat aturan emasnya: untuk mencari bagian yang hilang, kurangi keseluruhan dengan bagian yang diketahui!",
    },
    min: 6.0,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "You use this every day: if a crayon box holds eight crayons and three are on your desk, five are still inside the box!",
      id: "Kamu memakainya setiap hari: jika kotak berisi delapan krayon dan tiga ada di mejamu, lima masih ada di dalam kotak!",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
  },
  {
    id: "bye",
    say: {
      en: "You can find any missing part within ten now! Try some more on your own. Bye!",
      id: "Sekarang kamu bisa mencari bagian yang hilang sampai sepuluh! Coba lagi sendiri, ya. Dadah!",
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
    boxWhole: number,
    boxShown: number,
    boxHidden: number
  ) => {
    if (value === boxHidden) {
      solve();
      return;
    }
    const hint =
      value === boxShown
        ? t("movie.hiddenStars.shownMistake", { shown: boxShown, whole: boxWhole })
        : value === boxWhole
          ? t("movie.hiddenStars.wholeMistake", { whole: boxWhole, shown: boxShown })
          : t("movie.hiddenStars.subtractHint", { whole: boxWhole, shown: boxShown });
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value],
      pickedShown: value === boxShown,
    });
  };

  // Determine which box is currently displayed
  const onReal = now === "real";
  const onThird = after("guessThird") && !after("recap");
  const onSecond = after("secondIntro") && !after("guessThird");
  const boxWhole = onReal ? 8 : onThird ? thirdWhole : onSecond ? secondWhole : whole;
  const boxShown = onReal ? 3 : onThird ? thirdShown : onSecond ? secondShown : shown;
  const boxHidden = onReal ? 5 : onThird ? thirdHidden : onSecond ? secondHidden : hidden;

  // Lid open progress (0 = closed, 1 = open; instant in calm mode)
  const revealCue = onThird ? "revealThird" : onSecond ? "revealSecond" : "revealFirst";
  const isRevealed = after(revealCue) || after("recap");
  const lidOpen = isRevealed ? (calm ? 1 : easeInOut(since(revealCue, 0, 0.8))) : 0;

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
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 358, y: 42, scale: 0.68 }}>
      {/* Bench */}
      <BoxBench view={view} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(64)}, ${334 - celebrate}) scale(0.92)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {showBarCard && (
        <PartWholeBarCard
          x={boardX}
          y={boardY}
          whole={boxWhole}
          shown={boxShown}
          hidden={boxHidden}
          revealed={isRevealed}
          alpha={show(since("barMethod", 0, 0.4))}
        />
      )}

      {now === "recap" && (
        <SkyBoard x={boardX - 8} y={boardY} w={244} h={108} alpha={show(since("recap", 0, 0.4))}>
          <BigText x={boardX + 114} y={boardY + 30} size={13.5} color="#FDE68A">
            {t("movie.hiddenStars.recapTitle")}
          </BigText>
          <text x={boardX + 114} y={boardY + 60} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#86EFAC">
            {t("movie.hiddenStars.recapFormula")}
          </text>
          <text x={boardX + 114} y={boardY + 86} textAnchor="middle" fontSize="13" fontWeight="700" fill="#C4B5FD">
            {`${whole} − ${shown} = ${hidden}`}
          </text>
        </SkyBoard>
      )}

      {now === "real" && (
        <SkyBoard x={boardX} y={boardY} w={228} h={108} alpha={show(since("real", 0, 0.4))}>
          <BigText x={boardX + 114} y={boardY + 32} size={14} color="#FDE68A">
            {t("movie.hiddenStars.realTitle")}
          </BigText>
          <text x={boardX + 114} y={boardY + 62} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {t("movie.hiddenStars.realLine1")}
          </text>
          <text x={boardX + 114} y={boardY + 86} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#86EFAC">
            {t("movie.hiddenStars.realLine2")}
          </text>
        </SkyBoard>
      )}

      {/* The Part-Whole Star Box */}
      <PartWholeBox
        x={X(258)}
        y={BOX_Y}
        whole={boxWhole}
        shown={boxShown}
        hidden={boxHidden}
        lidOpen={lidOpen}
        wholeLabel={t("movie.hiddenStars.whole")}
        highlightShown={highlightShown}
      />

      {/* Celebrations */}
      {!calm && <Confetti e={at("revealFirst")} x={X(258)} y={BOX_Y - 120} />}
      {!calm && <Confetti e={at("revealSecond")} x={X(258)} y={BOX_Y - 120} />}
      {!calm && <Confetti e={at("revealThird")} x={X(258)} y={BOX_Y - 120} />}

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
  };
};

export const HIDDEN_STARS_MOVIE: LessonMovie = {
  ...makeMovie(BOX_NUMBERS[0]!, false),
  replays: BOX_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
