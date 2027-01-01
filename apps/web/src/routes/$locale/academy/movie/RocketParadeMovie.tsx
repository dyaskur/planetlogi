import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { Ali, type AliPose } from "./Ali";
import { FOCUS } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { OrdinalWord, ordinalBadge, ordinalWord, word } from "./numberWords";
import { BigText, Confetti, HintHand } from "./props";
import { cameraAt, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { clamp01, type MovieCue } from "./timeline";
import {
  CardinalVsOrdinalCard,
  PARADE_Y,
  ParadeTrack,
  RealOrdinalsBoard,
  rocketX,
  SkyBoard,
  TinyRocket,
} from "./rocketParadeArt";

type FirstChoice =
  | { kind: "group"; count: number }
  | { kind: "ordinal"; pos: number };

type Numbers = {
  /** Rocket position for Challenge 1 (place one star flag). */
  firstTarget: number;
  /** Three buttons for Challenge 1: includes the "N rockets" cardinal trap, the target ordinal, and a neighbor ordinal. */
  firstChoices: readonly [FirstChoice, FirstChoice, FirstChoice];
  /** Rocket position for Challenge 2 (find near the back, e.g. 9th). */
  secondTarget: number;
  /** Three ordinal buttons for Challenge 2. */
  secondOptions: readonly [number, number, number];
  /** Rocket position for Challenge 3 (badges hidden, count from front). */
  mysteryTarget: number;
  /** Three ordinal buttons for Challenge 3. */
  mysteryOptions: readonly [number, number, number];
};

/** Fixed sets for first play and "Watch again". Right button position varies across replays. */
export const PARADE_NUMBERS: readonly Numbers[] = [
  {
    firstTarget: 4,
    firstChoices: [
      { kind: "group", count: 4 },
      { kind: "ordinal", pos: 4 },
      { kind: "ordinal", pos: 3 },
    ],
    secondTarget: 9,
    secondOptions: [8, 9, 10],
    mysteryTarget: 7,
    mysteryOptions: [6, 8, 7],
  },
  {
    firstTarget: 3,
    firstChoices: [
      { kind: "ordinal", pos: 3 },
      { kind: "group", count: 3 },
      { kind: "ordinal", pos: 4 },
    ],
    secondTarget: 8,
    secondOptions: [9, 7, 8],
    mysteryTarget: 6,
    mysteryOptions: [6, 5, 7],
  },
  {
    firstTarget: 5,
    firstChoices: [
      { kind: "ordinal", pos: 4 },
      { kind: "group", count: 5 },
      { kind: "ordinal", pos: 5 },
    ],
    secondTarget: 10,
    secondOptions: [10, 8, 9],
    mysteryTarget: 8,
    mysteryOptions: [7, 8, 9],
  },
];

const buildCues = ({ firstTarget, secondTarget, mysteryTarget }: Numbers, again: boolean): MovieCue[] => {
  const inFront = mysteryTarget - 1;
  const behind = 10 - mysteryTarget;
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! The ten tiny rockets are lining up for another Terra Pebble parade!",
            id: "Halo lagi, ini Ali! Sepuluh roket kecil kembali berbaris untuk parade di Planet Kerikil!",
          }
        : {
            en: "Hi, it's Ali! Ten tiny rockets are lined up for the Terra Pebble parade!",
            id: "Halo, ini Ali! Sepuluh roket kecil berbaris rapi untuk parade di Planet Kerikil!",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "order",
      say: {
        en: `The parade judge wants one star flag on the ${ordinalWord("en", firstTarget)} rocket from the front.`,
        id: `Juri parade ingin satu bendera bintang di roket ${ordinalWord("id", firstTarget)} dari depan.`,
      },
      min: 4.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "oopsFour",
      say: {
        en: `Wait — if I put flags on ${word("en", firstTarget)} rockets, that is a group of ${word("en", firstTarget)}! ${OrdinalWord("en", firstTarget)} means just ONE rocket at spot ${word("en", firstTarget)}.`,
        id: `Tunggu — kalau aku pasang bendera di ${word("id", firstTarget)} roket, itu jumlah ${word("id", firstTarget)} roket! ${OrdinalWord("id", firstTarget)} artinya hanya SATU roket di urutan ${word("id", firstTarget)}.`,
      },
      min: 6.4,
      sfx: [{ at: 0.4, kind: "oops" }, { at: 3.4, kind: "idea" }],
    },
    {
      id: "count",
      say: {
        en: "Always start at the FRONT and count positions in order: first, second, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth!",
        id: "Selalu mulai dari DEPAN dan hitung urutannya: pertama, kedua, ketiga, keempat, kelima, keenam, ketujuh, kedelapan, kesembilan, kesepuluh!",
      },
      min: 6.8,
      sfx: [
        { at: 1.8, kind: "pop", step: 1 },
        { at: 2.3, kind: "pop", step: 2 },
        { at: 2.8, kind: "pop", step: 3 },
        { at: 3.3, kind: "pop", step: 4 },
        { at: 3.8, kind: "pop", step: 5 },
      ],
    },
    {
      id: "flagFirst",
      turn: true,
      say: {
        en: `Your turn! Put ONE star flag on the ${ordinalWord("en", firstTarget)} rocket from the front.`,
        id: `Giliranmu! Pasang SATU bendera bintang di roket ${ordinalWord("id", firstTarget)} dari depan.`,
      },
      sfx: [{ at: 0.15, kind: "idea" }],
    },
    {
      id: "gotFirst",
      say: {
        en: `Yes! Just one star flag on the ${ordinalWord("en", firstTarget)} rocket from the front!`,
        id: `Benar! Hanya satu bendera bintang di roket ${ordinalWord("id", firstTarget)} dari depan!`,
      },
      min: 4.2,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "beyond",
      say: {
        en: `Now look farther down the line! The judge wants a trophy ribbon on the ${ordinalWord("en", secondTarget)} rocket from the front.`,
        id: `Sekarang lihat lebih jauh ke belakang! Juri ingin pita piala di roket ${ordinalWord("id", secondTarget)} dari depan.`,
      },
      min: 5.0,
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "findSecond",
      turn: true,
      say: {
        en: `Your turn! Find the ${ordinalWord("en", secondTarget)} rocket from the front.`,
        id: `Giliranmu! Cari roket ${ordinalWord("id", secondTarget)} dari depan.`,
      },
    },
    {
      id: "gotSecond",
      say: {
        en: `Awesome! That is the ${ordinalWord("en", secondTarget)} rocket from the front!`,
        id: `Hebat! Itu dia roket ${ordinalWord("id", secondTarget)} dari depan!`,
      },
      min: 4.0,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "mystery",
      turn: true,
      say: {
        en: "Last check! The badges are hidden, and a golden star landed on one rocket. Count from the front — which position is it?",
        id: "Tantangan terakhir! Nomor urutnya tersembunyi, dan bintang emas mendarat di satu roket. Hitung dari depan — urutan ke berapa itu?",
      },
      sfx: [{ at: 0.2, kind: "pop", step: 2 }],
    },
    {
      id: "gotMystery",
      say: {
        en: `Spot on — the ${ordinalWord("en", mysteryTarget)} rocket! There are ${word("en", inFront)} in front of it and ${word("en", behind)} behind it, making ten in all.`,
        id: `Tepat sekali — roket ${ordinalWord("id", mysteryTarget)}! Ada ${word("id", inFront)} di depannya dan ${word("id", behind)} di belakangnya, semuanya sepuluh roket.`,
      },
      min: 5.6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "recap",
      say: {
        en: `Remember: ${word("en", firstTarget)} means a group of ${word("en", firstTarget)}, while ${ordinalWord("en", firstTarget)} means ONE object in spot ${word("en", firstTarget)} from the front!`,
        id: `Ingat ya: ${word("id", firstTarget)} artinya jumlah ${word("id", firstTarget)} benda, sedangkan ${ordinalWord("id", firstTarget)} artinya SATU benda di posisi ${word("id", firstTarget)} dari depan!`,
      },
      min: 5.6,
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "You use ordinal positions every day: first, second, and third on a race podium, or your spot in a line!",
        id: "Kamu memakai urutan posisi setiap hari: juara pertama, kedua, dan ketiga di podium lomba, atau posisimu dalam barisan!",
      },
      min: 5.4,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.4, kind: "pop", step: 2 }],
    },
    {
      id: "bye",
      say: {
        en: "Three, two, one — blast off in order! Now try naming positions on your own. Bye!",
        id: "Tiga, dua, satu — meluncur berurutan! Sekarang coba sebutkan urutan posisi sendiri, ya. Dadah!",
      },
      min: 5.0,
      sfx: [{ at: 0.4, kind: "tada" }, { at: 1.5, kind: "whoosh" }],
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

type Tries = { run?: number; wrong: string[]; wrongGroup?: boolean; tappedPos?: number };
const NO_TRIES: Tries = { wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

/** Three choice buttons in a single row so every touch target stays at least 48x48 px on every viewport. */
function ChoiceButtons({
  items,
  wrong,
  onPick,
}: {
  items: { key: string; label: string }[];
  wrong: string[];
  onPick: (key: string) => void;
}) {
  return (
    <div className="mx-auto grid max-w-lg grid-cols-3 gap-2 px-3 pb-3 short:pb-2">
      {items.map(({ key, label }) => {
        const off = wrong.includes(key);
        return (
          <button
            key={key}
            type="button"
            aria-disabled={off}
            onClick={() => onPick(key)}
            className={`min-h-12 min-w-12 rounded-2xl px-2 text-lg font-extrabold sm:text-xl ${FOCUS} ${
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
  const [mysteryState, setMysteryState] = useState(NO_TRIES);

  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { firstTarget, firstChoices, secondTarget, secondOptions, mysteryTarget, mysteryOptions } = numbers;
  const after = (id: string) => at(id) >= 0;
  const show = (k: number) => (calm ? 1 : k);

  const camera = cameraAt({ at, calm }, cues, {
    hello: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = (state: Tries, id: string) => (state.run === runs[id] ? state : NO_TRIES);
  const firstTries = mine(firstState, "flagFirst");
  const secondTries = mine(secondState, "findSecond");
  const mysteryTries = mine(mysteryState, "mystery");

  const miss = (
    id: string,
    tries: Tries,
    set: (next: Tries) => void,
    key: string,
    hint: string,
    extra?: Partial<Tries>
  ) => {
    sfx("oops");
    react(hint);
    set({
      run: runs[id],
      wrong: tries.wrong.includes(key) ? tries.wrong : [...tries.wrong, key],
      ...extra,
    });
  };

  // --- Challenge 1: place 1 star flag on firstTarget --------------------------
  const pickFirstKey = (key: string) => {
    if (key === `group-${firstTarget}`) {
      miss(
        "flagFirst",
        firstTries,
        setFirstState,
        key,
        t("movie.rocketParade.groupMistake", {
          count: firstTarget,
          ordinal: ordinalBadge(locale, firstTarget),
        }),
        { wrongGroup: true }
      );
      return;
    }
    const pos = Number(key.replace("ord-", ""));
    if (pos === firstTarget) {
      solve();
      return;
    }
    miss(
      "flagFirst",
      firstTries,
      setFirstState,
      key,
      t("movie.rocketParade.wrongSpot", {
        picked: ordinalBadge(locale, pos),
        target: ordinalBadge(locale, firstTarget),
      }),
      { wrongGroup: false, tappedPos: pos }
    );
  };

  // --- Challenge 2: find secondTarget (e.g. 9th) ------------------------------
  const pickSecondPos = (pos: number) => {
    if (pos === secondTarget) {
      solve();
      return;
    }
    const key = `ord-${pos}`;
    const hintKey = pos < secondTarget ? "movie.rocketParade.tooEarly" : "movie.rocketParade.tooLate";
    miss(
      "findSecond",
      secondTries,
      setSecondState,
      key,
      t(hintKey, {
        picked: ordinalBadge(locale, pos),
        target: ordinalBadge(locale, secondTarget),
      }),
      { tappedPos: pos }
    );
  };

  // --- Challenge 3: mystery rocket with hidden badges -------------------------
  const pickMysteryPos = (pos: number) => {
    if (pos === mysteryTarget) {
      solve();
      return;
    }
    miss(
      "mystery",
      mysteryTries,
      setMysteryState,
      `ord-${pos}`,
      t("movie.rocketParade.countAgain", {
        picked: ordinalBadge(locale, pos),
      }),
      { tappedPos: pos }
    );
  };

  // --- Visual state for the 10 tiny rockets -----------------------------------
  // During `count`, highlight rockets 1..10 in sequence
  const countStep = now === "count" ? Math.min(10, Math.floor(since("count", 1.2, 4.6) * 10) + 1) : 0;
  // During `oopsFour`, briefly show wrong flags on 1..firstTarget, then clear to just firstTarget
  const oopsWrongFlags =
    (now === "oopsFour" && (calm ? false : at("oopsFour") < 3.3)) ||
    (turn === "flagFirst" && Boolean(firstTries.wrongGroup));
  const oopsOnlyOne = now === "oopsFour" && (calm || at("oopsFour") >= 3.3);
  const firstFlagDone = after("gotFirst");
  const secondRibbonDone = after("gotSecond");
  const mysteryVisible = after("mystery") && !after("recap");
  const badgesHidden = turn === "mystery";
  const launching = after("bye");
  const launchTime = Math.max(0, at("bye"));

  // Ali pose & bounce
  const celebrate = hop("gotFirst", 2) + hop("gotSecond", 2) + hop("gotMystery", 2);
  const wave = now === "hello" || now === "bye" ? 135 + (calm ? 0 : Math.sin(wall * 8) * 18) : 0;
  const pose: AliPose = { ...(POSES[now] ?? {}), ...(wave ? { right: wave } : {}) };
  const puzzledAt = now === "oopsFour" ? at("oopsFour") : now === "mystery" ? at("mystery") : -1;

  // SkyBoard position
  const boardX = X(146);
  const boardY = 34;

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.violet} X={X} planet={{ x: 356, y: 42, scale: 0.72 }}>
      {/* Parade runway & FRONT marker */}
      <ParadeTrack view={view} frontX={X(26)} frontLabel={t("movie.rocketParade.front")} />

      {/* Ali standing above the front of the parade, never overlapping rockets */}
      <g transform={`translate(${X(72)}, ${206 - celebrate}) scale(0.84)`}>
        <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
        {puzzledAt >= 0 && !calm && <PuzzledMarks e={puzzledAt} wall={wall} />}
      </g>

      {/* SkyBoard teaching visuals */}
      {(now === "oopsFour" || now === "recap") && (
        <CardinalVsOrdinalCard
          x={boardX}
          y={boardY}
          target={firstTarget}
          groupLabel={t("movie.rocketParade.groupCount", { count: firstTarget })}
          ordinalLabel={t("movie.rocketParade.singleOrdinal", { ordinal: ordinalBadge(locale, firstTarget) })}
          alpha={show(since(now, 0, 0.4))}
        />
      )}

      {now === "count" && (
        <SkyBoard x={boardX} y={boardY} w={236} h={82} alpha={show(since("count", 0, 0.4))}>
          <BigText x={boardX + 118} y={boardY + 32} size={15} color="#FDE68A">
            {t("movie.rocketParade.countOrderTitle")}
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
            {t("movie.rocketParade.lineSummary", {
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
          podiumLabel={t("movie.rocketParade.podium")}
          lineLabel={t("movie.rocketParade.line")}
          alpha={show(since("real", 0, 0.4))}
        />
      )}

      {/* Ten tiny rockets lined up 1st..10th from left (front) to right */}
      {Array.from({ length: 10 }, (_, idx) => {
        const pos = idx + 1;
        const rx = X(rocketX(pos));
        const badge = ordinalBadge(locale, pos);
        const isFirst = pos === firstTarget;
        const isSecond = pos === secondTarget;
        const isMystery = pos === mysteryTarget;

        const highlighted =
          (now === "count" && pos === countStep) ||
          (oopsOnlyOne && isFirst) ||
          (turn === "flagFirst" && firstTries.tappedPos === pos) ||
          (turn === "findSecond" && secondTries.tappedPos === pos) ||
          (after("gotMystery") && !after("recap") && isMystery);

        const flagged = (firstFlagDone && isFirst) || (oopsOnlyOne && isFirst);
        const wrongFlag = oopsWrongFlags && pos <= firstTarget;
        const ribbon = secondRibbonDone && isSecond;
        const mystery = mysteryVisible && isMystery;

        // Sequential liftoff in `bye`
        const liftProgress = launching && !calm ? clamp01((launchTime - 0.6 - idx * 0.14) / 1.4) : 0;
        const lift = liftProgress * liftProgress * 360;
        const bob = calm || launching ? 0 : Math.sin(wall * 3 + idx * 0.7) * 1.5;

        const interactive = turn === "flagFirst" || turn === "findSecond";
        const onPress = interactive
          ? () => (turn === "flagFirst" ? pickFirstKey(`ord-${pos}`) : pickSecondPos(pos))
          : undefined;
        const label = interactive ? t("movie.rocketParade.rocketLabel", { ordinal: badge }) : undefined;

        return (
          <TinyRocket
            key={pos}
            pos={pos}
            x={rx}
            y={PARADE_Y}
            badge={badge}
            badgeHidden={badgesHidden}
            highlighted={highlighted}
            flagged={flagged}
            wrongFlag={wrongFlag}
            ribbon={ribbon}
            mystery={mystery}
            lift={lift}
            bob={bob}
            label={label}
            onPress={onPress}
          />
        );
      })}

      {/* Gentle hint hand pointing at the FRONT (1st) badge during Challenge 1 after a wrong attempt */}
      {turn === "flagFirst" && firstTries.wrong.length > 0 && (
        <HintHand x={X(rocketX(1))} y={PARADE_Y + 38} press={calm ? 0 : (Math.sin(wall * 6) + 1) / 2} />
      )}

      {/* Celebrations */}
      {!calm && <Confetti e={at("gotFirst")} x={X(rocketX(firstTarget))} y={PARADE_Y - 70} />}
      {!calm && <Confetti e={at("gotSecond")} x={X(rocketX(secondTarget))} y={PARADE_Y - 70} />}
      {!calm && <Confetti e={at("gotMystery")} x={X(rocketX(mysteryTarget))} y={PARADE_Y - 70} />}

      {/* Portal buttons below subtitles */}
      {turn === "flagFirst" &&
        controls &&
        createPortal(
          <ChoiceButtons
            items={firstChoices.map((choice) =>
              choice.kind === "group"
                ? {
                    key: `group-${choice.count}`,
                    label: t("movie.rocketParade.groupCount", { count: choice.count }),
                  }
                : {
                    key: `ord-${choice.pos}`,
                    label: ordinalBadge(locale, choice.pos),
                  }
            )}
            wrong={firstTries.wrong}
            onPick={pickFirstKey}
          />,
          controls
        )}

      {turn === "findSecond" &&
        controls &&
        createPortal(
          <ChoiceButtons
            items={secondOptions.map((pos) => ({
              key: `ord-${pos}`,
              label: ordinalBadge(locale, pos),
            }))}
            wrong={secondTries.wrong}
            onPick={(key) => pickSecondPos(Number(key.replace("ord-", "")))}
          />,
          controls
        )}

      {turn === "mystery" &&
        controls &&
        createPortal(
          <ChoiceButtons
            items={mysteryOptions.map((pos) => ({
              key: `ord-${pos}`,
              label: ordinalBadge(locale, pos),
            }))}
            wrong={mysteryTries.wrong}
            onPick={(key) => pickMysteryPos(Number(key.replace("ord-", "")))}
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
    poster: { cue: "gotFirst", at: 1.5 },
  };
};

export const ROCKET_PARADE_MOVIE: LessonMovie = {
  ...makeMovie(PARADE_NUMBERS[0]!, false),
  replays: PARADE_NUMBERS.slice(1).map((numbers) => makeMovie(numbers, true)),
};
