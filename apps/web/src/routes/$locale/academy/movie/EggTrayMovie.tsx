import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Word, word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { EggTray, FarmTable, FarmYard, Nest } from "./eggTrayArt";
import { DaySky } from "./outdoorArt";
import { MakeTenChart, NumberBondCard, SkyBoard, TRAY_Y } from "./starTrayArt";
import { clamp01, type MovieCue } from "./timeline";

type Numbers = {
  /** Eggs already in the first tray with ten holes. */
  have: number;
  /** Missing eggs needed to make 10 (10 - have). */
  need: number;
  /** Three prediction choices for Challenge 1 (always includes 10 as the "add 10 more" misconception). */
  guessOptions: readonly [number, number, number];
  /** Eggs already in the independent challenge tray. */
  aloneHave: number;
  /** Missing eggs needed in the independent challenge (10 - aloneHave). */
  aloneNeed: number;
  /** Three choices for Challenge 3 (always includes 10 as the misconception). */
  aloneOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Position of the right button varies across replays. */
export const TRAY_NUMBERS: readonly Numbers[] = [
  { have: 6, need: 4, guessOptions: [10, 4, 6], aloneHave: 9, aloneNeed: 1, aloneOptions: [2, 10, 1] },
  { have: 7, need: 3, guessOptions: [3, 10, 7], aloneHave: 8, aloneNeed: 2, aloneOptions: [2, 10, 3] },
  { have: 4, need: 6, guessOptions: [10, 5, 6], aloneHave: 5, aloneNeed: 5, aloneOptions: [10, 5, 4] },
];

const buildCues = ({ have, need, aloneHave, aloneNeed }: Numbers, again: boolean): MovieCue[] => [
  {
    id: "hello",
    say: again
      ? {
          en: "Hi again, it's Ali! The hens laid new eggs. We put ten eggs in this tray for our neighbor!",
          id: "Halo lagi, ini Ali! Ayamnya bertelur lagi. Kita isi tempat telur ini dengan sepuluh telur untuk tetangga!",
        }
      : {
          en: "Hi, it's Ali! I am at Grandma's farm. We put ten eggs in this tray for our neighbor!",
          id: "Halo, ini Ali! Aku di peternakan Nenek. Kita isi tempat telur ini dengan sepuluh telur untuk tetangga!",
        },
    sfx: [{ at: 0.2, kind: "pop" }],
  },
  {
    id: "look",
    say: {
      en: `Look! The tray has ten holes, and ${word("en", have)} eggs are already inside. Some holes are still empty!`,
      id: `Lihat! Tempat telur ini punya sepuluh lubang, dan ${word("id", have)} telur sudah ada di dalamnya. Beberapa lubang masih kosong!`,
    },
    min: 5.6,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "oopsTen",
    say: {
      en: `Wait! If we add ten more eggs, some eggs have no hole. They can fall and break! We only need enough to go from ${word("en", have)} to ten.`,
      id: `Tunggu! Kalau kita tambah sepuluh telur lagi, ada telur yang tidak kebagian lubang. Bisa jatuh dan pecah! Kita hanya butuh tambahan dari ${word("id", have)} sampai pas sepuluh.`,
    },
    min: 6.8,
    sfx: [{ at: 0.4, kind: "oops" }, { at: 3.4, kind: "idea" }],
  },
  {
    id: "countOn",
    say: {
      en: `Here is the trick: count on from ${word("en", have)} to ten! Each empty hole needs one more egg.`,
      id: `Ini caranya: hitung maju dari ${word("id", have)} sampai sepuluh! Setiap lubang kosong butuh satu telur lagi.`,
    },
    min: 5.8,
    sfx: [{ at: 0.3, kind: "pop", step: 1 }, { at: 2.2, kind: "pop", step: 3 }],
  },
  {
    id: "guess",
    turn: true,
    say: {
      en: `Before we fill it, take a guess! The tray has ${word("en", have)} eggs. How many more eggs make ten?`,
      id: `Sebelum kita isi, coba tebak! Sudah ada ${word("id", have)} telur. Berapa telur lagi agar menjadi sepuluh?`,
    },
    sfx: [{ at: 0.15, kind: "idea" }],
  },
  {
    id: "checkGuess",
    say: {
      en: `Great guess: ${word("en", need)}! Let's put the eggs in one by one to check.`,
      id: `Tebakan hebat: ${word("id", need)}! Ayo masukkan telurnya satu per satu untuk membuktikan.`,
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "fill",
    turn: true,
    say: {
      en: `Your turn! Tap Add 1 egg to fill the tray from ${word("en", have)} up to ten.`,
      id: `Giliranmu! Ketuk Tambah 1 telur untuk mengisi dari ${word("id", have)} sampai sepuluh.`,
    },
  },
  {
    id: "full",
    say: {
      en: `Ten! The tray is full! ${Word("en", have)} and ${word("en", need)} make ten. ${have} plus ${need} equals ten!`,
      id: `Sepuluh! Tempat telurnya penuh! ${Word("id", have)} dan ${word("id", need)} menjadi sepuluh. ${have} tambah ${need} sama dengan sepuluh!`,
    },
    min: 5.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "aloneIntro",
    say: {
      en: `Let's fill one more tray, this time for Grandma. It already has ${word("en", aloneHave)} eggs inside.`,
      id: `Ayo isi satu lagi, kali ini untuk Nenek. Sudah ada ${word("id", aloneHave)} telur di dalamnya.`,
    },
    min: 4.8,
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "alone",
    turn: true,
    say: {
      en: `All yours! There are ${word("en", aloneHave)} eggs in the tray. How many more eggs do we need to make ten?`,
      id: `Sekarang kamu sendiri! Ada ${word("id", aloneHave)} telur. Berapa telur lagi yang kita butuhkan agar menjadi sepuluh?`,
    },
  },
  {
    id: "gotAlone",
    say: {
      en: `Yes, ${word("en", aloneNeed)}! ${Word("en", aloneHave)} and ${word("en", aloneNeed)} make ten!`,
      id: `Benar, ${word("id", aloneNeed)}! ${Word("id", aloneHave)} dan ${word("id", aloneNeed)} menjadi sepuluh!`,
    },
    min: 4.8,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "recap",
    say: {
      en: "Look at all the number pairs that make ten! When you know these pairs, adding is much faster.",
      id: "Lihat semua pasangan bilangan yang menjadi sepuluh! Kalau kamu ingat pasangan ini, menjumlah jadi lebih cepat.",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "idea" }],
  },
  {
    id: "real",
    say: {
      en: "You always have ten with you: your ten fingers! Hold up six fingers, then count the four that are still folded down.",
      id: "Kamu selalu membawa sepuluh: sepuluh jarimu! Angkat enam jari, lalu hitung empat jari yang masih terlipat.",
    },
    min: 6.2,
    sfx: [{ at: 0.3, kind: "pop" }, { at: 2.5, kind: "pop", step: 2 }],
  },
  {
    id: "bye",
    say: {
      en: "Both trays are full! One is for our neighbor and one is for Grandma. Sharing makes people happy. Now make ten on your own. Bye!",
      id: "Kedua tempat telur sudah penuh! Satu untuk tetangga, satu untuk Nenek. Berbagi membuat orang senang. Sekarang coba buat sepuluh sendiri, ya. Dadah!",
    },
    min: 5.2,
    sfx: [{ at: 0.3, kind: "tada" }],
  },
];

const LOOK_RIGHT = { x: 1, y: 0.3 };
const LOOK_UP = { x: 0.6, y: -0.7 };

const POSES: Record<string, AliPose> = {
  look: { right: 130, look: LOOK_RIGHT },
  oopsTen: { left: 120, right: 120, mood: "puzzled", look: LOOK_RIGHT },
  countOn: { right: 140, look: LOOK_RIGHT },
  guess: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  checkGuess: { left: 150, right: 150, mood: "wow", look: LOOK_RIGHT },
  fill: { right: 130, look: LOOK_RIGHT },
  full: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  aloneIntro: { right: 135, look: LOOK_RIGHT },
  alone: { left: 120, mood: "puzzled", look: LOOK_RIGHT },
  gotAlone: { left: 150, right: 150, mood: "wow", look: LOOK_UP },
  recap: { right: 140, look: LOOK_UP },
  real: { right: 140, look: LOOK_UP },
};

type Tries = { run?: number; wrong: number[]; triedTen?: boolean };
/** `times` says when each egg left the nest. */
type FillState = { run?: number; added: number; times: number[] };
const NO_TRIES: Tries = { wrong: [] };
const NO_FILL: FillState = { added: 0, times: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Three accessible choice buttons in a single row (all >= 48x48 px). */
function ThreeNumbers({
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
  speak,
  controls,
}: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const [guessState, setGuessState] = useState(NO_TRIES);
  const [fillState, setFillState] = useState(NO_FILL);
  const [aloneState, setAloneState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { have, need, guessOptions, aloneHave, aloneNeed, aloneOptions } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mineTries = (state: Tries, id: string) => (state.run === runs[id] ? state : NO_TRIES);
  const guessTries = mineTries(guessState, "guess");
  const aloneTries = mineTries(aloneState, "alone");
  const fill = fillState.run === runs.fill ? fillState : NO_FILL;

  const miss = (id: string, tries: Tries, set: (next: Tries) => void, value: number, hint: string) => {
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(value) ? tries.wrong : [...tries.wrong, value],
      triedTen: value === 10,
    });
  };

  // --- Challenge 1: predict missing eggs to make 10 --------------------------
  const pickGuess = (value: number) => {
    if (value === need) {
      solve();
      return;
    }
    const hint =
      value === 10
        ? t("movie.eggTray.addTenMistake", { have })
        : value === have
          ? t("movie.eggTray.sameAsHave", { have })
          : t("movie.eggTray.countOnHint", { have });
    miss("guess", guessTries, setGuessState, value, hint);
  };

  // --- Challenge 2: hands-on filling the empty holes --------------------------
  const addOneEgg = () => {
    const next = fill.added + 1;
    setFillState({ run: runs.fill, added: next, times: [...fill.times, wall] });
    sfx("pop", next);
    speak(String(have + next));
    if (next >= need) solve();
  };

  // --- Challenge 3: independent make-10 tray ----------------------------------
  const pickAlone = (value: number) => {
    if (value === aloneNeed) {
      solve();
      return;
    }
    const hint =
      value === 10
        ? t("movie.eggTray.addTenMistake", { have: aloneHave })
        : t("movie.eggTray.countOnHint", { have: aloneHave });
    miss("alone", aloneTries, setAloneState, value, hint);
  };

  // Determine which tray is currently shown
  const onSecondTray = after("aloneIntro") && !after("recap");
  const trayHave = onSecondTray ? aloneHave : have;
  const trayAdded = onSecondTray
    ? after("gotAlone")
      ? aloneNeed
      : 0
    : after("full")
      ? need
      : after("fill")
        ? fill.added
        : 0;

  const showOverflow =
    (now === "oopsTen" && (calm ? true : at("oopsTen") < 3.6)) ||
    (turn === "guess" && Boolean(guessTries.triedTen)) ||
    (turn === "alone" && Boolean(aloneTries.triedTen));

  const showNumbers = now === "countOn" || turn === "guess" || turn === "fill" || turn === "alone";

  // Ali pose & bounce
  const celebrate = hop("checkGuess", 1) + hop("full", 2) + hop("gotAlone", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt = now === "oopsTen" ? at("oopsTen") : now === "guess" ? at("guess") : now === "alone" ? at("alone") : -1;

  const boardX = X(148);
  const boardY = 26;
  const nest = { x: X(128), y: 398 };
  /** How far the added egg `i` is on its way to the tray. */
  const arrive = (i: number) =>
    calm ? 1 : now === "gotAlone" ? since("gotAlone", i * 0.15, 0.5) : onSecondTray ? 1 : clamp01((wall - (fill.times[i] ?? -1)) / 0.5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.day} X={X} sky={<DaySky view={view} wall={wall} sun={44} />}>
      <FarmYard view={view} X={X} wall={wall} calm={calm} />

      {/* Ali standing on the left */}
      <g transform={`translate(${X(64)}, ${334 - celebrate}) scale(0.92)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} outdoor />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {(now === "full" || now === "gotAlone") && (
        <NumberBondCard
          x={boardX}
          y={boardY}
          partA={onSecondTray ? aloneHave : have}
          partB={onSecondTray ? aloneNeed : need}
          alpha={show(since(now, 0, 0.4))}
        />
      )}

      {(turn === "guess" || turn === "fill" || turn === "alone") && (
        <NumberBondCard
          x={boardX}
          y={boardY}
          partA={trayHave}
          partB="?"
          alpha={1}
        />
      )}

      {now === "recap" && (
        <MakeTenChart x={boardX - 4} y={boardY} title={t("movie.eggTray.chartTitle")} alpha={show(since("recap", 0, 0.4))} />
      )}

      {now === "real" && (
        <SkyBoard x={boardX} y={boardY} w={228} h={104} alpha={show(since("real", 0, 0.4))}>
          <BigText x={boardX + 114} y={boardY + 30} size={14} color="#FDE68A">
            {t("movie.eggTray.realTitle")}
          </BigText>
          <text x={boardX + 114} y={boardY + 60} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#E0E7FF">
            {t("movie.eggTray.realLine1")}
          </text>
          <text x={boardX + 114} y={boardY + 84} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#86EFAC">
            {t("movie.eggTray.realLine2")}
          </text>
        </SkyBoard>
      )}

      <FarmTable x={X(258)} />
      <g transform={`translate(${nest.x} ${nest.y + 12})`}>
        <Nest />
      </g>
      <EggTray x={X(258)} have={trayHave} added={trayAdded} nest={nest} arrive={arrive} showNumbers={showNumbers} overflow={showOverflow} />

      {/* Celebrations */}
      {!calm && <Confetti e={at("full")} x={X(258)} y={TRAY_Y - 120} />}
      {!calm && <Confetti e={at("gotAlone")} x={X(258)} y={TRAY_Y - 120} />}

      {/* Accessible HTML controls below subtitles */}
      {turn === "guess" &&
        controls &&
        createPortal(
          <ThreeNumbers options={guessOptions} wrong={guessTries.wrong} onPick={pickGuess} />,
          controls
        )}

      {turn === "fill" &&
        controls &&
        createPortal(
          <div className="mx-auto flex max-w-lg items-center justify-center gap-2 px-2 pb-3 short:pb-2">
            <span
              role="status"
              className="shrink-0 rounded-xl border border-indigo-400/40 bg-indigo-950/90 px-2.5 py-2 text-sm font-extrabold text-amber-200 tabular-nums sm:text-base short-wide:px-2 short-wide:text-xs"
            >
              {t("movie.eggTray.trayStatus", {
                have,
                added: fill.added,
                total: have + fill.added,
              })}
            </span>
            <button
              type="button"
              onClick={addOneEgg}
              className={`inline-flex min-h-12 min-w-12 items-center justify-center gap-1 rounded-2xl bg-[#34D399] px-3 text-sm font-extrabold text-[#0B1026] hover:bg-[#6EE7B7] sm:px-4 sm:text-base short-wide:px-2.5 short-wide:text-sm ${FOCUS}`}
            >
              <Plus className="h-4 w-4 shrink-0 stroke-[3] sm:h-5 sm:w-5" aria-hidden="true" />
              {t("movie.eggTray.addEgg")}
            </button>
          </div>,
          controls
        )}

      {turn === "alone" &&
        controls &&
        createPortal(
          <ThreeNumbers options={aloneOptions} wrong={aloneTries.wrong} onPick={pickAlone} />,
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
    poster: { cue: "full", at: 1.5 },
    ambience: "farm",
  };
};

export const EGG_TRAY_MOVIE: LessonMovie = {
  ...makeMovie(TRAY_NUMBERS[0]!, false),
  replays: TRAY_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
