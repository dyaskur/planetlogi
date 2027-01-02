import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Equal } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { AliPose } from "./Ali";
import { FOCUS, TapHere } from "./answerButtons";
import { biggestFirst, COIN_VALUES, INK_COLOR, runningTotals, sumOf } from "./coinMath";
import { CafeRobot, CafeRoof, Coin, CoinIcons, CometJuice, MoonMuffin, PriceTag, Tray } from "./coinsArt";
import type { LessonMovie, MovieSceneProps } from "./MoviePlayer";
import { word } from "./numberWords";
import { BigText, Confetti } from "./props";
import { AliActor, PALETTES, sceneClock, SpaceStage } from "./stage";
import { backOut, bounce, clamp01, easeInOut, lerp, ramp, type MovieCue } from "./timeline";

type Pile = { value: number; count: number };
type Numbers = {
  /** Which pile is worth more? They can be worth the same. */
  piles: readonly [Pile, Pile];
  /** Ali's coins, in the order they fall out of the purse. Together they pay for the muffin. */
  coins: readonly number[];
  /** Coins the learner counts alone. */
  purse: readonly number[];
  /** The right total, the number of coins, and totals that miss a coin or count one twice. */
  choices: readonly [number, number, number, number];
};

const pile = (value: number, count: number): Pile => ({ value, count });
const worth = ({ value, count }: Pile) => value * count;

/** What the juice costs. Every purse has enough for it. */
export const JUICE_PRICE = 25;

/**
 * The first play always has the first numbers. "Watch again" goes on to the next ones. The pile with more coins is
 * never worth more, and once both piles are worth the same.
 */
export const CAFE_NUMBERS: readonly Numbers[] = [
  { piles: [pile(10, 1), pile(1, 5)], coins: [1, 10, 5, 10, 1], purse: [5, 1, 10, 1, 10, 5, 1], choices: [7, 28, 33, 43] },
  { piles: [pile(1, 4), pile(5, 1)], coins: [5, 1, 1, 10, 5, 1], purse: [1, 10, 1, 5, 10, 1, 10, 1], choices: [39, 8, 44, 34] },
  { piles: [pile(5, 2), pile(10, 1)], coins: [10, 1, 5, 10, 1, 10], purse: [5, 1, 5, 1, 10, 1, 5, 1], choices: [24, 29, 34, 8] },
];

