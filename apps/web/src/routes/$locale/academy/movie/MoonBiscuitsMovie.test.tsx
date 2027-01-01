// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BISCUIT_NUMBERS, MOON_BISCUITS_MOVIE } from "./MoonBiscuitsMovie";
import { TIN_Y } from "./moonBiscuitsArt";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [MOON_BISCUITS_MOVIE, ...MOON_BISCUITS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => BISCUIT_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(async () => {
  await movie?.stop();
});

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `moonBiscuits.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const hasLid = () => Boolean(stage().querySelector("[data-testid=tin-lid]"));

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("moon biscuits numbers", () => {
  it.each(BISCUIT_NUMBERS)(
    "fit no-regrouping subtraction and distinct misconceptions: $start-$eat=$left, $soloStart-$soloEat=$soloLeft",
    ({ start, eat, left, swapped, onlyTens, predictOptions, soloStart, soloEat, soloLeft, soloSwapped, soloOnlyTens, soloOptions }) => {
      const sT = Math.floor(start / 10);
      const sO = start % 10;
      const eT = Math.floor(eat / 10);
      const eO = eat % 10;

      expect(start - eat).toBe(left);
      expect(sT).toBeGreaterThan(eT);
      expect(sO).toBeGreaterThan(eO);
      expect(eT).not.toBe(eO);
      expect(swapped).toBe((sT - eO) * 10 + (sO - eT));
      expect(onlyTens).toBe((sT - eT) * 10 + sO);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(left);
      expect(predictOptions).toContain(swapped);
      expect(predictOptions).toContain(onlyTens);

      const s2T = Math.floor(soloStart / 10);
      const s2O = soloStart % 10;
      const e2T = Math.floor(soloEat / 10);
      const e2O = soloEat % 10;

      expect(soloStart - soloEat).toBe(soloLeft);
      expect(s2T).toBeGreaterThan(e2T);
      expect(s2O).toBeGreaterThan(e2O);
      expect(e2T).not.toBe(e2O);
      expect(soloSwapped).toBe((s2T - e2O) * 10 + (s2O - e2T));
      expect(soloOnlyTens).toBe((s2T - e2T) * 10 + s2O);
      expect(new Set(soloOptions).size).toBe(3);
      expect(soloOptions).toContain(soloLeft);
      expect(soloOptions).toContain(soloSwapped);
      expect(soloOptions).toContain(soloOnlyTens);

      expect(TIN_Y + 30).toBeLessThanOrEqual(440);
    }
  );

  it("start with 48-23=25 and vary the right button position across replays", () => {
    expect(BISCUIT_NUMBERS[0]!.start).toBe(48);
    expect(BISCUIT_NUMBERS[0]!.eat).toBe(23);
    expect(BISCUIT_NUMBERS[0]!.left).toBe(25);
    expect(new Set(BISCUIT_NUMBERS.map((n) => n.predictOptions.indexOf(n.left))).size).toBe(BISCUIT_NUMBERS.length);
    expect(new Set(BISCUIT_NUMBERS.map((n) => n.soloOptions.indexOf(n.soloLeft))).size).toBe(BISCUIT_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("moon biscuits movie (%s)", (locale) => {
  it("plays every set with wrong answers, hands-on subtraction, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sp-l2", locale, onFinish);

    for (const [i, numbers] of [...BISCUIT_NUMBERS, BISCUIT_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      const eT = Math.floor(numbers.eat / 10);
      const eO = numbers.eat % 10;
      const e2T = Math.floor(numbers.soloEat / 10);
      const e2O = numbers.soloEat % 10;

      // Challenge 1: predict (lid closed so answer is not given away)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(true);
      expect(movie.find(String(numbers.swapped))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(numbers.swapped));
      expect(movie.subtitle()).toBe(say(locale, "swappedHint", { eatTens: eT, eatOnes: eO }));
      expect(movie.find(String(numbers.swapped))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(numbers.onlyTens));
      expect(movie.subtitle()).toBe(say(locale, "onlyTensHint", { eatOnes: eO }));

      await movie.press(String(numbers.left));
      await movie.run(1);

      // Challenge 2: hands-on taking away tens and ones
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(false);

      // Empty check gives hint
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "noneTaken", { eatTens: eT, eatOnes: eO }));

      // Taking eatOnes tens triggers the exact misconception hint
      for (let t = 0; t < eO; t++) await movie.press(say(locale, "takeTen"));
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "tookOnesFromTens", { eatTens: eT, eatOnes: eO }));

      // Reset and take the right tens and ones
      await movie.press(say(locale, "putBack"));
      for (let t = 0; t < eT; t++) await movie.press(say(locale, "takeTen"));
      for (let o = 0; o < eO; o++) await movie.press(say(locale, "takeOne"));
      await movie.press(say(locale, "check"));
      await movie.run(1);

      // Challenge 3: independent second tin
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(true);

      await movie.press(String(numbers.soloSwapped));
      expect(movie.subtitle()).toBe(say(locale, "swappedHint", { eatTens: e2T, eatOnes: e2O }));

      await movie.press(String(numbers.soloOnlyTens));
      expect(movie.subtitle()).toBe(say(locale, "onlyTensHint", { eatOnes: e2O }));

      await movie.press(String(numbers.soloLeft));
      await movie.run(1);
      expect(hasLid()).toBe(false);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets tries on seek and supports reduced motion", async () => {
    const previous = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList
    );
    try {
      movie = await startMovie("g1-sp-l2", locale);
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      await movie.press("16");
      expect(movie.find("16")!.getAttribute("aria-disabled")).toBe("true");

      // Seeking back to predict resets tried buttons cleanly
      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find("16")!.getAttribute("aria-disabled")).toBe("false");

      await movie.press("25");
      await movie.run(60);
      for (let t = 0; t < 2; t++) await movie.press(say(locale, "takeTen"));
      for (let o = 0; o < 3; o++) await movie.press(say(locale, "takeOne"));
      await movie.press(say(locale, "check"));
      await movie.run(60);
      await movie.press("24");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
