import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, NumberButtons } from "./answerButtons";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { listed, Word, word } from "./numberWords";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { Apple, Berry, BERRY_PLACES, Bird, BirdTree, CountBoard, CROWD, FoodTray, leafSpot, MARK_R, SPREAD, TRAY, type Point } from "./birdCountArt";
import { DaySky, FarTrees } from "./outdoorArt";
import { AliActor, cameraAt, Countdown, flight, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { backOut, easeInOut, lerp, ramp, type MovieCue } from "./timeline";

type Numbers = {
  /** How many birds there are. Ali gets one more, because Ali counts one of them twice. */
  birds: number;
  /** The bird Ali touches twice. It is not the first, and never touched twice in a row. */
  twice: number;
  /** Answers after the wind: one less, the same and Ali's number. The right one has a different place each time. */
  choices: readonly [number, number, number];
  /** What the learner counts alone. */
  berries: number;
};

/** The first play always has the first numbers. They start small, and "Watch again" goes on to bigger ones, up to 10. */
export const BIRD_NUMBERS: readonly Numbers[] = [
  { birds: 4, twice: 1, choices: [5, 4, 3], berries: 6 },
  { birds: 6, twice: 3, choices: [6, 7, 5], berries: 8 },
  { birds: 8, twice: 2, choices: [7, 9, 8], berries: 10 },
];

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Ali touches the first birds, goes back to one of them, and then does the rest. */
export const aliTouches = ({ birds, twice }: Numbers) => {
  const before = Math.min(birds - 1, twice + 3);
  return [...upTo(before), twice, ...upTo(birds).slice(before)];
};

/** Ali's count: the first touch, and the time between touches. */
const TOUCH_FROM = 0.6;
const TOUCH_STEP = 0.95;
/** The count that checks the berries. */
const CHECK_FROM = 1.5;
const CHECK_STEP = 0.8;
/** When Ali calls the birds to the food, and the time between two birds. */
const CALL = 3.5;
const NEXT_BIRD = 0.25;
/** Each bird flies to the tray, brings one berry back to its branch and eats it there in a few bites. */
const FLY = 0.8;
const BITE = 0.55;
const BITES = 4;

const buildCues = (numbers: Numbers, again: boolean): MovieCue[] => {
  const { birds, berries } = numbers;
  const counted = birds + 1;
  const words = (n: number, from: number, step: number) =>
    upTo(n).map((i) => ({ at: from + i * step, say: { en: `${Word("en", i + 1)}!`, id: `${Word("id", i + 1)}!` } }));
  const pops = (n: number, from: number, step: number) => upTo(n).map((i) => ({ at: from + i * step, kind: "pop" as const, step: i }));
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! I'm back in the forest. Listen, more birds are coming!",
            id: "Assalamualaikum, ini Ali lagi! Aku kembali ke hutan. Dengar, ada lebih banyak burung!",
          }
        : {
            en: "Hi, it's Ali! Today I'm taking a walk in the forest. Can you hear the birds?",
            id: "Assalamualaikum, ini Ali! Hari ini aku jalan-jalan di hutan. Kamu dengar suara burung?",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "land",
      say: {
        en: "Look, they are landing in this big tree. What a busy tree!",
        id: "Lihat, mereka hinggap di pohon besar ini. Ramai sekali pohonnya!",
      },
      min: 4,
      sfx: [{ at: 0.3, kind: "whoosh" }],
    },
    { id: "ask", say: { en: "How many are there? I'll count them!", id: "Ada berapa burung, ya? Aku hitung dulu!" } },
    {
      id: "aliCount",
      say: { en: `${listed("en", counted)}!`, id: `${listed("id", counted)}!` },
      words: words(counted, TOUCH_FROM, TOUCH_STEP),
      min: TOUCH_FROM + counted * TOUCH_STEP + 0.8,
      sfx: pops(counted, TOUCH_FROM, TOUCH_STEP),
    },
    {
      id: "doubt",
      say: {
        en: `Hmm, ${word("en", counted)}? I was in a hurry. I think I counted one bird two times!`,
        id: `Hmm, ${word("id", counted)}? Tadi aku buru-buru. Sepertinya ada burung yang kuhitung dua kali!`,
      },
      sfx: [{ at: 0.2, kind: "oops" }],
    },
    {
      id: "seeds",
      say: {
        en: "I gave a bird one seed each time I counted it. Look closely!",
        id: "Setiap kali aku menghitung seekor burung, aku memberinya satu biji. Lihat baik-baik!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    { id: "find", turn: true, say: { en: "Tap the bird that I counted two times!", id: "Ketuk burung yang kuhitung dua kali!" } },
    {
      id: "found",
      say: {
        en: `Yes, two seeds! I counted this bird twice, so ${word("en", counted)} is too many.`,
        id: `Ya, ada dua biji! Burung ini kuhitung dua kali, jadi ${word("id", counted)} terlalu banyak.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "how",
      say: {
        en: "Let's start again. One touch, one number. Every bird gets just one!",
        id: "Ayo mulai lagi. Satu sentuhan, satu angka. Setiap burung cukup sekali!",
      },
      sfx: [{ at: 0.3, kind: "zip" }],
    },
    {
      id: "count",
      turn: true,
      say: {
        en: "Now you count! Touch every bird one time. Then press the button.",
        id: "Sekarang kamu yang menghitung! Sentuh setiap burung satu kali. Lalu tekan tombolnya.",
      },
    },
    {
      id: "total",
      say: {
        en: `${Word("en", birds)}! The last number you say tells how many there are.`,
        id: `${Word("id", birds)}! Angka terakhir yang kamu sebut adalah jumlah burungnya.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "wind",
      say: { en: "Whoosh! The wind shakes the tree, and the birds fly to new places!", id: "Wusss! Angin menggoyang pohon, dan burungnya pindah ke mana-mana!" },
      min: 4,
      sfx: [{ at: 0.5, kind: "whoosh" }],
    },
    {
      id: "still",
      turn: true,
      say: { en: "How many birds are there now? What do you think?", id: "Sekarang ada berapa burung? Menurutmu berapa?" },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "same",
      say: {
        en: `Still ${word("en", birds)}! No bird came, and no bird left. They only moved!`,
        id: `Tetap ${word("id", birds)}! Tidak ada burung yang datang atau pergi. Mereka hanya pindah tempat!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "rest",
      say: { en: "Now the birds want to rest. Up they go, into the leaves!", id: "Sekarang burungnya mau istirahat. Mereka terbang ke balik daun!" },
      min: 5,
      sfx: [{ at: 0.4, kind: "whoosh" }],
    },
    {
      id: "berries",
      say: { en: "They will be hungry soon. Let's share these berries with them!", id: "Sebentar lagi mereka lapar. Ayo kita bagikan buah beri ini!" },
      min: 4,
      sfx: [{ at: 0.4, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "This one is all yours! How many berries are there?", id: "Yang ini tugasmu sendiri! Ada berapa buah beri?" },
    },
    {
      id: "check",
      say: {
        en: `Let's check! ${listed("en", berries)}! You got it!`,
        id: `Ayo periksa! ${listed("id", berries)}! Kamu benar!`,
      },
      words: [
        { at: 0.05, say: { en: "Let's check!", id: "Ayo periksa!" } },
        ...words(berries, CHECK_FROM, CHECK_STEP),
        { at: CHECK_FROM + berries * CHECK_STEP + 0.3, say: { en: "You got it!", id: "Kamu benar!" } },
      ],
      min: CHECK_FROM + berries * CHECK_STEP + 2.2,
      sfx: [...pops(berries, CHECK_FROM, CHECK_STEP), { at: CHECK_FROM + berries * CHECK_STEP + 0.3, kind: "tada" }],
    },
    {
      id: "name",
      say: {
        en: "One touch for one number. That is called one-to-one counting!",
        id: "Satu sentuhan untuk satu angka. Itu namanya menghitung satu per satu!",
      },
      min: 4.5,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 1.1, kind: "pop", step: 2 }, { at: 1.9, kind: "pop", step: 4 }],
    },
    {
      id: "recap",
      say: {
        en: "Don't skip any. Don't count any twice. And the last number tells how many!",
        id: "Jangan ada yang terlewat. Jangan ada yang dihitung dua kali. Angka terakhir adalah jumlahnya!",
      },
      sfx: [{ at: 3.6, kind: "idea" }],
    },
    {
      id: "real",
      say: {
        en: "Real birds never sit still, so they are hard to count. Start with things that stay still, like apples or shoes!",
        id: "Burung asli tidak bisa diam, jadi sulit dihitung. Mulailah dari benda yang diam, seperti apel atau sepatu!",
      },
      sfx: [{ at: 4, kind: "pop" }, { at: 4.5, kind: "pop", step: 2 }, { at: 5, kind: "pop", step: 4 }],
    },
    { id: "ready", say: { en: "The food is ready!", id: "Makanannya sudah siap!" }, sfx: [{ at: 0.1, kind: "idea" }] },
    {
      id: "eat",
      say: { en: "Three, two, one, come and eat!", id: "Tiga, dua, satu, ayo makan!" },
      words: [
        { at: 0.1, say: { en: "Three!", id: "Tiga!" } },
        { at: 1.2, say: { en: "Two!", id: "Dua!" } },
        { at: 2.3, say: { en: "One!", id: "Satu!" } },
        { at: CALL, say: { en: "Come and eat!", id: "Ayo makan!" } },
      ],
      min: CALL + 2 * FLY + (birds - 1) * NEXT_BIRD + BITES * BITE + 0.5,
      sfx: [{ at: 0.1, kind: "pop" }, { at: 1.2, kind: "pop" }, { at: 2.3, kind: "pop" }, { at: CALL, kind: "whoosh" }],
    },
    {
      id: "bye",
      say: { en: "Thank you for counting with me! Now you try some more. Bye!", id: "Terima kasih sudah menghitung bersamaku! Sekarang coba lagi sendiri, ya. Dadah!" },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const DOWN = { x: 0.9, y: 1 };
const POSES: Record<string, AliPose> = {
  land: { left: 120, right: 120, mood: "wow", look: { x: 1, y: 0.2 } },
  ask: { right: 70, look: DOWN },
  aliCount: { right: 60, look: DOWN },
  doubt: { left: 135, mood: "puzzled", look: { x: 0.6, y: 1 } },
  seeds: { right: 60, look: DOWN },
  find: { right: 60, mood: "puzzled", look: DOWN },
  found: { left: 130, right: 60, look: DOWN },
  how: { right: 110, look: DOWN },
  count: { right: 60, look: DOWN },
  total: { left: 150, right: 150, mood: "wow", look: DOWN },
  wind: { left: 95, right: 120, mood: "wow", look: { x: 1, y: 0 } },
  still: { left: 135, mood: "puzzled", look: DOWN },
  same: { left: 140, right: 140, look: DOWN },
  rest: { right: 120, mood: "wow", look: { x: 1, y: -0.3 } },
  berries: { right: 110, look: { x: 1, y: 0.4 } },
  alone: { right: 60, look: DOWN },
  check: { right: 60, look: DOWN },
  name: { right: 140, look: { x: 0.8, y: -1 } },
  recap: { right: 140, look: { x: 0.8, y: -1 } },
  real: { right: 140, look: { x: 0.8, y: -1 } },
  ready: { right: 120, look: { x: 1, y: -0.2 } },
  eat: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.6 } },
};

/** The birds or berries touched so far, in order, and the answers that were wrong. `run` ties it to one visit of a challenge. */
type Tries = { run?: number; marks: number[]; wrong: number[] };
const NONE: Tries = { marks: [], wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps & { version: Version }) {
  const { t, i18n } = useTranslation("academy");
  const [counting, setCounting] = useState(NONE);
  const [moved, setMoved] = useState(NONE);
  const [alone, setAlone] = useState(NONE);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { birds, twice, berries } = numbers;
  const locale: Locale = i18n.language.startsWith("id") ? "id" : "en";
  const after = (id: string) => at(id) >= 0;
  const place = ([x, y]: Point) => ({ x: X(x), y });

  const camera = cameraAt({ at, calm }, cues, {
    hello: [view.w > 500 ? 1.3 : 1.12, view.w > 500 ? 150 : 190, 200],
    land: [1, 200, 220],
  } satisfies Record<string, CameraShot>);

  const mine = (tries: Tries, id: string) => (tries.run === runs[id] ? tries : NONE);
  const count = mine(counting, "count");
  const recount = mine(moved, "still");
  const own = mine(alone, "alone");

  // --- Challenge 1: find the bird with two seeds -----------------------------
  const find = (i: number) => {
    if (turn !== "find") return;
    if (i === twice) {
      solve();
      return;
    }
    sfx("oops");
    react(t("movie.birdCount.oneSeed"));
  };

  /** Touches one of `total` things. Each gets one number, and a second touch only gets a hint. */
  const touch = (tries: Tries, set: (next: Tries) => void, i: number, total: number, numbered: boolean) => {
    if (tries.marks.includes(i)) {
      sfx("oops");
      const all = tries.marks.length === total;
      if (turn === "count") react(t(all ? "movie.birdCount.allPress" : "movie.birdCount.again"));
      else if (all) react(t("movie.birdCount.allChoose"));
      else react(t(turn === "still" ? "movie.birdCount.again" : numbered ? "movie.birdCount.berryNumberAgain" : "movie.birdCount.berryAgain"));
      return;
    }
    const marks = [...tries.marks, i];
    set({ ...tries, run: runs[turn!], marks });
    sfx("pop", marks.length);
    if (numbered) speak(word(locale, marks.length));
  };

  // --- Challenge 2: count every bird once -----------------------------------
  const finish = () => {
    if (turn !== "count") return;
    if (count.marks.length === birds) {
      solve();
      return;
    }
    sfx("oops");
    react(t(count.marks.length === 0 ? "movie.birdCount.start" : "movie.birdCount.skipped"));
  };

  // --- Challenge 3: the same birds after the wind ---------------------------
  const answerStill = (value: number) => {
    if (turn !== "still" || recount.wrong.includes(value)) return;
    if (value === birds) {
      solve();
      return;
    }
    setMoved({ run: runs.still, marks: [], wrong: [...recount.wrong, value] });
    sfx("oops");
    react(t(value > birds ? "movie.birdCount.looksMore" : "movie.birdCount.looksLess"));
  };

  // --- Challenge 4: count the berries alone ------------------------------------
  /** Touched berries only get a tick. After two wrong answers they get numbers. */
  const numbered = own.wrong.length >= 2;
  const answerAlone = (value: number) => {
    if (turn !== "alone" || own.wrong.includes(value)) return;
    if (value === berries) {
      solve();
      return;
    }
    const wrong = [...own.wrong, value];
    setAlone({ run: runs.alone, marks: [], wrong });
    sfx("oops");
    react(t(wrong.length >= 2 ? "movie.birdCount.together" : value > berries ? "movie.birdCount.tooMany" : "movie.birdCount.tooFew"));
  };

  // --- Where the birds are and what they show -------------------------------
  const touches = aliTouches(numbers);
  const touched = Math.min(touches.length, Math.floor((at("aliCount") - TOUCH_FROM) / TOUCH_STEP + 1.0001));
  const seedsOn = (i: number) => (after("how") || touched < 1 ? 0 : touches.slice(0, touched).filter((bird) => bird === i).length);
  // Numbers belong to their own challenge and its result. Going back to an earlier part must not show them.
  const numberOn = (i: number) => {
    if (now === "count") return count.marks.indexOf(i) + 1;
    if (now === "total") return count.marks.length === birds ? count.marks.indexOf(i) + 1 : i + 1;
    if (now === "still") return recount.marks.indexOf(i) + 1;
    return now === "same" ? i + 1 : 0;
  };
  const tray = { x: X(TRAY.x), y: TRAY.y };
  const blow = calm ? (since("wind", 0.5, 0.01) >= 1 ? 1 : 0) : easeInOut(since("wind", 0.5, 2));
  const birdAt = (i: number) => {
    const [from, to] = [place(CROWD[i]!), place(SPREAD[i]!)];
    const fall = since("land", 0.3 + (i % 3) * 0.12, 0.75);
    return { x: lerp(from.x, to.x, blow), y: lerp(from.y, to.y, blow) - Math.sin(blow * Math.PI) * 40 - (calm ? 0 : (1 - easeInOut(fall)) * (from.y + 60 - view.y)), shown: after("land") };
  };
  /** One by one into the leaves, or onto the tray. With reduced motion each one is simply there instead of flying. */
  const arriving = (k: number) => (calm ? Math.floor(k) : k);
  const birdIn = (i: number) => arriving(since("rest", 0.4 + i * 0.28, 0.8));
  const berryIn = (i: number) => arriving(since("name", 0.2 + i * 0.16, 0.7));
  const berryAt = (i: number) => {
    const to = place(BERRY_PLACES[i]!);
    return { x: to.x + (calm ? 0 : (1 - easeInOut(since("berries", 0.3 + i * 0.08, 1.4))) * view.w), y: to.y };
  };
  const checked = Math.floor((at("check") - CHECK_FROM) / CHECK_STEP + 1.0001);
  const berryMark = (i: number) => {
    if (after("check")) return i < checked ? i + 1 : 0;
    const order = now === "alone" ? own.marks.indexOf(i) + 1 : 0;
    return order === 0 ? 0 : numbered ? order : ("tick" as const);
  };

  // --- Ali's finger ---------------------------------------------------------
  const finger = () => {
    const e = (at("aliCount") - TOUCH_FROM) / TOUCH_STEP;
    // With reduced motion the finger does not travel, so it stays on the bird that is counted.
    const to = Math.min(touches.length - 1, Math.max(0, calm ? touched - 1 : Math.ceil(e - 0.0001)));
    const k = calm ? 1 : easeInOut(ramp(e - (to - 1), 0.35, 0.65));
    const a = place(CROWD[touches[Math.max(0, to - 1)]!]!);
    const b = place(CROWD[touches[to]!]!);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * 14 };
  };

  /** The birds come out of the leaves for the food. Then each one takes a berry to the place where it first sat. */
  const fetchIn = (i: number) => arriving(since("eat", CALL + i * NEXT_BIRD, FLY));
  const backIn = (i: number) => arriving(since("eat", CALL + i * NEXT_BIRD + FLY, FLY));
  /** Bites taken so far, from 0 to all of them. */
  const bites = (i: number) => since("eat", CALL + i * NEXT_BIRD + 2 * FLY, BITES * BITE) * BITES;
  const jump = Math.min(12, hop("total", 3) + hop("same", 3) + hop("bye", 2));
  // The screen never shows a number that the learner still has to find.
  const screen = after("check") ? "OK!" : ["total", "same", "rest"].includes(now) ? String(birds) : after("aliCount") && !after("found") && touched > 0 ? `${touched}?` : "?";
  // With reduced motion, things on the board appear at once at full size.
  const pop = (k: number) => (calm ? Math.ceil(k) : backOut(k));
  const slide = after("ready") ? 1 - since("ready", 0, 0.3) : since("name", 0.1, 0.5);
  const board = calm ? Math.ceil(slide) : slide;
  const fingerAt = finger();

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.day} X={X} sky={<DaySky view={view} wall={calm ? 0 : wall} sun={130} />}>
      <FarTrees />
      <BirdTree X={X} wall={calm ? 0 : wall} resting={upTo(birds).filter((i) => birdIn(i) >= 1 && fetchIn(i) <= 0)} />
      <g transform={`translate(${tray.x} ${tray.y})`}>
        <FoodTray berries={upTo(berries).filter((i) => berryIn(i) >= 1).length - upTo(birds).filter((i) => fetchIn(i) >= 1).length} text={screen} />
      </g>
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump} outdoor>
        {now === "doubt" ? <PuzzledMarks e={calm ? 9 : at("doubt")} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      {upTo(birds).map((i) => {
        const { x, y, shown } = birdAt(i);
        const k = birdIn(i);
        const nest = leafSpot(i, X);
        const fetch = fetchIn(i);
        const back = backIn(i);
        if (!shown || (k >= 1 && fetch <= 0)) return null;
        const number = numberOn(i);
        const seeds = seedsOn(i);
        // Every second bird looks the other way, so it comes from the other side to have its beak over the tray.
        const atFood = { x: tray.x + (i % 2 ? 30 : -30), y: tray.y - 8 };
        const eaten = bites(i);
        const spot = fetch >= 1 ? flight(back, atFood, place(CROWD[i]!), 20) : fetch > 0 ? flight(fetch, nest, atFood, 20) : k > 0 ? flight(k, { x, y }, nest, 20) : { x, y };
        const size = fetch > 0 ? 0.6 + 0.4 * fetch : 1 - 0.4 * k;
        const flying = !calm && ((blow > 0 && blow < 1) || (k > 0 && k < 1) || (fetch > 0 && back < 1) || (after("land") && since("land", 0.3 + (i % 3) * 0.12, 0.75) < 1));
        const art = <Bird tone={i} seeds={seeds} number={number} picked={now === "found" && i === twice} flap={flying ? Math.abs(Math.sin(wall * 16 + i)) : 0} carry={fetch >= 1 && back < 1} meal={back >= 1 ? 1 - Math.floor(eaten + 0.5) / BITES : 0} peck={calm || eaten >= BITES ? 0 : Math.sin((eaten % 1) * Math.PI)} />;
        const press = turn === "find" ? () => find(i) : turn === "count" ? () => touch(count, setCounting, i, birds, true) : turn === "still" ? () => touch(recount, setMoved, i, birds, true) : null;
        const label = turn === "find" ? t(seeds === 2 ? "movie.birdCount.birdTwoSeeds" : "movie.birdCount.birdOneSeed") : number ? t("movie.birdCount.birdNumber", { value: number }) : t("movie.birdCount.bird");
        return (
          <g key={i} data-testid="bird" transform={`translate(${spot.x} ${spot.y}) scale(${size})`}>
            {press ? (
              <SceneButton label={label} onPress={press}>
                <circle r={MARK_R} fill="transparent" />
                {art}
              </SceneButton>
            ) : (
              art
            )}
          </g>
        );
      })}

      {after("berries")
        ? upTo(berries).map((i) => {
            const k = berryIn(i);
            if (k >= 1) return null;
            const { x, y } = berryAt(i);
            const mark = berryMark(i);
            const spot = k > 0 ? flight(k, { x, y }, tray, 30) : { x, y };
            return (
              <g key={i} data-testid="berry" transform={`translate(${spot.x} ${spot.y}) scale(${1 - 0.5 * k})`}>
                {turn === "alone" ? (
                  <SceneButton label={mark === 0 ? t("movie.birdCount.berry") : mark === "tick" ? t("movie.birdCount.berryTick") : t("movie.birdCount.berryNumber", { value: mark })} onPress={() => touch(own, setAlone, i, berries, numbered)}>
                    <circle r={MARK_R} fill="transparent" />
                    <Berry mark={mark} />
                  </SceneButton>
                ) : (
                  <Berry mark={mark} />
                )}
              </g>
            );
          })
        : null}

      {now === "aliCount" ? (
        <g data-testid="finger">
          {touched > 0 ? (
            <BigText x={fingerAt.x} y={fingerAt.y - 44} size={36} color="#FBBF24">
              {touched}
            </BigText>
          ) : null}
          <HintHand x={fingerAt.x} y={fingerAt.y + 4} />
        </g>
      ) : null}
      {turn === "count" && count.marks.length === 0 && at("count") > 1.5 ? (
        <HintHand x={X(CROWD[0]![0])} y={CROWD[0]![1] + 6} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
      ) : null}

      {board > 0 ? (
        <CountBoard opacity={board} total={now === "recap" ? pop(since("recap", 3.5, 0.5)) : after("real") ? pop(since("real", 5.4, 0.5)) : 0}>
          {[0, 1, 2].map((i) => {
            const k = after("real") ? pop(since("real", 3.9 + i * 0.5, 0.4)) : pop(since("name", 0.3 + i * 0.8, 0.4));
            return (
              <g key={i} transform={`translate(${-112 + i * 62} 0) scale(${k * (after("real") ? 1 : 0.85)})`}>
                {after("real") ? <Apple number={i + 1} /> : <Bird tone={i} seeds={0} number={i + 1} />}
              </g>
            );
          })}
        </CountBoard>
      ) : null}

      <Countdown e={at("eat")} x={200} y={130} calm={calm} />
      <Confetti e={calm ? 0 : at("total")} x={200} y={250} />
      <Confetti e={calm ? 0 : at("check") - CHECK_FROM - berries * CHECK_STEP} x={200} y={230} />

      {turn && turn !== "find" && controls
        ? createPortal(
            turn === "count" ? (
              <div className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
                <button type="button" onClick={finish} className={`inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#FDE68A] px-4 text-xl font-extrabold text-[#111827] hover:bg-white short:min-h-12 ${FOCUS}`}>
                  <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
                  {t("movie.birdCount.done")}
                </button>
              </div>
            ) : turn === "still" ? (
              <NumberButtons options={numbers.choices} wrong={recount.wrong} onAnswer={answerStill} />
            ) : (
              <NumberButtons options={upTo(10).map((i) => i + 1)} wrong={own.wrong} onAnswer={answerAlone} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = BIRD_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "land", at: 2 }, ambience: "birds" };
});

export const BIRD_COUNT_MOVIE: LessonMovie = { ...firstPlay!, replays };
