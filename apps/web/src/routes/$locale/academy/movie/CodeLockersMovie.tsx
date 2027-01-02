import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { Ali, type AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import type { MovieCue } from "./timeline";
import {
  CodeLocker,
  GiantKey,
  NumberWordChart,
  PodShelf,
  SHELF_Y,
  SixVsSevenCard,
  SkyBoard,
} from "./codeLockersArt";

type Numbers = {
  /** Locker 1 target numeral (word shown on door, learner picks numeral key). */
  first: number;
  /** Classic 6/7 mix-up distractor for Locker 1. */
  firstMixup: number;
  /** Three numeral key choices for Locker 1. */
  firstOptions: readonly [number, number, number];
  /** Locker 2 target numeral. */
  second: number;
  /** Three numeral key choices for Locker 2. */
  secondOptions: readonly [number, number, number];
  /** Reverse challenge target numeral (numeral shown on giant key, learner picks word). */
  wordTarget: number;
  /** Three word choices for Challenge 3. */
  wordOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Position of the right button varies across replays. */
export const LOCKER_NUMBERS: readonly Numbers[] = [
  {
    first: 6,
    firstMixup: 7,
    firstOptions: [7, 6, 4],
    second: 7,
    secondOptions: [6, 8, 7],
    wordTarget: 3,
    wordOptions: [5, 3, 8],
  },
  {
    first: 7,
    firstMixup: 6,
    firstOptions: [7, 6, 9],
    second: 4,
    secondOptions: [4, 5, 6],
    wordTarget: 8,
    wordOptions: [8, 6, 9],
  },
  {
    first: 6,
    firstMixup: 7,
    firstOptions: [2, 7, 6],
    second: 9,
    secondOptions: [8, 9, 10],
    wordTarget: 5,
    wordOptions: [4, 7, 5],
  },
];

const buildCues = ({ first, second, wordTarget }: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! The pod lockers have fresh word labels — let's match our keys!",
          id: "Assalamualaikum, ini Ali lagi! Loker kapsul punya label kata baru — ayo cocokkan kuncinya!",
        }
      : {
          en: "Hi, it's Ali! Inside our Terra Pebble pod, the lockers have number words on them, and my keys have numerals!",
          id: "Assalamualaikum, ini Ali! Di dalam kapsul Planet Kerikil, loker-loker ini bertuliskan kata bilangan, sedangkan kunciku bertuliskan angka!",
        },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "labels",
    say: {
      en: "Every number from zero to ten has a numeral and a matching word — and both stand for the exact same number of dots inside!",
      id: "Setiap bilangan dari nol sampai sepuluh punya angka dan kata bilangan — keduanya menunjukkan jumlah titik yang sama persis!",
    },
    min: 6.4,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "mixup",
    say: {
      en: "Watch out for six and seven! They both start with the letter S, so people mix them up. Six is 6 dots, and seven is 7 dots — one more!",
      id: "Hati-hati dengan enam dan tujuh! Keduanya bersebelahan dan sering tertukar. Enam itu 6 titik, sedangkan tujuh itu 7 titik — satu lebih banyak!",
    },
    min: 7.4,
    sfx: [{ at: 0.4, kind: "oops" }, { at: 3.2, kind: "pop", step: 2 }],
  },
  {
    id: "matchFirst",
    turn: true,
    say: {
      en: `Your turn! This locker says "${word("en", first)}". Which numeral key unlocks it?`,
      id: `Giliranmu! Loker ini bertuliskan "${word("id", first)}". Kunci angka berapa yang membukanya?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "openFirst",
    say: {
      en: `Click! Count the dots inside: ${word("en", first)} glowing dots! Numeral ${first} matches the word "${word("en", first)}".`,
      id: `Klik! Hitung titik di dalamnya: ${word("id", first)} titik bercahaya! Angka ${first} cocok dengan kata "${word("id", first)}".`,
    },
    min: 6.4,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "matchSecond",
    turn: true,
    say: {
      en: `Now unlock the next locker! It says "${word("en", second)}". Pick the matching numeral key!`,
      id: `Sekarang buka loker berikutnya! Tulisannya "${word("id", second)}". Pilih kunci angka yang cocok!`,
    },
  },
  {
    id: "openSecond",
    say: {
      en: `Awesome! ${Word("en", second)} dots inside — numeral ${second} matches "${word("en", second)}"!`,
      id: `Hebat! Ada ${word("id", second)} titik di dalamnya — angka ${second} cocok dengan "${word("id", second)}"!`,
    },
    min: 5.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "flipIntro",
    say: {
      en: "Now let's flip the puzzle around! This time you see the numeral on the key first, and you pick the matching word.",
      id: "Sekarang kita balik tantangannya! Kali ini kamu melihat angka di kuncinya dulu, lalu pilih kata bilangan yang cocok.",
    },
    min: 6.2,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "matchWord",
    turn: true,
    say: {
      en: `Now flip it! Here is key ${wordTarget}. Which number word matches the numeral ${wordTarget}?`,
      id: `Sekarang kita balik! Ini kunci angka ${wordTarget}. Kata bilangan manakah yang cocok dengan angka ${wordTarget}?`,
    },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "openWord",
    say: {
      en: `Yes! "${Word("en", wordTarget)}" matches numeral ${wordTarget} — and look, ${word("en", wordTarget)} glowing dots inside!`,
      id: `Benar! "${Word("id", wordTarget)}" cocok dengan angka ${wordTarget} — lihat, ada ${word("id", wordTarget)} titik bercahaya di dalamnya!`,
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "recap",
    say: {
      en: "Here is the whole code chart from zero to ten! Read the numeral aloud, then match its word.",
      id: "Ini daftar kode lengkap dari nol sampai sepuluh! Ucapkan angkanya perlahan, lalu cocokkan dengan kata bilangannya.",
    },
    min: 6.8,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "You see number words everywhere — in storybooks, on game tickets, and on birthday cards!",
      id: "Kamu melihat kata bilangan di mana-mana — di buku cerita, tiket permainan, dan kartu ulang tahun!",
    },
    min: 5.8,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.2, kind: "pop", step: 2 }],
  },
  {
    id: "bye",
    say: {
      en: "All pod lockers unlocked! Now try matching numerals and number words by yourself. Bye!",
      id: "Semua loker kapsul sudah terbuka! Sekarang coba cocokkan angka dan kata bilangan sendiri, ya. Dadah!",
    },
    min: 4.6,
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const LOOK_RIGHT = { x: 1, y: 0.3 };
const LOOK_DOWN = { x: 0.3, y: 1 };
const LOOK_UP = { x: 0.6, y: -0.7 };

const POSES: Record<string, AliPose> = {
  labels: { right: 135, look: LOOK_UP },
  mixup: { left: 120, right: 120, mood: "puzzled", look: LOOK_UP },
  matchFirst: { right: 125, look: LOOK_RIGHT },
  openFirst: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  matchSecond: { right: 125, look: LOOK_RIGHT },
  openSecond: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  matchWord: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  openWord: { left: 150, right: 150, mood: "wow", look: LOOK_DOWN },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[]; shookAt?: number };
const NO_TRIES: Tries = { wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Three accessible buttons in a single row (all >= 48x48 px). */
function ChoiceRow({
  items,
  wrong,
  onPick,
  compact = false,
}: {
  items: { value: number; label: string }[];
  wrong: number[];
  onPick: (value: number) => void;
  compact?: boolean;
}) {
  return (
    <div className={`mx-auto grid max-w-lg grid-cols-3 px-3 pb-3 short:pb-2 ${compact ? "gap-1.5 short-wide:gap-1 short-wide:px-2" : "gap-2"}`}>
      <TapHere />
      {items.map(({ value, label }) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onPick(value)}
            className={`min-h-12 min-w-12 rounded-2xl font-extrabold ${FOCUS} ${
              compact ? "px-1 text-base sm:text-lg short-wide:text-sm" : "px-2 text-lg sm:text-xl"
            } ${
              off
                ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4"
                : "bg-[#FDE68A] text-[#111827] hover:bg-white"
            }`}
          >
            {label}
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
  const { t, i18n } = useTranslation("academy");
  const locale: Locale = i18n.language?.startsWith("id") ? "id" : "en";
  const [firstState, setFirstState] = useState(NO_TRIES);
  const [secondState, setSecondState] = useState(NO_TRIES);
  const [wordState, setWordState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { first, firstMixup, firstOptions, second, secondOptions, wordTarget, wordOptions } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = (state: Tries, id: string) => (state.run === runs[id] ? state : NO_TRIES);
  const firstTries = mine(firstState, "matchFirst");
  const secondTries = mine(secondState, "matchSecond");
  const wordTries = mine(wordState, "matchWord");

  const miss = (id: string, tries: Tries, set: (next: Tries) => void, value: number, hint: string) => {
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value],
      shookAt: wall,
    });
  };

  // --- Challenge 1: word -> numeral key (catches 6 vs 7 mix-up) --------------
  const pickFirst = (value: number) => {
    if (value === first) {
      solve();
      return;
    }
    const hint =
      value === firstMixup
        ? t("movie.codeLockers.sixSevenMixup", {
            picked: value,
            pickedWord: word(locale, value),
            targetWord: word(locale, first),
          })
        : t("movie.codeLockers.wrongKey", {
            picked: value,
            pickedWord: word(locale, value),
            targetWord: word(locale, first),
          });
    miss("matchFirst", firstTries, setFirstState, value, hint);
  };

  // --- Challenge 2: second locker word -> numeral key -------------------------
  const pickSecond = (value: number) => {
    if (value === second) {
      solve();
      return;
    }
    const hint = t("movie.codeLockers.wrongKey", {
      picked: value,
      pickedWord: word(locale, value),
      targetWord: word(locale, second),
    });
    miss("matchSecond", secondTries, setSecondState, value, hint);
  };

  // --- Challenge 3: numeral -> word -------------------------------------------
  const pickWord = (value: number) => {
    if (value === wordTarget) {
      solve();
      return;
    }
    const hint = t("movie.codeLockers.wrongWord", {
      pickedWord: Word(locale, value),
      picked: value,
      target: wordTarget,
    });
    miss("matchWord", wordTries, setWordState, value, hint);
  };

  const shakeOffset = (tries: Tries) => {
    if (calm || tries.shookAt === undefined) return 0;
    const elapsed = wall - tries.shookAt;
    if (elapsed < 0 || elapsed > 0.45) return 0;
    return Math.sin(elapsed * 42) * 5 * (1 - elapsed / 0.45);
  };

  // Locker states
  const firstOpen = after("openFirst");
  const secondOpen = after("openSecond");
  const wordOpen = after("openWord");
  const showReverse = after("matchWord") && !after("recap");

  // Ali pose & celebration
  const celebrate = hop("openFirst", 2) + hop("openSecond", 2) + hop("openWord", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt = now === "mixup" ? at("mixup") : now === "matchWord" ? at("matchWord") : -1;

  const boardX = X(138);
  const boardY = 26;
  const chartPairs = Array.from({ length: 11 }, (_, n) => [n, word(locale, n)] as [number, string]);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 358, y: 42, scale: 0.68 }}>
      {/* Pod deck shelf */}
      <PodShelf view={view} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(64)}, ${334 - celebrate}) scale(0.92)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching cards */}
      {now === "mixup" && (
        <SixVsSevenCard
          x={boardX}
          y={boardY}
          sixWord={word(locale, 6)}
          sevenWord={word(locale, 7)}
          alpha={show(since("mixup", 0, 0.4))}
        />
      )}

      {now === "recap" && (
        <NumberWordChart x={boardX - 6} y={boardY - 4} pairs={chartPairs} alpha={show(since("recap", 0, 0.4))} />
      )}

      {now === "real" && (
        <SkyBoard x={boardX} y={boardY} w={236} h={102} alpha={show(since("real", 0, 0.4))}>
          <BigText x={boardX + 118} y={boardY + 32} size={14} color="#FDE68A">
            {t("movie.codeLockers.realTitle")}
          </BigText>
          <text x={boardX + 118} y={boardY + 60} textAnchor="middle" fontSize="13" fontWeight="800" fill="#E0E7FF">
            {t("movie.codeLockers.realLine1")}
          </text>
          <text x={boardX + 118} y={boardY + 82} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#C4B5FD">
            {t("movie.codeLockers.realLine2")}
          </text>
        </SkyBoard>
      )}

      {/* Lockers on the pod shelf */}
      {!showReverse ? (
        <g>
          <CodeLocker
            x={X(194)}
            y={SHELF_Y}
            wordLabel={word(locale, first)}
            numeral={first}
            open={firstOpen}
            active={turn === "matchFirst"}
            shake={turn === "matchFirst" ? shakeOffset(firstTries) : 0}
            testId="locker-1"
          />
          <CodeLocker
            x={X(326)}
            y={SHELF_Y}
            wordLabel={word(locale, second)}
            numeral={second}
            open={secondOpen}
            active={turn === "matchSecond"}
            shake={turn === "matchSecond" ? shakeOffset(secondTries) : 0}
            testId="locker-2"
          />
        </g>
      ) : (
        <g>
          <GiantKey
            x={X(182)}
            y={270}
            numeral={wordTarget}
            promptLabel={t("movie.codeLockers.keyPrompt")}
          />
          <CodeLocker
            x={X(324)}
            y={SHELF_Y}
            wordLabel={wordOpen ? word(locale, wordTarget) : "?"}
            numeral={wordTarget}
            open={wordOpen}
            active={turn === "matchWord"}
            shake={turn === "matchWord" ? shakeOffset(wordTries) : 0}
            testId="locker-3"
          />
        </g>
      )}

      {/* Celebrations */}
      {!calm && <Confetti e={at("openFirst")} x={X(194)} y={SHELF_Y - 120} />}
      {!calm && <Confetti e={at("openSecond")} x={X(326)} y={SHELF_Y - 120} />}
      {!calm && <Confetti e={at("openWord")} x={X(324)} y={SHELF_Y - 120} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "matchFirst" &&
        controls &&
        createPortal(
          <ChoiceRow
            items={firstOptions.map((n) => ({ value: n, label: String(n) }))}
            wrong={firstTries.wrong}
            onPick={pickFirst}
          />,
          controls
        )}

      {turn === "matchSecond" &&
        controls &&
        createPortal(
          <ChoiceRow
            items={secondOptions.map((n) => ({ value: n, label: String(n) }))}
            wrong={secondTries.wrong}
            onPick={pickSecond}
          />,
          controls
        )}

      {turn === "matchWord" &&
        controls &&
        createPortal(
          <ChoiceRow
            compact
            items={wordOptions.map((n) => ({ value: n, label: word(locale, n) }))}
            wrong={wordTries.wrong}
            onPick={pickWord}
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
    poster: { cue: "openFirst", at: 1.5 },
  };
};

export const CODE_LOCKERS_MOVIE: LessonMovie = {
  ...makeMovie(LOCKER_NUMBERS[0]!, false),
  replays: LOCKER_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
