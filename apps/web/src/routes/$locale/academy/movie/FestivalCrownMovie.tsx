import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Lightbulb, Plus, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, KEY, Keypad, NumberAnswers } from "./controls";
import { COLORS, CrownGem, DrinkGlass, FestivalCrown, GemTray, INK, Lantern, LanternStrings, PatternCard, type GemKind, type LanternKind } from "./crownArt";
import { LuminaCity } from "./luminaArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, HintHand, SceneButton } from "./props";
import { AliActor, cameraAt, GROUND, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import { backOut, easeInOut, lerp, ramp, type MovieCue } from "./timeline";
import { Budi, type BudiPose } from "./twinCrystalsArt";
import { Board, unitAt, UnitBars, UnitText, type UnitRow } from "./unitBars";

/** A ratio and the whole amount. `one` is what one unit holds, a number that the question does not mention. */
type Ratio = { parts: readonly [number, number]; all: number; one: number };
type Numbers = {
  /** Blue and gold gems. Gold needs more, so with half of each color the gold gems run out first. */
  crown: Ratio;
  /** Red and green lanterns. Two strings with whole repeats of the pattern. */
  lanterns: Ratio;
  /** The answer, half of the gems, and the gems shared among one color only. The answer has a different place each time. */
  guesses: readonly [number, number, number];
};

/** The first play always has the first numbers. "Watch again" goes on to the next ones. */
export const CROWN_NUMBERS: readonly Numbers[] = [
  { crown: { parts: [3, 5], all: 48, one: 6 }, lanterns: { parts: [4, 3], all: 56, one: 8 }, guesses: [24, 6, 16] },
  { crown: { parts: [4, 5], all: 72, one: 8 }, lanterns: { parts: [3, 4], all: 42, one: 6 }, guesses: [8, 36, 18] },
  { crown: { parts: [2, 3], all: 60, one: 12 }, lanterns: { parts: [7, 3], all: 40, one: 4 }, guesses: [20, 30, 12] },
];

const unitsOf = ({ parts }: Ratio) => parts[0] + parts[1];

/** The place where the pattern stops when half of the gems are blue and half are gold. */
const stuckAt = ({ parts: [blue, gold], all }: Ratio) => {
  const left = { blue: all / 2, gold: all / 2 };
  let n = 0;
  while (left[n % (blue + gold) < blue ? "blue" : "gold"]-- > 0) n += 1;
  return n;
};

/** Ali says this answer as a word. */
const WORDS: Record<Locale, Record<number, string>> = {
  en: { 6: "Six", 8: "Eight", 12: "Twelve" },
  id: { 6: "Enam", 8: "Delapan", 12: "Dua belas" },
};

const count = (n: number) => Array.from({ length: n }, (_, i) => i);

const buildCues = ({ crown, lanterns }: Numbers, again: boolean): MovieCue[] => {
  const [blue, gold] = crown.parts;
  const [red, green] = lanterns.parts;
  const units = unitsOf(crown);
  const lanternUnits = unitsOf(lanterns);
  const answer = red * lanterns.one;
  return [
    {
      id: "hello",
      say: again
        ? {
            en: "Hi again, it's Ali! Planet Lumina wants one more festival crown, with a new pattern!",
            id: "Halo lagi, ini Ali! Planet Lumina mau satu mahkota festival lagi, dengan pola baru!",
          }
        : {
            en: "Hi, it's Ali! It's Galaxy Week on Planet Lumina, and I get to make the festival crown!",
            id: "Halo, ini Ali! Ini Pekan Galaksi di Planet Lumina, dan aku membuat mahkota festivalnya!",
          },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "need",
      say: {
        en: `The crown needs ${crown.all} gems. They are still clear, so I have to color them first.`,
        id: `Mahkota ini butuh ${crown.all} permata. Permatanya masih bening, jadi harus kuwarnai dulu.`,
      },
      sfx: [{ at: 0.4, kind: "pop" }],
    },
    {
      id: "rule",
      say: {
        en: `It only glows with ${blue} blue gems for every ${gold} gold gems.`,
        id: `Mahkotanya hanya menyala kalau ada ${blue} permata biru untuk setiap ${gold} permata emas.`,
      },
      min: 4.8,
      sfx: [{ at: 1.4, kind: "pop" }, { at: 2.7, kind: "pop", step: 5 }],
    },
    {
      id: "half",
      say: {
        en: `Easy! I'll split them in half: ${crown.all / 2} blue and ${crown.all / 2} gold.`,
        id: `Gampang! Kubagi dua saja: ${crown.all / 2} biru dan ${crown.all / 2} emas.`,
      },
      min: 5.4,
      sfx: [{ at: 0.4, kind: "zip" }, { at: 2.6, kind: "whoosh" }],
    },
    {
      id: "broken",
      say: {
        en: "Oh no! The gold gems ran out, and some blue ones are left over. The crown stays dark.",
        id: "Aduh! Permata emasnya habis, tapi yang biru masih tersisa. Mahkotanya tetap gelap.",
      },
      sfx: [{ at: 0.2, kind: "oops" }],
    },
    {
      id: "why",
      say: {
        en: "So half and half is wrong. How many of each color do we need?",
        id: "Jadi, dibagi dua itu salah. Berapa banyak yang biru, dan berapa yang emas?",
      },
      sfx: [{ at: 0.3, kind: "whoosh" }],
    },
    {
      id: "units",
      say: {
        en: `Let's draw it! Blue gets ${blue} equal boxes, and gold gets ${gold}. We call each box a unit.`,
        id: `Ayo kita gambar! Biru dapat ${blue} kotak sama besar, emas dapat ${gold}. Satu kotak disebut 1 unit.`,
      },
      min: 6.4,
      sfx: [
        ...count(blue).map((i) => ({ at: 1.5 + i * 0.25, kind: "pop" as const, step: i })),
        ...count(gold).map((i) => ({ at: 3 + i * 0.2, kind: "pop" as const, step: i + blue })),
      ],
    },
    {
      id: "same",
      say: {
        en: `Every unit holds the same number of gems, and all ${crown.all} gems must fit.`,
        id: `Isi setiap unit harus sama banyak, dan semua ${crown.all} permata harus masuk.`,
      },
      sfx: [{ at: 2.6, kind: "idea" }],
    },
    {
      id: "predict",
      turn: true,
      say: {
        en: "How many gems go in ONE unit? Make your best guess!",
        id: "Berapa permata di dalam SATU unit? Coba tebak!",
      },
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "predicted",
      say: {
        en: `${WORDS.en[crown.one]}? Good thinking! Let's share out the gems and make sure.`,
        id: `${WORDS.id[crown.one]}? Pemikiran bagus! Ayo bagikan permatanya untuk memastikan.`,
      },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "share",
      turn: true,
      say: {
        en: "Put one gem in every unit until the tray is empty, then test the crown!",
        id: "Bagikan satu permata ke setiap unit sampai nampannya kosong, lalu uji mahkotanya!",
      },
    },
    {
      id: "shared",
      say: {
        en: `All shared! ${blue} plus ${gold} is ${units} units, and ${crown.all} divided by ${units} is ${crown.one}. One unit is ${crown.one} gems!`,
        id: `Habis terbagi! ${blue} tambah ${gold} ada ${units} unit, dan ${crown.all} dibagi ${units} sama dengan ${crown.one}. Jadi, 1 unit berisi ${crown.one} permata!`,
      },
      min: 6.6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "blue",
      say: {
        en: `Blue has ${blue} units. ${blue} times ${crown.one} is ${blue * crown.one} blue gems.`,
        id: `Biru punya ${blue} unit. ${blue} kali ${crown.one} sama dengan ${blue * crown.one} permata biru.`,
      },
      min: 4.4,
      sfx: [{ at: 1.6, kind: "pop" }],
    },
    {
      id: "gold",
      say: {
        en: `Gold has ${gold} units. ${gold} times ${crown.one} is ${gold * crown.one} gold gems.`,
        id: `Emas punya ${gold} unit. ${gold} kali ${crown.one} sama dengan ${gold * crown.one} permata emas.`,
      },
      min: 4.4,
      sfx: [{ at: 1.6, kind: "pop", step: 5 }],
    },
    {
      id: "glow",
      say: {
        en: `${blue * crown.one} blue and ${gold * crown.one} gold. That makes ${crown.all}, the pattern fits, and the crown glows!`,
        id: `${blue * crown.one} biru dan ${gold * crown.one} emas. Pas ${crown.all}, polanya cocok, dan mahkotanya menyala!`,
      },
      min: 6.4,
      sfx: [{ at: 0.6, kind: "whoosh" }, { at: 3.4, kind: "tada" }],
    },
    {
      id: "second",
      say: {
        en: `Here comes Budi with ${lanterns.all} lanterns! He wants ${red} red ones for every ${green} green ones.`,
        id: `Budi datang membawa ${lanterns.all} lampion! Ia mau ${red} lampion merah untuk setiap ${green} lampion hijau.`,
      },
      min: 6,
      sfx: [{ at: 0.2, kind: "whoosh" }, { at: 3, kind: "pop" }, { at: 4.2, kind: "pop", step: 4 }],
    },
    {
      id: "lanterns",
      turn: true,
      say: {
        en: "This one is all yours! How many lanterns should be red?",
        id: "Yang ini tugasmu! Berapa lampion yang harus berwarna merah?",
      },
    },
    {
      id: "solved",
      say: {
        en: `Yes, ${answer}! ${red} plus ${green} is ${lanternUnits} units. ${lanterns.all} divided by ${lanternUnits} is ${lanterns.one}, and ${red} times ${lanterns.one} is ${answer}!`,
        id: `Betul, ${answer}! ${red} tambah ${green} ada ${lanternUnits} unit. ${lanterns.all} dibagi ${lanternUnits} sama dengan ${lanterns.one}, dan ${red} kali ${lanterns.one} sama dengan ${answer}!`,
      },
      min: 8.4,
      sfx: [{ at: 0.05, kind: "tada" }, { at: 1.4, kind: "pop" }, { at: 3, kind: "pop", step: 3 }, { at: 4.8, kind: "pop", step: 6 }, { at: 5.4, kind: "launch" }],
    },
    {
      id: "name",
      say: {
        en: "This is the unit method. Add the units, find one unit, then multiply!",
        id: "Inilah metode unit. Jumlahkan unitnya, cari isi 1 unit, lalu kalikan!",
      },
      min: 6,
      sfx: [{ at: 0.2, kind: "idea" }, { at: 1.6, kind: "pop" }, { at: 2.8, kind: "pop", step: 3 }, { at: 4, kind: "pop", step: 6 }],
    },
    {
      id: "real",
      say: {
        en: "Ratios help in the kitchen, too! You can mix a drink with 1 part syrup and 4 parts water.",
        id: "Rasio juga berguna di dapur! Kamu bisa membuat minuman dari 1 bagian sirop dan 4 bagian air.",
      },
      min: 6.6,
      sfx: [{ at: 0.3, kind: "pop" }, { at: 2.6, kind: "pop", step: 3 }],
    },
    {
      id: "bye",
      say: {
        en: "Remember, count all the units first, then find just one. Happy Galaxy Week! Bye!",
        id: "Ingat, hitung semua unitnya dulu, lalu cari isi satu unit. Selamat Pekan Galaksi! Dadah!",
      },
      sfx: [{ at: 0.4, kind: "tada" }],
    },
  ];
};

const POSES: Record<string, AliPose> = {
  need: { right: 80, look: { x: 1, y: 0.4 } },
  rule: { right: 135, look: { x: 0.9, y: -0.9 } },
  half: { right: 85, look: { x: 1, y: 0.2 } },
  broken: { left: 75, right: 75, mood: "wow", look: { x: 1, y: 0 } },
  why: { left: 135, mood: "puzzled", look: { x: 1, y: 0 } },
  units: { right: 45, look: { x: 0.8, y: 1 } },
  same: { right: 45, look: { x: 0.8, y: 1 } },
  predict: { left: 135, mood: "puzzled", look: { x: 0.8, y: 1 } },
  predicted: { right: 130, look: { x: 1, y: 0.4 } },
  share: { right: 70, look: { x: 1, y: 0.6 } },
  shared: { left: 140, right: 140, look: { x: 0.8, y: 1 } },
  blue: { right: 45, look: { x: 0.8, y: 1 } },
  gold: { right: 45, look: { x: 0.8, y: 1 } },
  glow: { left: 150, right: 150, mood: "wow", look: { x: 1, y: -0.4 } },
  second: { right: 125, look: { x: 1, y: -0.6 } },
  lanterns: { right: 75, look: { x: 1, y: 0 } },
  solved: { left: 150, right: 150, look: { x: 0.8, y: 0.6 } },
  name: { right: 45, look: { x: 0.8, y: 1 } },
  real: { right: 80, look: { x: 1, y: 0.2 } },
};

const BUDI: Record<string, BudiPose> = {
  second: { left: 140 },
  lanterns: { left: 100, mood: "puzzled" },
  solved: { left: 150, right: 150, mood: "wow" },
  name: { left: 45 },
  real: { left: 80 },
  bye: { right: 150, mood: "wow" },
};

/** Picks the hint that fits what the learner probably did with the lanterns. */
function lanternHint({ parts: [red, green], all, one }: Ratio, value: number, misses: number): string {
  if (value > all) return "tooMany";
  if (value === all) return "all";
  if (misses % 3 === 0) return "steps";
  if (value === all / 2) return "half";
  if (value === all / red) return "redOnly";
  if (value === one) return "oneUnit";
  if (value === red + green) return "unitCount";
  if (value === green * one) return "green";
  return "other";
}

function ShareControls({ empty, onShare, onTest }: { empty: boolean; onShare: () => void; onTest: () => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-2 gap-2 px-3 pb-3 short:pb-2 short-wide:grid-cols-1">
      <button type="button" aria-disabled={empty} className={`${KEY} gap-1.5 px-2 text-base leading-tight sm:text-lg ${empty ? "opacity-50" : ""}`} onClick={onShare}>
        <Plus className="h-6 w-6 shrink-0" aria-hidden="true" />
        {t("movie.crown.share")}
      </button>
      <button type="button" className={`inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-[#FBBF24] px-2 text-base font-extrabold leading-tight text-[#111827] hover:bg-[#FDE68A] sm:text-lg ${FOCUS}`} onClick={onTest}>
        <Sparkles className="h-6 w-6 shrink-0" aria-hidden="true" />
        {t("movie.crown.test")}
      </button>
    </div>
  );
}

/** Gems inside one unit, in two rows with room for `max`. The newest one flies in from the tray. */
function UnitGems({ kind, count, max, width, k, from }: { kind: GemKind; count: number; max: number; width: number; k: number; from: { x: number; y: number } }) {
  const columns = max / 2;
  const gap = Math.min(16, (width - 4) / columns);
  const r = Math.min(6.4, gap / 2.3);
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = [((i % columns) - (columns - 1) / 2) * gap, i < columns ? -9 : 10];
    const flying = i === count - 1 && k < 1;
    return flying ? (
      <CrownGem key={i} kind="clear" x={lerp(from.x, x, k)} y={lerp(from.y, y, k) - 30 * k * (1 - k)} r={r} />
    ) : (
      <CrownGem key={i} kind={kind} x={x} y={y} r={r} />
    );
  });
}