const pileText = (locale: Locale, { value, count }: Pile) => (locale === "en" ? `${word("en", count)} ${value}-coin${count === 1 ? "" : "s"}` : `${word("id", count)} koin ${value}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const countOf = (coins: readonly number[], value: number) => coins.filter((coin) => coin === value).length;

/** When Ali shows the step of each coin, from 1 to 10. */
const STEP_TIMES = [0.6, 2.8, 5.2];

const buildCues = ({ piles, coins, purse }: Numbers, again: boolean): MovieCue[] => {
  const price = sumOf(coins);
  const totals = runningTotals(biggestFirst(coins));
  const [one, other] = piles;
  const same = worth(one) === worth(other);
  const [rich, poor] = worth(one) >= worth(other) ? [one, other] : [other, one];
  const groups = (locale: Locale) => COIN_VALUES.map((value) => (locale === "en" ? `${word("en", countOf(purse, value))} ${value}${countOf(purse, value) === 1 ? "" : "s"}` : `${word("id", countOf(purse, value))} koin ${value}`));
  const [tensEn, fivesEn, onesEn] = groups("en");
  const [tensId, fivesId, onesId] = groups("id");
  return [
    {
      id: "hello",
      say: again
        ? { en: "Hi again, it's Ali! I'm back at the Orbit Cafe, and today the prices are new!", id: "Assalamualaikum, ini Ali lagi! Aku ke Kafe Orbit lagi, dan hari ini harganya baru!" }
        : { en: "Hi, it's Ali! Flying makes me hungry. Let's stop at the Orbit Cafe!", id: "Assalamualaikum, ini Ali! Terbang membuatku lapar. Ayo mampir ke Kafe Orbit!" },
      sfx: [{ at: 0.2, kind: "whoosh" }],
    },
    {
      id: "price",
      say: { en: `One moon muffin, please! It costs ${price} credits.`, id: `Aku mau satu muffin bulan! Harganya ${price} kredit.` },
      sfx: [{ at: 0.4, kind: "pop" }],
    },
    {
      id: "coins",
      say: { en: "Here are my coins. The number on a coin tells you how much it is worth.", id: "Ini koin-koinku. Angka di koin menunjukkan nilainya." },
      min: 5.4,
      sfx: coins.map((_, i) => ({ at: 0.3 + i * 0.25, kind: "pop" as const, step: i })),
    },
    {
      id: "guess",
      turn: true,
      say: {
        en: `Which is worth more: ${pileText("en", one)} or ${pileText("en", other)}? Make a guess!`,
        id: `Mana yang nilainya lebih besar: ${pileText("id", one)} atau ${pileText("id", other)}? Coba tebak!`,
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "guessYes",
      say: same
        ? {
            en: `Yes, they are worth the same! ${capital(pileText("en", one))} make ${worth(one)}, just like ${pileText("en", other)}.`,
            id: `Betul, nilainya sama! ${capital(pileText("id", one))} jadi ${worth(one)}, sama seperti ${pileText("id", other)}.`,
          }
        : {
            en: `Yes! ${capital(pileText("en", rich))} is worth ${worth(rich)}. ${capital(pileText("en", poor))} are worth only ${worth(poor)}.`,
            id: `Betul! ${capital(pileText("id", rich))} nilainya ${worth(rich)}. ${capital(pileText("id", poor))} nilainya hanya ${worth(poor)}.`,
          },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "worth",
      say: { en: "So don't just count the coins. Look at how much each one is worth!", id: "Jadi, jangan hanya menghitung banyak koinnya. Lihat nilai setiap koin!" },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "steps",
      say: {
        en: "For a 1-coin, I count on one step. For a 5-coin, I jump five steps. And for a 10-coin, ten!",
        id: "Untuk koin 1, aku maju satu langkah. Untuk koin 5, aku lompat lima langkah. Untuk koin 10, sepuluh!",
      },
      min: 7.4,
      sfx: STEP_TIMES.map((at, i) => ({ at, kind: "zip" as const, step: i * 3 })),
    },
    {
      id: "how",
      say: { en: "Now let's pay! I start with the coin that is worth the most, and count on.", id: "Sekarang ayo bayar! Aku mulai dari koin yang nilainya paling besar, lalu hitung maju." },
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "pay",
      turn: true,
      say: { en: "Your turn! Tap the coin that is worth the most.", id: "Giliranmu! Ketuk koin yang nilainya paling besar." },
    },
    {
      id: "paid",
      say: { en: `${totals.join(", ")}! That is exactly ${price} credits. Yum, thank you!`, id: `${totals.join(", ")}! Pas ${price} kredit. Nyam, terima kasih!` },
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "friend",
      say: { en: `My friend Rina wants a comet juice. It costs ${JUICE_PRICE} credits.`, id: `Temanku Rina mau jus komet. Harganya ${JUICE_PRICE} kredit.` },
      sfx: [{ at: 0.3, kind: "pop" }],
    },
    {
      id: "alone",
      turn: true,
      say: { en: "These are Rina's coins. This one is all yours! How many credits are they worth?", id: "Ini koin Rina, dan ini tugasmu sendiri! Berapa kredit nilai semuanya?" },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "aloneYes",
      say: {
        en: `Yes, ${sumOf(purse)}! ${capital(tensEn!)}, ${fivesEn}, and ${onesEn}. That's enough for the juice!`,
        id: `Betul, ${sumOf(purse)}! ${capital(tensId!)}, ${fivesId}, dan ${onesId}. Cukup untuk jusnya!`,
      },
      min: 6,
      sfx: [{ at: 0.05, kind: "tada" }],
    },
    {
      id: "rule",
      say: { en: "So remember: read the number, start with the biggest, and count on!", id: "Jadi ingat ya: baca angkanya, mulai dari yang terbesar, lalu hitung maju!" },
      min: 5.6,
      sfx: [0.8, 2.2, 3.7].map((at, i) => ({ at, kind: "pop" as const, step: i * 2 })),
    },
    {
      id: "real",
      say: {
        en: "Real money works the same way. One 1,000-rupiah coin is worth more than five 100-rupiah coins!",
        id: "Uang sungguhan juga begitu. Satu koin 1.000 rupiah nilainya lebih besar dari lima koin 100 rupiah!",
      },
      sfx: [{ at: 0.3, kind: "idea" }],
    },
    {
      id: "bye",
      say: { en: "Ask a grown-up if you can count some real coins. Bye!", id: "Minta izin orang dewasa untuk menghitung koin sungguhan, ya. Dadah!" },
      sfx: [{ at: 0.3, kind: "tada" }],
    },
  ];
};

