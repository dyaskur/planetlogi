import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Lightbulb, Plus, Sparkles } from "lucide-react";
import type { AliPose } from "./Ali";
import { FOCUS, KEY, Keypad, NumberAnswers } from "./controls";
import { COLORS, CrownGem, DrinkGlass, FestivalCrown, GemTray, INK, Lantern, LanternStrings, PATTERN, PatternCard, SLOTS, type GemKind, type LanternKind } from "./crownArt";
import { LuminaCity } from "./luminaArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { Confetti, HintHand, SceneButton } from "./props";
import { AliActor, cameraAt, GROUND, PALETTES, PuzzledMarks, sceneClock, SpaceStage, type CameraShot, type QuizState } from "./stage";
import { backOut, easeInOut, lerp, ramp, type MovieCue } from "./timeline";
import { Budi, type BudiPose } from "./twinCrystalsArt";
import { Board, unitAt, UnitBars, UnitText, type UnitRow } from "./unitBars";

/** 3 blue for every 5 gold, 48 in all. One unit is 6, a number that is nowhere in the question. */
const CROWN = { blue: 3, gold: 5, units: 8, one: 6 };
/** 24 is half of 48, and 16 comes from sharing among the blue units only. */
const GUESSES = [24, 6, 16];
/** 4 red for every 3 green, 56 in all. */
const STRING = { red: 4, green: 3, units: 7, all: 56, one: 8, answer: 32 };
/** With 24 of each color, the pattern stops here: 4 whole repeats, then 3 blue and 4 gold. */
const STUCK_AT = 39;