type ShareState = { run?: number; each: number; when: number; hinted?: boolean };
type LanternState = { run?: number; typed: string; misses: number };

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps & { version: Version }) {
  const { crown, lanterns } = numbers;
  const [blue, gold] = crown.parts;
  const [red, green] = lanterns.parts;
  const units = unitsOf(crown);
  const lanternUnits = unitsOf(lanterns);
  const half = crown.all / 2;
  const redAnswer = red * lanterns.one;
  const patternAt = (n: number): GemKind => (n % units < blue ? "blue" : "gold");
  /** Blue gems among the first `n` places of the pattern. */
  const bluesIn = (n: number) => Math.floor(n / units) * blue + Math.min(blue, n % units);
  const stuck = stuckAt(crown);
  /** Two or three whole repeats of the pattern in each row of the crown. */
  const crownColumns = units * (units > 7 ? 2 : 3);
  const { t } = useTranslation("academy");
  const [guess, setGuess] = useState<QuizState>({ wrong: [], at: -9 });
  const [share, setShare] = useState<ShareState>({ each: 0, when: -9 });
  const [order, setOrder] = useState<LanternState>({ typed: "", misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const after = (id: string) => at(id) >= 0;

  // Phones held upright have spare room above the crown, so the scene sits a little higher there.
  const lift = Math.min(84, Math.max(0, -view.y - 30) * 0.45);
  const rest: CameraShot = [1, 200, 220 + lift];
  const close: CameraShot = [1.08, 206, 200 + lift];
  const camera = cameraAt({ at, calm }, cues, { hello: rest, need: close, units: rest });

  // --- Challenge 1: guess what one unit holds -------------------------------
  const wrong = guess.run === runs.predict ? guess.wrong : [];
  const lastWrong = now === "predict" ? wrong[wrong.length - 1] : undefined;
  const answer = (value: number) => {
    if (turn !== "predict" || wrong.includes(value)) return;
    if (value === crown.one) {
      solve();
      return;
    }
    setGuess({ run: runs.predict, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(`movie.crown.${value === half ? "notHalf" : value === crown.all / blue ? "notBlueOnly" : "notGoldOnly"}`, { value, all: crown.all, units: crown.all / value, rest: units - 2 }));
  };

  // --- Challenge 2: share the gems, one in every unit at a time --------------
  const shareState: ShareState = share.run === runs.share ? share : { each: 0, when: -9 };
  const each = after("shared") ? crown.one : after("share") ? shareState.each : 0;
  const left = crown.all - each * units;
  const shareOne = () => {
    if (turn !== "share") return;
    if (left === 0) {
      react(t("movie.crown.trayEmpty"));
      return;
    }
    const next = each + 1;
    setShare({ run: runs.share, each: next, when: wall, hinted: shareState.hinted });
    sfx("pop", next);
    // After a hint, every round updates the subtitle, so it never shows an old count.
    if (shareState.hinted) react(t("movie.crown.nowLeft", { count: next, left: left - units }));
    else speak(String(next));
  };
  const testCrown = () => {
    if (turn !== "share") return;
    if (left === 0) {
      solve();
      return;
    }
    setShare({ ...shareState, run: runs.share, hinted: true });
    sfx("oops");
    react(t("movie.crown.stillLeft", { left }));
  };

  // --- Challenge 3: the lanterns --------------------------------------------
  const mine: LanternState = order.run === runs.lanterns ? order : { typed: "", misses: 0 };
  const type = (next: string) => {
    if (turn !== "lanterns") return;
    const typed = next.replace(/^0+(?=\d)/, "");
    if (typed.length > 2) return;
    setOrder({ ...mine, run: runs.lanterns, typed });
    sfx("pop", typed.length * 3);
  };
  const tryLanterns = () => {
    if (turn !== "lanterns") return;
    if (mine.typed === "") {
      react(t("movie.crown.empty"));
      return;
    }
    const value = Number(mine.typed);
    if (value === redAnswer) {
      solve();
      return;
    }
    const misses = mine.misses + 1;
    setOrder({ run: runs.lanterns, typed: "", misses });
    sfx("oops");
    react(t(`movie.crown.lantern.${lanternHint(lanterns, value, misses)}`, { value, all: lanterns.all, red, green, units: lanternUnits }));
  };

  // --- What is on the bench right now ---------------------------------------
  const painted = after("half") ? Math.floor(crown.all * since("half", 0.3, 1.5)) : 0;
  const undo = since("why", 0.1, 0.7);
  const tried = after("half") && undo < 1 ? Math.floor(stuck * since("half", 2.5, 2.3)) : 0;
  const finished = after("glow") ? Math.floor(crown.all * since("glow", 0.6, 2.4)) : 0;
  const lit = since("glow", 3.3, 0.5);
  const flicker = now === "broken" && !calm && at("broken") < 1.2 ? Math.max(0, Math.sin(at("broken") * 26)) * 0.4 : 0;
  const crownPlace = (n: number): GemKind | null => (n < Math.max(tried, finished) ? patternAt(n) : null);
  const trayPlace = (n: number): GemKind | null => {
    if (after("why")) return undo < 0.5 ? (n < half - bluesIn(stuck) ? "blue" : null) : n < left ? "clear" : null;
    if (painted <= n) return "clear";
    // The first half becomes blue and the rest gold. They go to the crown from the end of their row.
    if (n < half) return n < half - bluesIn(tried) ? "blue" : null;
    return n - half < half - (tried - bluesIn(tried)) ? "gold" : null;
  };

  const party = after("second");
  const bench = 1 - since("second", 0, 0.5);
  const arrive = calm ? 1 : easeInOut(since("second", 0.1, 1.2));
  const bright = after("solved") ? Math.floor(lanterns.all * since("solved", 5.4, 1.8)) : 0;
  const lanternKind = (n: number): LanternKind => (n < bright ? (n % lanternUnits < red ? "red" : "green") : "dark");

  // --- The board with the bars ----------------------------------------------
  const flown = calm ? 1 : easeInOut(ramp(wall, shareState.when, 0.5));
  const gemIcon = (kind: GemKind) => <CrownGem kind={kind} r={8} />;
  const lanternIcon = (kind: LanternKind) => <g transform="translate(0 -11)"><Lantern kind={kind} size={1.35} /></g>;
  const crownRows: UnitRow[] = [
    { id: "blue", name: t("movie.crown.blue"), units: blue, color: COLORS.blue, icon: gemIcon("blue"), shown: now === "units" ? Math.floor(blue * since("units", 1.25, blue * 0.25)) : undefined, total: at("blue") > 1.6 ? String(blue * crown.one) : null },
    { id: "gold", name: t("movie.crown.gold"), units: gold, color: COLORS.gold, icon: gemIcon("gold"), shown: now === "units" ? Math.floor(gold * since("units", 2.8, gold * 0.2)) : undefined, total: at("gold") > 1.6 ? String(gold * crown.one) : null },
  ];
  /** A wrong guess fills the units until the gems are used up. Sharing among the gold units only starts there. */
  const guessed = (row: number, unit: number) => {
    const fromGold = lastWrong !== half && lastWrong === crown.all / gold;
    const place = fromGold ? (row === 1 ? unit : gold + unit) : row === 0 ? unit : blue + unit;
    return place < crown.all / lastWrong! ? lastWrong! : 0;
  };
  const crownCell = (row: number, unit: number, width: number): ReactNode => {
    if (now === "same" || now === "predict" || now === "predicted") {
      if (lastWrong === undefined) return <UnitText>?</UnitText>;
      return <UnitText dim={guessed(row, unit) === 0}>{guessed(row, unit)}</UnitText>;
    }
    if (at("glow") > 0.6) return <UnitText>{crown.one}</UnitText>;
    if (each === 0) return null;
    const { x, y } = unitAt(X, crownRows, row, unit);
    const from = { x: X(262) - x, y: 236 - y };
    return <UnitGems kind={row === 0 ? "blue" : "gold"} count={each} max={crown.one} width={width} k={now === "share" ? flown : 1} from={from} />;
  };
  const addUnits = `${blue} + ${gold} = ${units}`;
  const oneUnit = `${crown.all} ÷ ${units} = ${crown.one}`;
  const blueGems = `${blue} × ${crown.one} = ${blue * crown.one}`;
  const crownLine = turn === "share" || now === "share"
    ? <tspan role="status">{t("movie.crown.status", { count: each, left })}</tspan>
    : now === "shared" ? (at("shared") > 1 ? <>{addUnits}{at("shared") > 3 ? <tspan dx="26">{oneUnit}</tspan> : null}</> : null)
    : now === "blue" ? (at("blue") > 1.6 ? blueGems : null)
    : now === "gold" ? (at("gold") > 1.6 ? `${gold} × ${crown.one} = ${gold * crown.one}` : null)
    : now === "glow" ? `${blue * crown.one} + ${gold * crown.one} = ${crown.all}`
    : at("units") > 5 ? t("movie.crown.oneUnit")
    : null;

  const solvedAt = at("solved");
  const showBars = after("solved") || (now === "lanterns" && mine.misses > 0);
  const lanternRows: UnitRow[] = [
    { id: "red", name: t("movie.crown.red"), units: red, color: COLORS.red, icon: lanternIcon("red"), total: solvedAt > 4.8 ? String(redAnswer) : null },
    { id: "green", name: t("movie.crown.green"), units: green, color: COLORS.green, icon: lanternIcon("green") },
  ];
  const lanternLine = solvedAt > 1.4 ? <>{`${red} + ${green} = ${lanternUnits}`}{solvedAt > 3 ? <tspan dx="20">{`${lanterns.all} ÷ ${lanternUnits} = ${lanterns.one}`}</tspan> : null}{solvedAt > 4.8 ? <tspan dx="20">{`${red} × ${lanterns.one} = ${redAnswer}`}</tspan> : null}</> : t("movie.crown.oneUnit");

  const drinkRows: UnitRow[] = [
    { id: "syrup", name: t("movie.crown.syrup"), units: 1, color: COLORS.syrup, icon: <rect x="-7" y="-7" width="14" height="14" rx="3" fill={COLORS.syrup} stroke="#FFFFFF" strokeWidth="1.5" />, shown: at("real") > 2.6 ? 1 : 0 },
    { id: "water", name: t("movie.crown.water"), units: 4, color: COLORS.water, icon: <path d="M0 -9 Q8 1 6 4 A7 7 0 0 1 -6 4 Q-8 1 0 -9 Z" fill={COLORS.water} stroke="#FFFFFF" strokeWidth="1.5" />, shown: Math.floor(4 * since("real", 3.4, 1.6)) },
  ];

  const steps = [
    { from: 1.6, name: t("movie.crown.stepAdd"), sum: addUnits },
    { from: 2.8, name: t("movie.crown.stepOne"), sum: oneUnit },
    { from: 4, name: t("movie.crown.stepMultiply"), sum: blueGems },
  ];

  const idle = turn === "share" && each === 0;
  const jump = (at("glow") > 3.3 && !calm ? Math.abs(Math.sin((at("glow") / 0.5) * Math.PI)) * 14 : 0) + hop("solved", 3) * 0.6;
  const boardOpacity = after("bye") ? 1 - since("bye", 0, 0.4) : since("units", 0.2, 0.5);

  return (
    <SpaceStage view={view} wall={wall} camera={camera} palette={PALETTES.lumina} X={X} planet={{ x: 40, y: 34, scale: 0.55 }}>
      <LuminaCity wall={wall} calm={calm} />

      {bench > 0 ? (
        <g opacity={bench}>
          <g transform={`translate(${X(262)} 206)`}>
            <FestivalCrown
              slots={crown.all}
              columns={crownColumns}
              place={crownPlace}
              size={after("why") && !after("glow") ? 1 - undo : 1}
              lit={Math.max(lit, flicker)}
              wall={wall}
              calm={calm}
              missing={now === "broken" ? stuck : undefined}
            />
          </g>
          {after("rule") ? (
            <g transform={`translate(${X(262)} 72)`}>
              <PatternCard blue={blue} gold={gold} e={at("rule")} />
            </g>
          ) : null}
          <g transform={`translate(${X(262)} 258)`}>
            {turn === "share" ? (
              <SceneButton label={t("movie.crown.tray", { left })} onPress={shareOne}>
                <rect x="-124" y="-48" width="248" height="60" fill="transparent" />
                <GemTray slots={crown.all} columns={crownColumns} place={trayPlace} />
              </SceneButton>
            ) : (
              <GemTray slots={crown.all} columns={crownColumns} place={trayPlace} />
            )}
            {idle ? <HintHand x={60} y={-22} press={calm ? 0 : Math.abs(Math.sin(wall * 2.5))} /> : null}
          </g>
        </g>
      ) : null}

      {party ? (
        <g opacity={since("second", 0.3, 0.6)}>
          <LanternStrings X={X} count={lanterns.all} kind={lanternKind} />
        </g>
      ) : null}
      {party && (now === "second" || now === "lanterns" || now === "solved") ? (
        <g transform={`translate(200 200) scale(${backOut(since("second", 1, 0.4))})`}>
          <rect x="-58" y="-36" width="116" height="72" rx="16" fill={INK} stroke={COLORS.red} strokeWidth="3" />
          <g transform="translate(-32 -18)"><Lantern kind="red" size={1.8} /></g>
          <text x="18" y="12" textAnchor="middle" fontSize="36" fontWeight="800" fill="#FFFFFF" role={turn === "lanterns" ? "status" : undefined}>
            {after("solved") ? redAnswer : turn === "lanterns" && mine.typed ? mine.typed : "?"}
          </text>
        </g>
      ) : null}
      {now === "bye" ? (
        <g transform={`translate(200 ${GROUND + 2}) scale(${0.62 * backOut(since("bye", 0.2, 0.5))})`}>
          <FestivalCrown slots={crown.all} columns={crownColumns} place={patternAt} lit={1} wall={wall} calm={calm} />
        </g>
      ) : null}
      {now === "real" ? (
        <g transform={`translate(200 ${GROUND + 6}) scale(${1.05 * backOut(since("real", 0.2, 0.5))})`}>
          <DrinkGlass parts={since("real", 2.4, 0.8) + 4 * since("real", 3.4, 1.6)} />
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump}>
        {now === "why" ? <PuzzledMarks e={at("why")} wall={calm ? 0 : wall} /> : null}
      </AliActor>
      {party ? (
        <g transform={`translate(${X(328) + (1 - arrive) * 230} ${GROUND + 10 - (arrive < 1 ? Math.abs(Math.sin(arrive * Math.PI * 4)) * 10 : hop("solved", 3) * 0.6)})`}>
          <Budi pose={BUDI[now] ?? {}} wall={wall} calm={calm} dark={0} />
        </g>
      ) : null}

      <Board X={X} opacity={boardOpacity}>
        {!party ? (
          <UnitBars
            X={X}
            rows={crownRows}
            whole={at("units") > 4.2 ? { count: String(crown.all), name: t("movie.crown.gems") } : null}
            line={crownLine}
            cell={crownCell}
          />
        ) : after("real") ? (
          <UnitBars X={X} rows={drinkRows} line={at("real") > 5 ? "1 : 4" : null} />
        ) : after("name") ? (
          steps.map(({ from, name, sum }, i) => (
            <g key={sum} opacity={since("name", from, 0.3)} fontSize="17" fontWeight="800">
              <circle cx={X(28)} cy={329 + i * 39} r="13" fill={COLORS.gold} />
              <text x={X(28)} y={335 + i * 39} textAnchor="middle" fill={INK}>{i + 1}</text>
              <text x={X(28) + 24} y={335 + i * 39} fill="#FFFFFF">{name}</text>
              <text x={X(384)} y={335 + i * 39} textAnchor="end" fill="#FDE68A">{sum}</text>
            </g>
          ))
        ) : showBars ? (
          <UnitBars
            X={X}
            rows={lanternRows}
            whole={{ count: String(lanterns.all), name: t("movie.crown.lanterns") }}
            line={lanternLine}
            cell={() => <UnitText>{solvedAt > 3 ? lanterns.one : "?"}</UnitText>}
          />
        ) : (
          <g textAnchor="middle" fontWeight="800" fill="#FFFFFF">
            <text x={X(200)} y="336" fontSize="22" opacity={since("second", 0.5, 0.4)}>
              {t("movie.crown.allLanterns", { count: lanterns.all })}
            </text>
            {([["red", red, -74, 3], ["green", green, 74, 4.2]] as const).map(([kind, count, x, from]) => (
              <g key={kind} transform={`translate(${X(200) + x} 382)`} opacity={since("second", from, 0.4)}>
                <g transform="translate(-22 -24)"><Lantern kind={kind} size={2.4} /></g>
                <text x="16" y="8" fontSize="36">{count}</text>
                <text y="38" fontSize="14">{t(`movie.crown.${kind}`)}</text>
              </g>
            ))}
            <text x={X(200)} y="392" fontSize="36" opacity={since("second", 4.2, 0.4)}>:</text>
          </g>
        )}
      </Board>

      {turn && controls
        ? createPortal(
            turn === "predict" ? (
              <NumberAnswers options={numbers.guesses} unit={t("movie.crown.gems")} label={(value) => t("movie.crown.guess", { value })} wrong={wrong} onAnswer={answer} />
            ) : turn === "share" ? (
              <ShareControls empty={left === 0} onShare={shareOne} onTest={testCrown} />
            ) : (
              <Keypad
                typed={mine.typed}
                onType={type}
                onSubmit={tryLanterns}
                submitLabel={t("movie.crown.light")}
                deleteLabel={t("movie.crown.delete")}
                icon={<Lightbulb className="h-7 w-7" aria-hidden="true" />}
              />
            ),
            controls
          )
        : null}

      <Confetti e={calm ? 0 : at("glow") - 3.4} x={X(262)} y={130} />
      <Confetti e={calm ? 0 : at("solved") - 7.2} x={200} y={120} />
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = CROWN_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows the pattern, but no amounts, because the learner has to find those.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "rule", at: 4 } };
});

export const FESTIVAL_CROWN_MOVIE: LessonMovie = { ...firstPlay!, replays };
