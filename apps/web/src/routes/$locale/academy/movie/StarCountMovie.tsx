import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { BigText, Confetti, HintHand, SceneButton } from "./props";
import { AliActor, cameraAt, Countdown, flight, GROUND, LiftoffSmoke, PALETTES, PuzzledMarks, Rocket, sceneClock, SpaceStage, type CameraShot } from "./stage";
import { Apple, CountBoard, Landed, LaunchPad, MARK_R, MUDDLE, Orb, ORB_PLACES, SPREAD, Star, type Point } from "./starCountArt";
import { backOut, easeInOut, lerp, ramp, type MovieCue } from "./timeline";

type Numbers = {
  /** How many star rocks there are. Ali gets one more, because Ali counts one of them twice. */
  stars: number;
  /** The star Ali touches twice. It is not the first, and never touched twice in a row. */
  twice: number;
  /** Answers after the wind: one less, the same and Ali's number. The right one has a different place each time. */
  choices: readonly [number, number, number];
  /** What the learner counts alone. */
  orbs: number;
};

/** The first play always has the first numbers. They start small, and "Watch again" goes on to bigger ones, up to 10. */
export const STAR_NUMBERS: readonly Numbers[] = [
  { stars: 4, twice: 1, choices: [5, 4, 3], orbs: 6 },
  { stars: 6, twice: 3, choices: [6, 7, 5], orbs: 8 },
  { stars: 8, twice: 2, choices: [7, 9, 8], orbs: 10 },
];