const COUNTER_Y = 234;
const TRAY = { x: 258, y: 348, w: 272, h: 124 };
const MIDDLE_X = 258;

const TO_COUNTER = { x: 1, y: -0.2 };
const TO_TRAY = { x: 1, y: 0.8 };
const POSES: Record<string, AliPose> = {
  price: { right: 115, mood: "wow", look: TO_COUNTER },
  coins: { right: 55, look: TO_TRAY },
  guess: { left: 140, mood: "puzzled", look: TO_TRAY },
  guessYes: { left: 145, right: 145, mood: "wow", look: TO_TRAY },
  worth: { right: 130, look: TO_TRAY },
  steps: { right: 75, look: TO_TRAY },
  how: { right: 70, look: TO_TRAY },
  pay: { right: 55, look: TO_TRAY },
  paid: { left: 150, right: 95, mood: "wow", look: TO_COUNTER },
  friend: { right: 110, look: TO_COUNTER },
  alone: { right: 55, look: TO_TRAY },
  aloneYes: { left: 150, right: 150, mood: "wow", look: TO_TRAY },
  rule: { right: 130, look: TO_TRAY },
  real: { right: 70, look: TO_TRAY },
};

/** Which pile the learner thinks is worth more. */
type Guess = "first" | "second" | "same";
type Tries<T> = { run?: number; wrong: T[] };
/** `paid` counts the coins whose total the learner has found. With `dropped`, one more coin lies there and waits for it. */
type Paying = { run?: number; paid: number; dropped: boolean; wrong: number[] };

export const rightGuess = ([first, second]: readonly [Pile, Pile]): Guess => (worth(first) === worth(second) ? "same" : worth(first) > worth(second) ? "first" : "second");

/** Picks the hint for a wrong guess about two piles. */
export function guessHint(guess: Guess, [first, second]: readonly [Pile, Pile]) {
  if (guess === "same") return "notSame";
  const [picked, left] = guess === "first" ? [first, second] : [second, first];
  return picked.count > left.count ? "moreCoins" : "bigNumber";
}

/** Picks the hint for a wrong total of Rina's coins. */
export function totalHint(value: number, purse: readonly number[]) {
  if (value === purse.length) return "howMany";
  return value < sumOf(purse) ? "tooLittle" : "tooMuch";
}

const choiceLook = (off: boolean) => (off ? "border-2 border-slate-500 bg-slate-800 text-slate-300" : "bg-[#FDE68A] text-[#111827] hover:bg-white");

