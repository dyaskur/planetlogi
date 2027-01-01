// @vitest-environment jsdom
import { act } from "react";
import { createInstance } from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { biggestFirst, runningTotals, sumOf } from "./coinMath";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { CAFE_NUMBERS, guessHint, JUICE_PRICE, ORBIT_CAFE_MOVIE, rightGuess, totalHint } from "./OrbitCafeMovie";
import { buildTimeline } from "./timeline";

const LOCALES = ["en", "id"] as const;
const VERSIONS = [ORBIT_CAFE_MOVIE, ...ORBIT_CAFE_MOVIE.replays!];
const PLAYS = LOCALES.flatMap((locale) => CAFE_NUMBERS.map((_, version) => ({ locale, version })));
/** Worked out by hand. */
const ANSWERS = [
  { guess: "first", totals: [10, 20, 25, 26, 27], purse: 33 },
  { guess: "second", totals: [10, 15, 20, 21, 22, 23], purse: 39 },
  { guess: "same", totals: [10, 20, 30, 35, 36, 37], purse: 29 },
] as const;

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(async () => {
  await movie?.stop();
});

type Vars = Record<string, string | number>;
const text = (locale: Locale, key: string, vars: Vars = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  expect(typeof found).toBe("string");
  return Object.entries(vars).reduce((out, [name, value]) => out.replaceAll(`{{${name}}}`, String(value)), String(found));
};
const say = (locale: Locale, key: string, vars?: Vars) => text(locale, `orbitCafe.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const tried = (name: string) => movie.find(name)!.getAttribute("aria-disabled") === "true";
const lying = (name: string) => [...movie.container.querySelectorAll(`[data-testid=${name}] [data-testid=coin]`)].map((coin) => Number(coin.getAttribute("data-value")));
const display = () => movie.container.querySelector("[role=status]")!.textContent;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;
const pileName = (locale: Locale, version: number, guess: "first" | "second" | "same") =>
  guess === "same" ? say(locale, "same") : say(locale, "pile", CAFE_NUMBERS[version]!.piles[guess === "first" ? 0 : 1]);

/** Drops the next coin and finds the new total, `from` coins after the first one. */
const payFrom = async (locale: Locale, version: number, from = 0, to = Infinity) => {
  const order = biggestFirst(CAFE_NUMBERS[version]!.coins);
  for (let i = from; i < Math.min(order.length, to); i += 1) {
    const value = order[i]!;
    await movie.press(say(locale, "coinLeft", { value, count: order.slice(i).filter((coin) => coin === value).length }));
    await movie.press(String(ANSWERS[version]!.totals[i]));
  }
};
const toPay = async (locale: Locale, version = 0) => {
  await movie.run(60);
  await movie.press(pileName(locale, version, ANSWERS[version]!.guess));
  await movie.run(60);
  expect(isTurn(locale)).toBe(true);
};

describe("orbit cafe numbers", () => {
  it.each(CAFE_NUMBERS.map((numbers, i) => ({ ...numbers, answer: ANSWERS[i]!, price: sumOf(numbers.coins) })))("fit the story at $price credits", ({ piles, coins, purse, choices, answer, price }) => {
    expect(rightGuess(piles)).toBe(answer.guess);
    // The pile with more coins is never worth more.
    const [more, fewer] = piles[0].count > piles[1].count ? piles : [piles[1], piles[0]];
    expect(more.count).toBeGreaterThan(fewer.count);
    expect(more.count * more.value).toBeLessThanOrEqual(fewer.count * fewer.value);
    expect(runningTotals(biggestFirst(coins))).toEqual(answer.totals);
    // The coins do not fall out in the best order, or the learner would only copy it.
    expect(coins).not.toEqual(biggestFirst(coins));
    expect(sumOf(purse)).toBe(answer.purse);
    expect(answer.purse).not.toBe(price);
    expect(answer.purse).toBeGreaterThanOrEqual(JUICE_PRICE);
    expect(new Set(choices).size).toBe(4);
    expect(choices).toContain(answer.purse);
    expect(choices).toContain(purse.length);
  });

  it("start with 27 credits from 10, 10, 5, 1 and 1, and move the right answers", () => {
    expect(biggestFirst(CAFE_NUMBERS[0]!.coins)).toEqual([10, 10, 5, 1, 1]);
    expect(new Set(ANSWERS.map(({ guess }) => guess)).size).toBe(3);
    expect(new Set(CAFE_NUMBERS.map(({ choices }, i) => (choices as readonly number[]).indexOf(ANSWERS[i]!.purse))).size).toBe(3);
  });

  it.each(PLAYS)("take 90 to 150 seconds and say the right amounts ($locale, $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    const line = (id: string) => cues.find((cue) => cue.id === id)!.say[locale];
    const spoken = {
      en: [
        ["One 10-coin is worth 10. Five 1-coins are worth only 5.", "27 credits", "33! Two 10s, two 5s, and three 1s."],
        ["One 5-coin is worth 5. Four 1-coins are worth only 4.", "23 credits", "39! Three 10s, one 5, and four 1s."],
        ["Two 5-coins make 10, just like one 10-coin.", "37 credits", "29! One 10, three 5s, and four 1s."],
      ],
      id: [
        ["Satu koin 10 nilainya 10. Lima koin 1 nilainya hanya 5.", "27 kredit", "33! Dua koin 10, dua koin 5, dan tiga koin 1."],
        ["Satu koin 5 nilainya 5. Empat koin 1 nilainya hanya 4.", "23 kredit", "39! Tiga koin 10, satu koin 5, dan empat koin 1."],
        ["Dua koin 5 jadi 10, sama seperti satu koin 10.", "37 kredit", "29! Satu koin 10, tiga koin 5, dan empat koin 1."],
      ],
    }[locale][version]!;
    expect(line("guessYes")).toContain(spoken[0]);
    expect(line("price")).toContain(spoken[1]);
    expect(line("paid")).toContain(`${ANSWERS[version]!.totals.join(", ")}!`);
    expect(line("aloneYes")).toContain(spoken[2]);
    expect(line("alone")).not.toMatch(/\d/);
  });
});

describe("orbit cafe hints", () => {
  it("tell counting coins from counting their value", () => {
    const [first, second, third] = CAFE_NUMBERS.map(({ piles }) => piles);
    expect(guessHint("second", first!)).toBe("moreCoins");
    expect(guessHint("first", second!)).toBe("moreCoins");
    expect(guessHint("same", first!)).toBe("notSame");
    expect(guessHint("first", third!)).toBe("moreCoins");
    expect(guessHint("second", third!)).toBe("bigNumber");
    const { purse } = CAFE_NUMBERS[0]!;
    expect(totalHint(7, purse)).toBe("howMany");
    expect(totalHint(28, purse)).toBe("tooLittle");
    expect(totalHint(43, purse)).toBe("tooMuch");
  });
});

describe.each(LOCALES)("orbit cafe movie (%s)", (locale) => {
  it("plays every set with wrong answers, and starts clean on Watch again", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-mm-l3", locale, onFinish);
    for (const [i, { piles, coins, purse, choices }] of [...CAFE_NUMBERS, CAFE_NUMBERS[0]!].entries()) {
      const version = i % CAFE_NUMBERS.length;
      const answer = ANSWERS[version]!;
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: no amounts under the piles yet.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.container.querySelectorAll("[data-testid=piles] > g > text").length).toBe(0);
      for (const wrong of (["first", "same", "second"] as const).filter((guess) => guess !== answer.guess)) {
        const name = pileName(locale, version, wrong);
        expect(tried(name)).toBe(false);
        await movie.press(name);
        expect(movie.subtitle()).toBe(say(locale, `guess.${guessHint(wrong, piles)}`));
        expect(tried(name)).toBe(true);
      }
      await movie.press(pileName(locale, version, answer.guess));

      // Challenge 2: count on coin by coin. Counting a coin as 1 is the mistake from the brief.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(lying("paid-coins")).toEqual([]);
      const order = biggestFirst(coins);
      await movie.press(say(locale, "coinLeft", { value: 10, count: order.filter((coin) => coin === 10).length }));
      expect(movie.subtitle()).toBe(say(locale, "pay.first"));
      expect(display()).toBe("?");
      await movie.press("1");
      expect(movie.subtitle()).toBe(say(locale, "pay.asOne", { value: 10 }));
      expect(tried("1")).toBe(true);
      await movie.press("10");
      expect(movie.subtitle()).toBe(say(locale, "pay.next", { total: 10 }));
      expect(display()).toBe("10");
      await payFrom(locale, version, 1);
      await movie.run(1);
      expect(lying("paid-coins")).toEqual(order);

      // Challenge 3: the amount is only on its button.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(lying("rina-coins")).toEqual(purse);
      for (const value of choices.filter((n) => n !== answer.purse)) {
        await movie.press(String(value));
        expect(movie.subtitle()).toBe(say(locale, `alone.${totalHint(value, purse)}`, { value }));
        expect(tried(String(value))).toBe(true);
      }
      await movie.press(String(answer.purse));
      await movie.run(1);
      expect(lying("rina-sorted")).toEqual(biggestFirst(purse));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("explains the order of the coins and every wrong total on the way", async () => {
    movie = await startMovie("g1-mm-l3", locale);
    await toPay(locale);
    const coin = (value: number, count: number) => say(locale, "coinLeft", { value, count });
    await movie.press(coin(1, 2));
    expect(movie.subtitle()).toBe(say(locale, "pay.biggest"));
    expect(lying("paid-coins")).toEqual([]);
    await payFrom(locale, 0, 0, 2);
    expect(movie.find(coin(10, 0))!.hasAttribute("disabled")).toBe(true);
    await movie.press(coin(5, 1));
    expect(movie.subtitle()).toBe(say(locale, "pay.countOn", { total: 20, value: 5 }));
    await movie.press("21");
    expect(movie.subtitle()).toBe(say(locale, "pay.asOne", { value: 5 }));
    await movie.press("30");
    expect(movie.subtitle()).toBe(say(locale, "pay.otherCoin", { added: 10, value: 5 }));
    // After a hint, the line goes back to the open step, not to the start of the challenge.
    await movie.run(12);
    expect(movie.subtitle()).toBe(say(locale, "pay.countOn", { total: 20, value: 5 }));
    await movie.press("25");
    await movie.press(coin(1, 2));
    await movie.press("30");
    expect(movie.subtitle()).toBe(say(locale, "pay.otherCoin", { added: 5, value: 1 }));
    await movie.press("26");
    await payFrom(locale, 0, 4);
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
  });

  it("keeps the coins after a pause and takes them back after a jump", async () => {
    movie = await startMovie("g1-mm-l3", locale);
    await toPay(locale);
    await payFrom(locale, 0, 0, 3);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    await movie.run(1);
    expect(lying("paid-coins")).toEqual([10, 10, 5]);
    expect(display()).toBe("25");
    await seekTo(cueStart(locale, "pay"));
    await movie.run(0.5);
    expect(lying("paid-coins")).toEqual([]);
    await payFrom(locale, 0);
    await movie.run(60);
    await movie.press("7");
    await seekTo(cueStart(locale, "alone"));
    await movie.run(0.5);
    expect(tried("7")).toBe(false);
  });

  it("shows the same steps with reduced motion, without coins in the air", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }));
    movie = await startMovie("g1-mm-l3", locale);
    await movie.run(cueStart(locale, "coins") + 0.3);
    expect(lying("ali-coins")).toEqual(CAFE_NUMBERS[0]!.coins);
    await toPay(locale);
    const first = () => movie.container.querySelector("[data-testid=paid-coins] [data-testid=coin]")!.parentElement!.getAttribute("transform");
    await movie.press(say(locale, "coinLeft", { value: 10, count: 2 }));
    const landed = first();
    await movie.press("10");
    await movie.run(1);
    expect(first()).toBe(landed);
    await payFrom(locale, 0, 1);
    await movie.run(60);
    await movie.press("33");
    await movie.run(120);
    expect(movie.find(text(locale, "practice"))).toBeTruthy();
  });

  it("gives no answer away in the start picture", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <LessonMoviePlayer lessonCode="g1-mm-l3" locale={locale} title="Movie" />
        </I18nextProvider>
      )
    );
    expect(box.querySelectorAll("[data-testid=coin]").length).toBe(0);
    expect(box.querySelector("svg[role=group]")!.textContent).toContain(say(locale, "price", { count: 27 }));
    await act(async () => root.unmount());
  });
});