const WORDS: Record<Locale, string[]> = {
  en: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
  id: ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"],
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const word = (locale: Locale, n: number) => WORDS[locale][n]!;
const Word = (locale: Locale, n: number) => capital(word(locale, n));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
/** "One, two, three" */
const listed = (locale: Locale, n: number) => capital(WORDS[locale].slice(1, n + 1).join(", "));

/** Ali touches the first stars, goes back to one of them, and then does the rest. */
export const aliTouches = ({ stars, twice }: Numbers) => {
  const before = Math.min(stars - 1, twice + 3);
  return [...upTo(before), twice, ...upTo(stars).slice(before)];
};

/** Ali's count: the first touch, and the time between touches. */
const TOUCH_FROM = 0.6;
const TOUCH_STEP = 0.95;
/** The count that checks the orbs. */
const CHECK_FROM = 1.5;
const CHECK_STEP = 0.8;
const LIFTOFF = 3.5;

const buildCues = (numbers: Numbers, again: boolean): MovieCue[] => {
  const { stars, orbs } = numbers;
  const counted = stars + 1;
  const words = (n: number, from: number, step: number) =>
    upTo(n).map((i) => ({ at: from + i * step, say: { en: `${Word("en", i + 1)}!`, id: `${Word("id", i + 1)}!` } }));
  const pops = (n: number, from: number, step: number) => upTo(n).map((i) => ({ at: from + i * step, kind: "pop" as const, step: i }));
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! I'm back on Terra Pebble, with another rocket to get ready!",
            id: "Halo lagi, ini Ali! Aku kembali ke Planet Kerikil. Ada roket lain yang harus disiapkan!",
          }
        : {
            en: "Hi, it's Ali! Welcome to Terra Pebble. I'm getting my very first rocket ready!",
            id: "Halo, ini Ali! Selamat datang di Planet Kerikil. Aku sedang menyiapkan roket pertamaku!",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "land",
      say: {
        en: "Look, star rocks! They light up my rocket. But what a muddle!",
        id: "Lihat, batu bintang! Mereka bisa menyalakan lampu roketku. Tapi berantakan sekali!",
      },
      min: 4,
      sfx: [{ at: 0.3, kind: "whoosh" }, { at: 1.1, kind: "thud" }],
    },
    { id: "ask", say: { en: "How many are there? I'll count them!", id: "Ada berapa, ya? Aku hitung dulu!" } },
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
        en: `Hmm, ${word("en", counted)}? I was in a hurry. I think I counted one star two times!`,
        id: `Hmm, ${word("id", counted)}? Tadi aku buru-buru. Sepertinya ada bintang yang kuhitung dua kali!`,
      },
      sfx: [{ at: 0.2, kind: "oops" }],
    },
    {
      id: "dots",
      say: {
        en: "My glove left one dot with every touch. Look closely!",
        id: "Setiap kali menyentuh, sarung tanganku meninggalkan satu titik. Lihat baik-baik!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    { id: "find", turn: true, say: { en: "Tap the star that I counted two times!", id: "Ketuk bintang yang kuhitung dua kali!" } },
    {
      id: "found",
      say: {
        en: `Yes, two dots! I counted this star twice, so ${word("en", counted)} is too many.`,
        id: `Ya, ada dua titik! Bintang ini kuhitung dua kali, jadi ${word("id", counted)} terlalu banyak.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "how",
      say: {
        en: "Let's start again. One touch, one number. Every star gets just one!",
        id: "Ayo mulai lagi. Satu sentuhan, satu angka. Setiap bintang cukup sekali!",
      },
      sfx: [{ at: 0.3, kind: "zip" }],
    },
    {
      id: "count",
      turn: true,
      say: {
        en: "Now you count! Touch every star one time. Then press the button.",
        id: "Sekarang kamu yang menghitung! Sentuh setiap bintang satu kali. Lalu tekan tombolnya.",
      },
    },
    {
      id: "total",
      say: {
        en: `${Word("en", stars)}! The last number you say tells how many there are.`,
        id: `${Word("id", stars)}! Angka terakhir yang kamu sebut adalah jumlah bintangnya.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "wind",
      say: { en: "Whoosh! Oh no, the wind is blowing the stars apart!", id: "Wusss! Aduh, angin meniup bintangnya sampai berpencar!" },
      min: 4,
      sfx: [{ at: 0.5, kind: "whoosh" }],
    },
    {
      id: "still",
      turn: true,
      say: { en: "How many stars are there now? What do you think?", id: "Sekarang ada berapa bintang? Menurutmu berapa?" },
      sfx: [{ at: 0.2, kind: "idea" }],
    },
    {
      id: "same",
      say: {
        en: `Still ${word("en", stars)}! No star came, and no star left. They only moved!`,
        id: `Tetap ${word("id", stars)}! Tidak ada bintang yang datang atau pergi. Mereka hanya pindah tempat!`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "load",
      say: { en: "In you go, stars! Look, my rocket lights up!", id: "Ayo masuk, bintang! Lihat, roketku menyala!" },
      min: 5,
      sfx: [{ at: 0.4, kind: "zip" }, { at: 3.1, kind: "tada" }],
    },
    {
      id: "orbs",
      say: { en: "Now the engine needs energy orbs. Here they come!", id: "Sekarang mesinnya butuh bola energi. Itu mereka datang!" },
      min: 4,
      sfx: [{ at: 0.4, kind: "whoosh" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "This one is all yours! How many orbs are there?", id: "Yang ini tugasmu sendiri! Ada berapa bola energi?" },
    },
    {
      id: "check",
      say: {
        en: `Let's check! ${listed("en", orbs)}! You got it!`,
        id: `Ayo periksa! ${listed("id", orbs)}! Kamu benar!`,
      },
      words: [
        { at: 0.05, say: { en: "Let's check!", id: "Ayo periksa!" } },
        ...words(orbs, CHECK_FROM, CHECK_STEP),
        { at: CHECK_FROM + orbs * CHECK_STEP + 0.3, say: { en: "You got it!", id: "Kamu benar!" } },
      ],
      min: CHECK_FROM + orbs * CHECK_STEP + 2.2,
      sfx: [...pops(orbs, CHECK_FROM, CHECK_STEP), { at: CHECK_FROM + orbs * CHECK_STEP + 0.3, kind: "tada" }],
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
        en: "Real stars are huge, hot and very far away. But you can count things near you, like apples or shoes!",
        id: "Bintang asli besar sekali, panas, dan sangat jauh. Tapi kamu bisa menghitung benda di dekatmu, seperti apel atau sepatu!",
      },
      sfx: [{ at: 4, kind: "pop" }, { at: 4.5, kind: "pop", step: 2 }, { at: 5, kind: "pop", step: 4 }],
    },
    { id: "ready", say: { en: "The rocket is ready!", id: "Roketnya siap!" }, sfx: [{ at: 0.1, kind: "idea" }] },
    {
      id: "launch",
      say: { en: "Three, two, one, lift-off!", id: "Tiga, dua, satu, meluncur!" },
      words: [
        { at: 0.1, say: { en: "Three!", id: "Tiga!" } },
        { at: 1.2, say: { en: "Two!", id: "Dua!" } },
        { at: 2.3, say: { en: "One!", id: "Satu!" } },
        { at: LIFTOFF, say: { en: "Lift-off!", id: "Meluncur!" } },
      ],
      min: LIFTOFF + 3.2,
      sfx: [{ at: 0.1, kind: "pop" }, { at: 1.2, kind: "pop" }, { at: 2.3, kind: "pop" }, { at: LIFTOFF, kind: "launch" }],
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
  dots: { right: 60, look: DOWN },
  find: { right: 60, mood: "puzzled", look: DOWN },
  found: { left: 130, right: 60, look: DOWN },
  how: { right: 110, look: DOWN },
  count: { right: 60, look: DOWN },
  total: { left: 150, right: 150, mood: "wow", look: DOWN },
  wind: { left: 95, right: 120, mood: "wow", look: { x: 1, y: 0 } },
  still: { left: 135, mood: "puzzled", look: DOWN },
  same: { left: 140, right: 140, look: DOWN },
  load: { right: 120, mood: "wow", look: { x: 1, y: -0.3 } },
  orbs: { right: 110, look: { x: 1, y: 0.4 } },
  alone: { right: 60, look: DOWN },
  check: { right: 60, look: DOWN },
  name: { right: 140, look: { x: 0.8, y: -1 } },
  recap: { right: 140, look: { x: 0.8, y: -1 } },
  real: { right: 140, look: { x: 0.8, y: -1 } },
  ready: { right: 120, look: { x: 1, y: -0.2 } },
  launch: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.6 } },
};

const FOCUS = "cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#FBBF24]";

/** Big number buttons. Tried ones are crossed out. */
function NumberButtons({ options, wrong, onAnswer }: { options: readonly number[]; wrong: number[]; onAnswer: (value: number) => void }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-1.5 px-3 pb-3 short:pb-2 short-wide:gap-1 ${options.length > 5 ? "grid-cols-5" : "grid-cols-3"}`}>
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-disabled={off}
            onClick={() => onAnswer(value)}
            className={`min-h-12 min-w-12 rounded-2xl text-2xl font-extrabold ${FOCUS} ${off ? "border-2 border-slate-500 bg-slate-800 text-slate-300 line-through decoration-4" : "bg-[#FDE68A] text-[#111827] hover:bg-white"}`}
          >
            {value}
          </button>
        );
      })}
    </div>
  );
}

/** The stars or orbs touched so far, in order, and the answers that were wrong. `run` ties it to one visit of a challenge. */
type Tries = { run?: number; marks: number[]; wrong: number[] };
const NONE: Tries = { marks: [], wrong: [] };

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps & { version: Version }) {
  const { t, i18n } = useTranslation("academy");
  const [counting, setCounting] = useState(NONE);
  const [moved, setMoved] = useState(NONE);
  const [alone, setAlone] = useState(NONE);
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const { stars, twice, orbs } = numbers;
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

  // --- Challenge 1: find the star with two dots -----------------------------
  const find = (i: number) => {
    if (turn !== "find") return;
    if (i === twice) {
      solve();
      return;
    }
    sfx("oops");
    react(t("movie.starCount.oneDot"));
  };

  /** Touches one of `total` things. Each gets one number, and a second touch only gets a hint. */
  const touch = (tries: Tries, set: (next: Tries) => void, i: number, total: number, numbered: boolean) => {
    if (tries.marks.includes(i)) {
      sfx("oops");
      const all = tries.marks.length === total;
      if (turn === "count") react(t(all ? "movie.starCount.allPress" : "movie.starCount.again"));
      else if (all) react(t("movie.starCount.allChoose"));
      else react(t(turn === "still" ? "movie.starCount.again" : numbered ? "movie.starCount.orbNumberAgain" : "movie.starCount.orbAgain"));
      return;
    }
    const marks = [...tries.marks, i];
    set({ ...tries, run: runs[turn!], marks });
    sfx("pop", marks.length);
    if (numbered) speak(word(locale, marks.length));
  };

  // --- Challenge 2: count every star once -----------------------------------
  const finish = () => {
    if (turn !== "count") return;
    if (count.marks.length === stars) {
      solve();
      return;
    }
    sfx("oops");
    react(t(count.marks.length === 0 ? "movie.starCount.start" : "movie.starCount.skipped"));
  };

  // --- Challenge 3: the same stars after the wind ---------------------------
  const answerStill = (value: number) => {
    if (turn !== "still" || recount.wrong.includes(value)) return;
    if (value === stars) {
      solve();
      return;
    }
    setMoved({ run: runs.still, marks: [], wrong: [...recount.wrong, value] });
    sfx("oops");
    react(t(value > stars ? "movie.starCount.looksMore" : "movie.starCount.looksLess"));
  };

  // --- Challenge 4: count the orbs alone ------------------------------------
  /** Touched orbs only get a tick. After two wrong answers they get numbers. */
  const numbered = own.wrong.length >= 2;
  const answerAlone = (value: number) => {
    if (turn !== "alone" || own.wrong.includes(value)) return;
    if (value === orbs) {
      solve();
      return;
    }
    const wrong = [...own.wrong, value];
    setAlone({ run: runs.alone, marks: [], wrong });
    sfx("oops");
    react(t(wrong.length >= 2 ? "movie.starCount.together" : value > orbs ? "movie.starCount.tooMany" : "movie.starCount.tooFew"));
  };

  // --- Where the stars are and what they show -------------------------------
  const touches = aliTouches(numbers);
  const touched = Math.min(touches.length, Math.floor((at("aliCount") - TOUCH_FROM) / TOUCH_STEP + 1.0001));
  const dotsOn = (i: number) => (after("how") || touched < 1 ? 0 : touches.slice(0, touched).filter((star) => star === i).length);
  // Numbers belong to their own challenge and its result. Going back to an earlier part must not show them.
  const numberOn = (i: number) => {
    if (now === "count") return count.marks.indexOf(i) + 1;
    if (now === "total") return count.marks.length === stars ? count.marks.indexOf(i) + 1 : i + 1;
    if (now === "still") return recount.marks.indexOf(i) + 1;
    return now === "same" ? i + 1 : 0;
  };
  const rocket = { x: X(312), y: GROUND + 6 };
  const hatch = { x: rocket.x, y: rocket.y - 70 };
  const blow = calm ? (since("wind", 0.5, 0.01) >= 1 ? 1 : 0) : easeInOut(since("wind", 0.5, 2));
  const starAt = (i: number) => {
    const [from, to] = [place(MUDDLE[i]!), place(SPREAD[i]!)];
    const fall = since("land", 0.3 + (i % 3) * 0.12, 0.75);
    return { x: lerp(from.x, to.x, blow), y: lerp(from.y, to.y, blow) - Math.sin(blow * Math.PI) * 40 - (calm ? 0 : (1 - fall * fall) * (from.y + 60 - view.y)), shown: after("land") };
  };
  /** Into the rocket, one by one. With reduced motion each one is simply on board instead of flying there. */
  const boarding = (k: number) => (calm ? Math.floor(k) : k);
  const starIn = (i: number) => boarding(since("load", 0.4 + i * 0.28, 0.8));
  const orbIn = (i: number) => boarding(since("name", 0.2 + i * 0.16, 0.7));
  const orbAt = (i: number) => {
    const to = place(ORB_PLACES[i]!);
    return { x: to.x + (calm ? 0 : (1 - easeInOut(since("orbs", 0.3 + i * 0.08, 1.4))) * view.w), y: to.y };
  };
  const checked = Math.floor((at("check") - CHECK_FROM) / CHECK_STEP + 1.0001);
  const orbMark = (i: number) => {
    if (after("check")) return i < checked ? i + 1 : 0;
    const order = now === "alone" ? own.marks.indexOf(i) + 1 : 0;
    return order === 0 ? 0 : numbered ? order : ("tick" as const);
  };

  // --- Ali's finger ---------------------------------------------------------
  const finger = () => {
    const e = (at("aliCount") - TOUCH_FROM) / TOUCH_STEP;
    // With reduced motion the finger does not travel, so it stays on the star that is counted.
    const to = Math.min(touches.length - 1, Math.max(0, calm ? touched - 1 : Math.ceil(e - 0.0001)));
    const k = calm ? 1 : easeInOut(ramp(e - (to - 1), 0.35, 0.65));
    const a = place(MUDDLE[touches[Math.max(0, to - 1)]!]!);
    const b = place(MUDDLE[touches[to]!]!);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * 14 };
  };

  const lit = calm ? Math.ceil(since("load", 3, 0.5)) : since("load", 3, 0.5);
  const lift = at("launch") - LIFTOFF;
  const rise = lift > 0 ? (calm ? 900 : 70 * lift ** 2.4) : 0;
  const quake = !calm && lift > 0 && lift < 1.6 ? 2.5 : 0;
  const flew = after("bye");
  const jump = Math.min(12, hop("total", 3) + hop("same", 3) + hop("bye", 2));
  // The screen never shows a number that the learner still has to find.
  const screen = after("check") ? "OK!" : ["total", "same", "load"].includes(now) ? String(stars) : after("aliCount") && !after("found") && touched > 0 ? `${touched}?` : "?";
  // With reduced motion, things on the board appear at once at full size.
  const pop = (k: number) => (calm ? Math.ceil(k) : backOut(k));
  const slide = after("ready") ? 1 - since("ready", 0, 0.3) : since("name", 0.1, 0.5);
  const board = calm ? Math.ceil(slide) : slide;
  const fingerAt = finger();

  return (
    <SpaceStage view={view} wall={calm ? 0 : wall} camera={camera} palette={PALETTES.violet} X={X} quake={quake} planet={{ x: 205, y: 46, scale: 0.8 }}>
      <LaunchPad X={X} />
      {flew ? null : (
        <g transform={`translate(${rocket.x} ${rocket.y - rise}) scale(.62)`}>
          <Rocket flame={lift > -0.3 ? 1.5 : 0} wall={calm ? 0 : wall} screen={screen}>
            <Landed stars={upTo(stars).filter((i) => starIn(i) >= 1).length} orbs={upTo(orbs).filter((i) => orbIn(i) >= 1).length} lit={lit} />
          </Rocket>
        </g>
      )}
      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "doubt" ? <PuzzledMarks e={calm ? 9 : at("doubt")} wall={calm ? 0 : wall} /> : null}
      </AliActor>

      {upTo(stars).map((i) => {
        const { x, y, shown } = starAt(i);
        const k = starIn(i);
        if (!shown || k >= 1) return null;
        const number = numberOn(i);
        const dots = dotsOn(i);
        const spot = k > 0 ? flight(k, { x, y }, hatch, 30) : { x, y };
        const art = <Star tone={i} dots={dots} number={number} picked={now === "found" && i === twice} />;
        const press = turn === "find" ? () => find(i) : turn === "count" ? () => touch(count, setCounting, i, stars, true) : turn === "still" ? () => touch(recount, setMoved, i, stars, true) : null;
        const label = turn === "find" ? t(dots === 2 ? "movie.starCount.starTwoDots" : "movie.starCount.starOneDot") : number ? t("movie.starCount.starNumber", { value: number }) : t("movie.starCount.star");
        return (
          <g key={i} data-testid="star" transform={`translate(${spot.x} ${spot.y}) scale(${1 - 0.5 * k})`}>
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

      {after("orbs")
        ? upTo(orbs).map((i) => {
            const k = orbIn(i);
            if (k >= 1) return null;
            const { x, y } = orbAt(i);
            const mark = orbMark(i);
            const spot = k > 0 ? flight(k, { x, y }, hatch, 30) : { x, y };
            return (
              <g key={i} data-testid="orb" transform={`translate(${spot.x} ${spot.y}) scale(${1 - 0.5 * k})`}>
                {turn === "alone" ? (
                  <SceneButton label={mark === 0 ? t("movie.starCount.orb") : mark === "tick" ? t("movie.starCount.orbTick") : t("movie.starCount.orbNumber", { value: mark })} onPress={() => touch(own, setAlone, i, orbs, numbered)}>
                    <circle r={MARK_R} fill="transparent" />
                    <Orb mark={mark} />
                  </SceneButton>
                ) : (
                  <Orb mark={mark} />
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
        <HintHand x={X(MUDDLE[0]![0])} y={MUDDLE[0]![1] + 6} press={calm ? 0 : Math.abs(Math.sin(wall * 3))} />
      ) : null}

      {board > 0 ? (
        <CountBoard opacity={board} total={now === "recap" ? pop(since("recap", 3.5, 0.5)) : after("real") ? pop(since("real", 5.4, 0.5)) : 0}>
          {[0, 1, 2].map((i) => {
            const k = after("real") ? pop(since("real", 3.9 + i * 0.5, 0.4)) : pop(since("name", 0.3 + i * 0.8, 0.4));
            return (
              <g key={i} transform={`translate(${-112 + i * 62} 0) scale(${k})`}>
                {after("real") ? <Apple number={i + 1} /> : <Star tone={i} dots={0} number={i + 1} />}
              </g>
            );
          })}
        </CountBoard>
      ) : null}

      <Countdown e={at("launch")} x={200} y={130} calm={calm} />
      <LiftoffSmoke e={calm ? 0 : lift} x={rocket.x} y={rocket.y} size={0.8} />
      <Confetti e={calm ? 0 : at("total")} x={200} y={250} />
      <Confetti e={calm ? 0 : at("check") - CHECK_FROM - orbs * CHECK_STEP} x={200} y={230} />

      {turn && turn !== "find" && controls
        ? createPortal(
            turn === "count" ? (
              <div className="mx-auto max-w-xl px-3 pb-3 short:pb-2">
                <button type="button" onClick={finish} className={`inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#FDE68A] px-4 text-xl font-extrabold text-[#111827] hover:bg-white short:min-h-12 ${FOCUS}`}>
                  <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
                  {t("movie.starCount.done")}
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

const [firstPlay, ...replays] = STAR_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "land", at: 2 } };
});

export const STAR_COUNT_MOVIE: LessonMovie = { ...firstPlay!, replays };