const CUES: MovieCue[] = [
  {
    id: "hello",
    say: {
      en: "Hi, it's Ali! It's Galaxy Week on Planet Lumina, and I get to make the festival crown!",
      id: "Halo, ini Ali! Ini Pekan Galaksi di Planet Lumina, dan aku membuat mahkota festivalnya!",
    },
    sfx: [{ at: 0.2, kind: "whoosh" }],
  },
  {
    id: "need",
    say: {
      en: "The crown needs 48 gems. They are still clear, so I have to color them first.",
      id: "Mahkota ini butuh 48 permata. Permatanya masih bening, jadi harus kuwarnai dulu.",
    },
    sfx: [{ at: 0.4, kind: "pop" }],
  },
  {
    id: "rule",
    say: {
      en: "It only glows with 3 blue gems for every 5 gold gems.",
      id: "Mahkotanya hanya menyala kalau ada 3 permata biru untuk setiap 5 permata emas.",
    },
    min: 4.8,
    sfx: [{ at: 1.4, kind: "pop" }, { at: 2.7, kind: "pop", step: 5 }],
  },
  {
    id: "half",
    say: {
      en: "Easy! I'll split them in half: 24 blue and 24 gold.",
      id: "Gampang! Kubagi dua saja: 24 biru dan 24 emas.",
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
      en: "Let's draw it! Blue gets 3 equal boxes, and gold gets 5. We call each box a unit.",
      id: "Ayo kita gambar! Biru dapat 3 kotak sama besar, emas dapat 5. Satu kotak disebut 1 unit.",
    },
    min: 6.4,
    sfx: [
      ...[0, 1, 2].map((i) => ({ at: 1.5 + i * 0.25, kind: "pop" as const, step: i })),
      ...[0, 1, 2, 3, 4].map((i) => ({ at: 3 + i * 0.2, kind: "pop" as const, step: i + 3 })),
    ],
  },
  {
    id: "same",
    say: {
      en: "Every unit holds the same number of gems, and all 48 gems must fit.",
      id: "Isi setiap unit harus sama banyak, dan semua 48 permata harus masuk.",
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
      en: "Six? Good thinking! Let's share out the gems and make sure.",
      id: "Enam? Pemikiran bagus! Ayo bagikan permatanya untuk memastikan.",
    },
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "share",
    turn: true,
    say: {
      en: "Put one gem in every unit. Keep going until the tray is empty, then test the crown!",
      id: "Masukkan satu permata ke setiap unit. Ulangi sampai nampannya kosong, lalu uji mahkotanya!",
    },
  },
  {
    id: "shared",
    say: {
      en: "All shared! 3 plus 5 is 8 units, and 48 divided by 8 is 6. One unit is 6 gems!",
      id: "Habis terbagi! 3 tambah 5 ada 8 unit, dan 48 dibagi 8 sama dengan 6. Jadi, 1 unit berisi 6 permata!",
    },
    min: 6.6,
    sfx: [{ at: 0.05, kind: "tada" }],
  },
  {
    id: "blue",
    say: {
      en: "Blue has 3 units. 3 times 6 is 18 blue gems.",
      id: "Biru punya 3 unit. 3 kali 6 sama dengan 18 permata biru.",
    },
    min: 4.4,
    sfx: [{ at: 1.6, kind: "pop" }],
  },
  {
    id: "gold",
    say: {
      en: "Gold has 5 units. 5 times 6 is 30 gold gems.",
      id: "Emas punya 5 unit. 5 kali 6 sama dengan 30 permata emas.",
    },
    min: 4.4,
    sfx: [{ at: 1.6, kind: "pop", step: 5 }],
  },
  {
    id: "glow",
    say: {
      en: "18 blue and 30 gold. That makes 48, the pattern fits, and the crown glows!",
      id: "18 biru dan 30 emas. Pas 48, polanya cocok, dan mahkotanya menyala!",
    },
    min: 6.4,
    sfx: [{ at: 0.6, kind: "whoosh" }, { at: 3.4, kind: "tada" }],
  },
  {
    id: "second",
    say: {
      en: "Here comes Budi with 56 lanterns! He wants 4 red ones for every 3 green ones.",
      id: "Budi datang membawa 56 lampion! Ia mau 4 lampion merah untuk setiap 3 lampion hijau.",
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
      en: "Yes, 32! 4 plus 3 is 7 units. 56 divided by 7 is 8, and 4 times 8 is 32!",
      id: "Betul, 32! 4 tambah 3 ada 7 unit. 56 dibagi 7 sama dengan 8, dan 4 kali 8 sama dengan 32!",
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

const patternAt = (n: number) => PATTERN[n % PATTERN.length]!;
/** Blue gems among the first `n` places of the pattern. */
const bluesIn = (n: number) => Math.floor(n / 8) * 3 + Math.min(3, n % 8);

/** Picks the hint that fits what the learner probably did with the lanterns. */
function lanternHint(value: number, misses: number): string {
  if (value > STRING.all) return "tooMany";
  if (value === STRING.all) return "all";
  if (misses % 3 === 0) return "steps";
  if (value === STRING.all / 2) return "half";
  if (value === STRING.all / STRING.red) return "redOnly";
  if (value === STRING.one) return "oneUnit";
  if (value === STRING.units) return "unitCount";
  if (value === STRING.all - STRING.answer) return "green";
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

/** Gems inside one unit. The newest one flies in from the tray. */
function UnitGems({ kind, count, k, from }: { kind: GemKind; count: number; k: number; from: { x: number; y: number } }) {
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = [((i % 3) - 1) * 16, i < 3 ? -9 : 10];
    const flying = i === count - 1 && k < 1;
    return flying ? (
      <CrownGem key={i} kind="clear" x={lerp(from.x, x, k)} y={lerp(from.y, y, k) - 30 * k * (1 - k)} r={6.4} />
    ) : (
      <CrownGem key={i} kind={kind} x={x} y={y} r={6.4} />
    );
  });
}

type ShareState = { run?: number; each: number; when: number; hinted?: boolean };
type LanternState = { run?: number; typed: string; misses: number };

function Scene({ at, wall, view, calm, talking, turn, runs, solve, sfx, react, speak, controls }: MovieSceneProps) {
  const { t } = useTranslation("academy");
  const [guess, setGuess] = useState<QuizState>({ wrong: [], at: -9 });
  const [share, setShare] = useState<ShareState>({ each: 0, when: -9 });
  const [order, setOrder] = useState<LanternState>({ typed: "", misses: 0 });
  const { X, now, since, hop } = sceneClock({ at, calm }, CUES, view);
  const after = (id: string) => at(id) >= 0;

  // Phones held upright have spare room above the crown, so the scene sits a little higher there.
  const lift = Math.min(84, Math.max(0, -view.y - 30) * 0.45);
  const rest: CameraShot = [1, 200, 220 + lift];
  const close: CameraShot = [1.08, 206, 200 + lift];
  const camera = cameraAt({ at, calm }, CUES, { hello: rest, need: close, units: rest });

  // --- Challenge 1: guess what one unit holds -------------------------------
  const wrong = guess.run === runs.predict ? guess.wrong : [];
  const lastWrong = now === "predict" ? wrong[wrong.length - 1] : undefined;
  const answer = (value: number) => {
    if (turn !== "predict" || wrong.includes(value)) return;
    if (value === CROWN.one) {
      solve();
      return;
    }
    setGuess({ run: runs.predict, wrong: [...wrong, value], at: wall });
    sfx("oops");
    react(t(value === 24 ? "movie.crown.not24" : "movie.crown.not16"));
  };

  // --- Challenge 2: share the gems, one in every unit at a time --------------
  const shareState: ShareState = share.run === runs.share ? share : { each: 0, when: -9 };
  const each = after("shared") ? CROWN.one : after("share") ? shareState.each : 0;
  const left = SLOTS - each * CROWN.units;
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
    if (shareState.hinted) react(t("movie.crown.nowLeft", { count: next, left: left - CROWN.units }));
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
    if (value === STRING.answer) {
      solve();
      return;
    }
    const misses = mine.misses + 1;
    setOrder({ run: runs.lanterns, typed: "", misses });
    sfx("oops");
    react(t(`movie.crown.lantern.${lanternHint(value, misses)}`, { value }));
  };

  // --- What is on the bench right now ---------------------------------------
  const painted = after("half") ? Math.floor(SLOTS * since("half", 0.3, 1.5)) : 0;
  const undo = since("why", 0.1, 0.7);
  const tried = after("half") && undo < 1 ? Math.floor(STUCK_AT * since("half", 2.5, 2.3)) : 0;
  const finished = after("glow") ? Math.floor(SLOTS * since("glow", 0.6, 2.4)) : 0;
  const lit = since("glow", 3.3, 0.5);
  const flicker = now === "broken" && !calm && at("broken") < 1.2 ? Math.max(0, Math.sin(at("broken") * 26)) * 0.4 : 0;
  const crownPlace = (n: number): GemKind | null => (n < Math.max(tried, finished) ? patternAt(n) : null);
  const trayPlace = (n: number): GemKind | null => {
    if (after("why")) return undo < 0.5 ? (n < 24 - bluesIn(STUCK_AT) ? "blue" : null) : n < left ? "clear" : null;
    if (painted <= n) return "clear";
    // The first 24 become blue and the others gold. They go to the crown from the end of their row.
    if (n < 24) return n < 24 - bluesIn(tried) ? "blue" : null;
    return n - 24 < 24 - (tried - bluesIn(tried)) ? "gold" : null;
  };

  const party = after("second");
  const bench = 1 - since("second", 0, 0.5);
  const arrive = calm ? 1 : easeInOut(since("second", 0.1, 1.2));
  const bright = after("solved") ? Math.floor(STRING.all * since("solved", 5.4, 1.8)) : 0;
  const lanternKind = (n: number): LanternKind => (n < bright ? (n % STRING.units < STRING.red ? "red" : "green") : "dark");

  // --- The board with the bars ----------------------------------------------
  const flown = calm ? 1 : easeInOut(ramp(wall, shareState.when, 0.5));
  const gemIcon = (kind: GemKind) => <CrownGem kind={kind} r={8} />;
  const lanternIcon = (kind: LanternKind) => <g transform="translate(0 -11)"><Lantern kind={kind} size={1.35} /></g>;
  const crownRows: UnitRow[] = [
    { id: "blue", name: t("movie.crown.blue"), units: CROWN.blue, color: COLORS.blue, icon: gemIcon("blue"), shown: now === "units" ? Math.floor(4 * since("units", 1.25, 1)) - (since("units", 1.25, 1) >= 1 ? 1 : 0) : undefined, total: at("blue") > 1.6 ? "18" : null },
    { id: "gold", name: t("movie.crown.gold"), units: CROWN.gold, color: COLORS.gold, icon: gemIcon("gold"), shown: now === "units" ? Math.floor(5 * since("units", 2.8, 1)) : undefined, total: at("gold") > 1.6 ? "30" : null },
  ];
  /** A wrong guess fills the units until the 48 gems are used up. */
  const guessed = (row: number, unit: number) => ((row === 0 ? unit : CROWN.blue + unit) < SLOTS / lastWrong! ? lastWrong! : 0);
  const crownCell = (row: number, unit: number): ReactNode => {
    if (now === "same" || now === "predict" || now === "predicted") {
      if (lastWrong === undefined) return <UnitText>?</UnitText>;
      return <UnitText dim={guessed(row, unit) === 0}>{guessed(row, unit)}</UnitText>;
    }
    if (at("glow") > 0.6) return <UnitText>{CROWN.one}</UnitText>;
    if (each === 0) return null;
    const { x, y } = unitAt(X, crownRows, row, unit);
    const from = { x: X(262) - x, y: 236 - y };
    return <UnitGems kind={row === 0 ? "blue" : "gold"} count={each} k={now === "share" ? flown : 1} from={from} />;
  };
  const crownLine = turn === "share" || now === "share"
    ? <tspan role="status">{t("movie.crown.status", { count: each, left })}</tspan>
    : now === "shared" ? (at("shared") > 1 ? <>3 + 5 = 8{at("shared") > 3 ? <tspan dx="26">48 ÷ 8 = 6</tspan> : null}</> : null)
    : now === "blue" ? (at("blue") > 1.6 ? "3 × 6 = 18" : null)
    : now === "gold" ? (at("gold") > 1.6 ? "5 × 6 = 30" : null)
    : now === "glow" ? "18 + 30 = 48"
    : at("units") > 5 ? t("movie.crown.oneUnit")
    : null;

  const solvedAt = at("solved");
  const showBars = after("solved") || (now === "lanterns" && mine.misses > 0);
  const lanternRows: UnitRow[] = [
    { id: "red", name: t("movie.crown.red"), units: STRING.red, color: COLORS.red, icon: lanternIcon("red"), total: solvedAt > 4.8 ? "32" : null },
    { id: "green", name: t("movie.crown.green"), units: STRING.green, color: COLORS.green, icon: lanternIcon("green") },
  ];
  const lanternLine = solvedAt > 1.4 ? <>4 + 3 = 7{solvedAt > 3 ? <tspan dx="20">56 ÷ 7 = 8</tspan> : null}{solvedAt > 4.8 ? <tspan dx="20">4 × 8 = 32</tspan> : null}</> : t("movie.crown.oneUnit");

  const drinkRows: UnitRow[] = [
    { id: "syrup", name: t("movie.crown.syrup"), units: 1, color: COLORS.syrup, icon: <rect x="-7" y="-7" width="14" height="14" rx="3" fill={COLORS.syrup} stroke="#FFFFFF" strokeWidth="1.5" />, shown: at("real") > 2.6 ? 1 : 0 },
    { id: "water", name: t("movie.crown.water"), units: 4, color: COLORS.water, icon: <path d="M0 -9 Q8 1 6 4 A7 7 0 0 1 -6 4 Q-8 1 0 -9 Z" fill={COLORS.water} stroke="#FFFFFF" strokeWidth="1.5" />, shown: Math.floor(4 * since("real", 3.4, 1.6)) },
  ];

  const steps = [
    { from: 1.6, name: t("movie.crown.stepAdd"), sum: "3 + 5 = 8" },
    { from: 2.8, name: t("movie.crown.stepOne"), sum: "48 ÷ 8 = 6" },
    { from: 4, name: t("movie.crown.stepMultiply"), sum: "3 × 6 = 18" },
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
              place={crownPlace}
              size={after("why") && !after("glow") ? 1 - undo : 1}
              lit={Math.max(lit, flicker)}
              wall={wall}
              calm={calm}
              missing={now === "broken" ? STUCK_AT : undefined}
            />
          </g>
          {after("rule") ? (
            <g transform={`translate(${X(262)} 72)`}>
              <PatternCard e={at("rule")} />
            </g>
          ) : null}
          <g transform={`translate(${X(262)} 258)`}>
            {turn === "share" ? (
              <SceneButton label={t("movie.crown.tray", { left })} onPress={shareOne}>
                <rect x="-124" y="-48" width="248" height="60" fill="transparent" />
                <GemTray place={trayPlace} />
              </SceneButton>
            ) : (
              <GemTray place={trayPlace} />
            )}
            {idle ? <HintHand x={60} y={-22} press={calm ? 0 : Math.abs(Math.sin(wall * 2.5))} /> : null}
          </g>
        </g>
      ) : null}

      {party ? (
        <g opacity={since("second", 0.3, 0.6)}>
          <LanternStrings X={X} kind={lanternKind} />
        </g>
      ) : null}
      {party && (now === "second" || now === "lanterns" || now === "solved") ? (
        <g transform={`translate(200 200) scale(${backOut(since("second", 1, 0.4))})`}>
          <rect x="-58" y="-36" width="116" height="72" rx="16" fill={INK} stroke={COLORS.red} strokeWidth="3" />
          <g transform="translate(-32 -18)"><Lantern kind="red" size={1.8} /></g>
          <text x="18" y="12" textAnchor="middle" fontSize="36" fontWeight="800" fill="#FFFFFF" role={turn === "lanterns" ? "status" : undefined}>
            {after("solved") ? STRING.answer : turn === "lanterns" && mine.typed ? mine.typed : "?"}
          </text>
        </g>
      ) : null}
      {now === "bye" ? (
        <g transform={`translate(200 ${GROUND + 2}) scale(${0.62 * backOut(since("bye", 0.2, 0.5))})`}>
          <FestivalCrown place={patternAt} lit={1} wall={wall} calm={calm} />
        </g>
      ) : null}
      {now === "real" ? (
        <g transform={`translate(200 ${GROUND + 6}) scale(${1.05 * backOut(since("real", 0.2, 0.5))})`}>
          <DrinkGlass parts={since("real", 2.4, 0.8) + 4 * since("real", 3.4, 1.6)} />
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={CUES} poses={POSES} now={now} X={X} jump={jump}>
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
            whole={at("units") > 4.2 ? { count: String(SLOTS), name: t("movie.crown.gems") } : null}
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
            whole={{ count: String(STRING.all), name: t("movie.crown.lanterns") }}
            line={lanternLine}
            cell={() => <UnitText>{solvedAt > 3 ? STRING.one : "?"}</UnitText>}
          />
        ) : (
          <g textAnchor="middle" fontWeight="800" fill="#FFFFFF">
            <text x={X(200)} y="336" fontSize="22" opacity={since("second", 0.5, 0.4)}>
              {t("movie.crown.allLanterns", { count: STRING.all })}
            </text>
            {([["red", STRING.red, -74, 3], ["green", STRING.green, 74, 4.2]] as const).map(([kind, count, x, from]) => (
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
              <NumberAnswers options={GUESSES} unit={t("movie.crown.gems")} label={(value) => t("movie.crown.guess", { value })} wrong={wrong} onAnswer={answer} />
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

export const FESTIVAL_CROWN_MOVIE: LessonMovie = { cues: CUES, Scene, poster: { cue: "glow", at: 4.2 } };