function PileControls({ piles, wrong, onGuess }: { piles: readonly [Pile, Pile]; wrong: Guess[]; onGuess: (guess: Guess) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-2 px-3 pb-3 short:pb-2 short-wide:gap-1.5">
      <TapHere />
      {(["first", "same", "second"] as const).map((guess) => {
        const off = wrong.includes(guess);
        const own = guess === "same" ? null : piles[guess === "first" ? 0 : 1];
        const name = own ? t("movie.orbitCafe.pile", { count: own.count, value: own.value }) : t("movie.orbitCafe.same");
        return (
          <button
            key={guess}
            type="button"
            aria-disabled={off}
            aria-label={name}
            onClick={() => onGuess(guess)}
            className={`flex min-h-20 min-w-12 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-sm font-extrabold leading-tight ${FOCUS} ${choiceLook(off)}`}
          >
            {own ? <CoinIcons value={own.value} count={own.count} dim={off} /> : <Equal className="h-8 w-8" strokeWidth={4} aria-hidden="true" />}
            <span className={off ? "line-through decoration-2" : ""}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}

function CoinControls({ left, onDrop }: { left: (value: number) => number; onDrop: (value: number) => void }) {
  const { t } = useTranslation("academy");
  return (
    <div className="mx-auto grid max-w-xl grid-cols-3 gap-2 px-3 pb-3 short:pb-2">
      <TapHere buttons />
      {[...COIN_VALUES].reverse().map((value) => {
        const count = left(value);
        return (
          <button
            key={value}
            type="button"
            disabled={count === 0}
            aria-label={t("movie.orbitCafe.coinLeft", { value, count })}
            onClick={() => onDrop(value)}
            className={`flex min-h-14 min-w-12 items-center justify-center gap-1.5 rounded-2xl bg-[#FDE68A] text-lg font-extrabold text-[#111827] hover:bg-white disabled:cursor-not-allowed disabled:opacity-35 short:min-h-12 ${FOCUS}`}
          >
            <svg viewBox="-24 -24 48 48" className="h-11 w-11" aria-hidden="true">
              <Coin value={value} />
            </svg>
            <span>× {count}</span>
          </button>
        );
      })}
    </div>
  );
}

function TotalControls({ options, wrong, onPick }: { options: readonly number[]; wrong: number[]; onPick: (value: number) => void }) {
  return (
    <div className={`mx-auto grid max-w-xl gap-2 px-3 pb-3 short:pb-2 ${options.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
      <TapHere />
      {options.map((value) => {
        const off = wrong.includes(value);
        return (
          <button key={value} type="button" aria-disabled={off} onClick={() => onPick(value)} className={`min-h-14 min-w-12 rounded-2xl text-2xl font-extrabold short:min-h-12 ${FOCUS} ${choiceLook(off)} ${off ? "line-through decoration-4" : ""}`}>
            {value}
          </button>
        );
      })}
    </div>
  );
}

type Version = { numbers: Numbers; cues: MovieCue[] };

function Scene({ version: { numbers, cues }, at, wall, view, calm, talking, turn, runs, solve, sfx, react, controls }: MovieSceneProps & { version: Version }) {
  const { t } = useTranslation("academy");
  const { piles, coins, purse, choices } = numbers;
  const order = biggestFirst(coins);
  const totals = runningTotals(order);
  const price = sumOf(coins);
  const [guessed, setGuessed] = useState<Tries<Guess>>({ wrong: [] });
  const [paying, setPaying] = useState<Paying & { at?: number }>({ paid: 0, dropped: false, wrong: [] });
  const [aloneTries, setAloneTries] = useState<Tries<number>>({ wrong: [] });
  const { X, now, since, hop } = sceneClock({ at, calm }, cues, view);
  const after = (id: string) => at(id) >= 0;
  /** A movement that ends at once with reduced motion. */
  const glide = (id: string, from: number, length: number) => (calm ? (at(id) >= from ? 1 : 0) : easeInOut(since(id, from, length)));
  const shown = (id: string, from = 0, length = 0.4) => (calm ? (at(id) >= from ? 1 : 0) : since(id, from, length));

  // --- Challenge 1: which pile is worth more? --------------------------------
  const wrongGuesses = guessed.run === runs.guess ? guessed.wrong : [];
  const guess = (value: Guess) => {
    if (turn !== "guess") return;
    if (value === rightGuess(piles)) {
      solve();
      return;
    }
    if (!wrongGuesses.includes(value)) setGuessed({ run: runs.guess, wrong: [...wrongGuesses, value] });
    sfx("oops");
    react(t(`movie.orbitCafe.guess.${guessHint(value, piles)}`));
  };

  // --- Challenge 2: pay and count on -----------------------------------------
  const mine: Paying & { at?: number } = paying.run === runs.pay ? paying : { run: runs.pay, paid: 0, dropped: false, wrong: [] };
  const before = mine.paid === 0 ? 0 : totals[mine.paid - 1]!;
  const coin = order[mine.paid] ?? 1;
  const left = (value: number) => countOf(order.slice(mine.paid), value);
  const drop = (value: number) => {
    if (turn !== "pay" || mine.dropped) return;
    if (value !== coin) {
      sfx("oops");
      react(t("movie.orbitCafe.pay.biggest"));
      return;
    }
    setPaying({ ...mine, dropped: true, wrong: [], at: wall });
    sfx("zip", mine.paid);
    const line = mine.paid === 0 ? t("movie.orbitCafe.pay.first") : t("movie.orbitCafe.pay.countOn", { total: before, value });
    react(line, line);
  };
  const addUp = (value: number) => {
    if (turn !== "pay" || !mine.dropped) return;
    if (value !== before + coin) {
      if (!mine.wrong.includes(value)) setPaying({ ...mine, wrong: [...mine.wrong, value] });
      sfx("oops");
      react(value === before + 1 ? t("movie.orbitCafe.pay.asOne", { value: coin }) : t("movie.orbitCafe.pay.otherCoin", { added: value - before, value: coin }));
      return;
    }
    setPaying({ ...mine, paid: mine.paid + 1, dropped: false, wrong: [] });
    if (mine.paid + 1 === order.length) {
      solve();
      return;
    }
    sfx("pop", mine.paid * 2);
    const line = t("movie.orbitCafe.pay.next", { total: value });
    react(line, line);
  };

  // --- Challenge 3: Rina's coins ---------------------------------------------
  const wrongTotals = aloneTries.run === runs.alone ? aloneTries.wrong : [];
  const pickTotal = (value: number) => {
    if (turn !== "alone") return;
    if (value === sumOf(purse)) {
      solve();
      return;
    }
    if (!wrongTotals.includes(value)) setAloneTries({ run: runs.alone, wrong: [...wrongTotals, value] });
    sfx("oops");
    react(t(`movie.orbitCafe.alone.${totalHint(value, purse)}`, { value }));
  };

  // --- What lies on the tray -------------------------------------------------
  const slotX = (i: number, count: number, gap = Math.min(48, 258 / count)) => (i - (count - 1) / 2) * gap;
  const coinFall = (id: string, i: number) => (calm ? (after(id) ? 1 : 0) : ramp(at(id), 0.2 + i * 0.25, 0.45));
  const onTray = after("paid") ? order.length : after("pay") ? mine.paid + (mine.dropped ? 1 : 0) : 0;
  const known = after("paid") ? order.length : mine.paid;
  const display = after("friend") ? "0" : after("paid") ? String(price) : turn === "pay" ? (mine.dropped ? "?" : String(before)) : "0";
  const jump = hop("guessYes", 3) + hop("paid", 3) + hop("aloneYes", 4);
  const eaten = glide("paid", 0.6, 1);
  const served = glide("aloneYes", 2.6, 1);
  const middle = X(MIDDLE_X);
  const trayX = X(TRAY.x);
  const aliHand = X(72) + 50;
  const showing = (["price", "coins", "guess", "guessYes", "worth", "steps", "how", "pay"] as const).some((id) => now === id) || now === "hello";
  const rules = ["read", "biggest", "countOn"] as const;
  const number = (value: number) => t("movie.orbitCafe.rupiah", { value: value === 1000 ? t("movie.orbitCafe.thousand") : String(value) });

  const pileCoins = ({ value, count }: Pile, x: number) =>
    Array.from({ length: count }, (_, i) => {
      const perRow = count > 3 ? Math.ceil(count / 2) : count;
      const row = Math.floor(i / perRow);
      const inRow = row === 0 ? perRow : count - perRow;
      return (
        <g key={i} transform={`translate(${x + ((i % perRow) - (inRow - 1) / 2) * 40} ${(count > perRow ? row * 38 - 31 : -14)})`}>
          <Coin value={value} />
        </g>
      );
    });

  return (
    <SpaceStage view={view} wall={wall} camera={[1, 200, 220]} palette={PALETTES.violet} X={X} planet={{ x: 56, y: 58, scale: 0.62 }}>
      <CafeRoof x={middle - 134} w={268} name={t("movie.orbitCafe.name")} />
      <g transform={`translate(${middle + 84} ${COUNTER_Y + 2})`}>
        <CafeRobot happy={["hello", "guessYes", "paid", "aloneYes", "bye"].includes(now)} wall={wall} calm={calm} />
      </g>

      {/* Counter with the coin machine */}
      <rect x={middle - 134} y={COUNTER_Y} width="268" height="56" rx="6" fill="#4338CA" stroke="#818CF8" strokeWidth="2.5" />
      <rect x={middle - 140} y={COUNTER_Y - 6} width="280" height="13" rx="5" fill="#A5B4FC" />
      <g transform={`translate(${middle - 78} ${COUNTER_Y - 6})`}>
        <rect x="-42" y="-84" width="84" height="84" rx="12" fill="#475569" stroke="#CBD5E1" strokeWidth="2.5" />
        <rect x="-16" y="-92" width="32" height="9" rx="4" fill={INK_COLOR} stroke="#CBD5E1" strokeWidth="2" />
        <rect x="-33" y="-72" width="66" height="44" rx="8" fill={INK_COLOR} stroke="#34D399" strokeWidth="2.5" />
        <text y="-49" textAnchor="middle" dominantBaseline="central" fontSize="27" fontWeight="800" fill="#6EE7B7" role={turn === "pay" ? "status" : undefined}>
          {display}
        </text>
        <text y="-13" textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="800" fill="#FFFFFF">
          {t("movie.orbitCafe.credits")}
        </text>
      </g>

      {/* The muffin, then the juice */}
      {showing || now === "paid" ? (
        <g opacity={now === "hello" ? 0 : 1}>
          <g transform={`translate(${lerp(middle + 6, aliHand, eaten)} ${lerp(COUNTER_Y - 6, 236, eaten)}) scale(${lerp(1, 0.75, eaten)})`}>
            <MoonMuffin />
          </g>
          {now === "paid" ? null : (
            <g transform={`translate(${middle + 6} ${COUNTER_Y + 10}) scale(${calm ? 1 : backOut(since("price", 0.3, 0.4)) || 0.001})`}>
              <PriceTag text={t("movie.orbitCafe.price", { count: price })} />
            </g>
          )}
        </g>
      ) : null}
      {after("friend") && !after("rule") ? (
        <g>
          <g transform={`translate(${lerp(middle + 6, aliHand, served)} ${lerp(COUNTER_Y - 6, 236, served)}) scale(${lerp(1, 0.75, served)})`} opacity={shown("friend", 0.1)}>
            <CometJuice />
          </g>
          {served > 0 ? null : (
            <g transform={`translate(${middle + 6} ${COUNTER_Y + 10})`} opacity={shown("friend", 0.1)}>
              <PriceTag text={t("movie.orbitCafe.price", { count: JUICE_PRICE })} />
            </g>
          )}
        </g>
      ) : null}

      {/* Tray in front, where all the coins are shown */}
      {after("coins") && now !== "friend" ? (
        <g transform={`translate(${trayX} ${TRAY.y})`}>
          <Tray w={TRAY.w} h={TRAY.h} />

          {now === "coins" ? (
            <g data-testid="ali-coins">
              {coins.map((value, i) => {
                const k = coinFall("coins", i);
                return k > 0 ? (
                  <g key={i} transform={`translate(${slotX(i, coins.length)} ${-(1 - bounce(k)) * 60}) scale(${coins.length > 5 ? 0.92 : 1})`} opacity={clamp01(k * 4)}>
                    <Coin value={value} />
                  </g>
                ) : null;
              })}
            </g>
          ) : null}

          {now === "guess" || now === "guessYes" || now === "worth" ? (
            <g data-testid="piles">
              <path d="M0 -48 V48" stroke="#A5B4FC" strokeWidth="2.5" strokeDasharray="6 5" />
              {piles.map((own, i) => {
                const x = i === 0 ? -68 : 68;
                const best = after("guessYes") && worth(own) >= worth(piles[1 - i]!);
                return (
                  <g key={i}>
                    {best ? <rect x={x - 62} y="-56" width="124" height="112" rx="12" fill="#34D399" opacity="0.28" /> : null}
                    {pileCoins(own, x)}
                    {after("guessYes") ? (
                      <BigText x={x} y={41} size={25 * (calm ? 1 : backOut(since("guessYes", 0.3 + i * 0.9, 0.4)))} color="#FDE047">
                        {worth(own)}
                      </BigText>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}

          {now === "steps"
            ? [1, 5, 10].map((value, i) => {
                const k = glide("steps", STEP_TIMES[i]!, 0.7);
                const y = i * 38 - 38;
                return (
                  <g key={value} data-testid="coin-steps" transform={`translate(-108 ${y})`} opacity={shown("steps", STEP_TIMES[i]! - 0.3, 0.3)}>
                    <g transform="scale(.74)">
                      <Coin value={value} />
                    </g>
                    <path d="M32 10 H232" stroke="#818CF8" strokeWidth="3" strokeLinecap="round" />
                    {Array.from({ length: 11 }, (_, n) => (
                      <path key={n} d={`M${32 + n * 20} 4 V15`} stroke="#A5B4FC" strokeWidth="2.5" />
                    ))}
                    {k > 0 ? <path d={`M32 7 Q${32 + value * 10 * k} ${-8 - value * 1.2} ${32 + value * 20 * k} 7`} fill="none" stroke="#FDE047" strokeWidth="4" strokeLinecap="round" /> : null}
                    {k > 0 ? <circle cx={32 + value * 20 * k} cy="7" r="5" fill="#F472B6" stroke="#FFFFFF" strokeWidth="2" /> : null}
                  </g>
                );
              })
            : null}

          {now === "how" || now === "pay" || now === "paid" ? (
            <g data-testid="paid-coins">
              {order.map((value, i) => {
                const x = slotX(i, order.length);
                const lying = i < onTray;
                const fresh = lying && i === mine.paid && mine.dropped && !after("paid");
                const k = fresh && !calm ? ramp(wall, mine.at ?? -9, 0.4) : 1;
                return (
                  <g key={i} transform={`translate(${x} -14)`}>
                    {lying ? (
                      <g transform={`translate(0 ${-(1 - bounce(k)) * 70}) scale(${order.length > 5 ? 0.92 : 1})`}>
                        <Coin value={value} />
                      </g>
                    ) : (
                      <circle r="18" fill="none" stroke="#A5B4FC" strokeWidth="2.5" strokeDasharray="5 5" opacity="0.7" />
                    )}
                    {lying ? (
                      <text y="42" textAnchor="middle" dominantBaseline="central" fontSize="19" fontWeight="800" fill={i < known ? "#FDE047" : "#FFFFFF"}>
                        {i < known ? totals[i] : "?"}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}

          {now === "alone" ? (
            <g data-testid="rina-coins">
              {purse.map((value, i) => {
                const perRow = Math.ceil(purse.length / 2);
                const row = Math.floor(i / perRow);
                const inRow = row === 0 ? perRow : purse.length - perRow;
                return (
                  <g key={i} transform={`translate(${((i % perRow) - (inRow - 1) / 2) * 60} ${row * 56 - 28})`}>
                    <Coin value={value} />
                  </g>
                );
              })}
            </g>
          ) : null}

          {now === "aloneYes" ? (
            <g data-testid="rina-sorted">
              {biggestFirst(purse).map((value, i, sorted) => (
                <g key={i} transform={`translate(${slotX(i, sorted.length)} -14)`}>
                  <Coin value={value} r={14.5} />
                  <text y="36" textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#FDE047" opacity={shown("aloneYes", 0.5 + i * 0.3, 0.2)}>
                    {runningTotals(sorted)[i]}
                  </text>
                </g>
              ))}
            </g>
          ) : null}

          {now === "rule"
            ? rules.map((rule, i) => (
                <g key={rule} transform={`translate(-112 ${i * 36 - 36})`} opacity={shown("rule", [0.7, 2.1, 3.6][i]!)}>
                  <circle r="13" fill="#34D399" />
                  <text textAnchor="middle" dominantBaseline="central" y="1" fontSize="16" fontWeight="800" fill={INK_COLOR}>
                    {i + 1}
                  </text>
                  <text x="24" y="1" dominantBaseline="central" fontSize="18" fontWeight="800" fill="#FFFFFF">
                    {t(`movie.orbitCafe.rules.${rule}`)}
                  </text>
                </g>
              ))
            : null}

          {after("real") ? (
            <g data-testid="real-coins">
              <path d="M-22 -48 V48" stroke="#A5B4FC" strokeWidth="2.5" strokeDasharray="6 5" />
              <g transform="translate(-79 -14)">
                <Coin value={10} r={27} text={t("movie.orbitCafe.thousand")} />
              </g>
              {[0, 1, 2, 3, 4].map((i) => (
                <g key={i} transform={`translate(${(i < 3 ? i * 44 : i * 44 - 110) + 10} ${i < 3 ? -34 : 4})`}>
                  <Coin value={5} r={18} text="100" />
                </g>
              ))}
              {[{ x: -79, value: 1000 }, { x: 54, value: 500 }].map(({ x, value }) => (
                <text key={value} x={x} y="43" textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="800" fill="#FDE047">
                  {number(value)}
                </text>
              ))}
            </g>
          ) : null}
        </g>
      ) : null}

      <AliActor at={at} wall={wall} calm={calm} talking={talking} cues={cues} poses={POSES} now={now} X={X} jump={jump} />

      <Confetti e={calm ? 0 : at("guessYes") - 0.05} x={trayX} y={TRAY.y - 40} />
      <Confetti e={calm ? 0 : at("paid") - 0.05} x={middle - 78} y={COUNTER_Y - 60} />
      <Confetti e={calm ? 0 : at("aloneYes") - 0.05} x={trayX} y={TRAY.y - 40} />

      {turn && controls
        ? createPortal(
            turn === "guess" ? (
              <PileControls piles={piles} wrong={wrongGuesses} onGuess={guess} />
            ) : turn === "pay" ? (
              mine.dropped ? (
                <TotalControls options={[...COIN_VALUES].reverse().map((value) => before + value)} wrong={mine.wrong} onPick={addUp} />
              ) : (
                <CoinControls left={left} onDrop={drop} />
              )
            ) : (
              <TotalControls options={choices} wrong={wrongTotals} onPick={pickTotal} />
            ),
            controls
          )
        : null}
    </SpaceStage>
  );
}

const [firstPlay, ...replays] = CAFE_NUMBERS.map((numbers, i): LessonMovie => {
  const version = { numbers, cues: buildCues(numbers, i > 0) };
  // The start picture shows the cafe and the price. No coins are out yet.
  return { cues: version.cues, Scene: (props) => <Scene {...props} version={version} />, poster: { cue: "price", at: 1.5 } };
});

export const ORBIT_CAFE_MOVIE: LessonMovie = { ...firstPlay!, replays };
