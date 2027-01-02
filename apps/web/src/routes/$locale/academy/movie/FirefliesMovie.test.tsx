// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUSH_SPOTS, OPEN_SPOTS } from "./firefliesArt";
import { FIREFLIES_MOVIE, FIREFLY_NUMBERS } from "./FirefliesMovie";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [FIREFLIES_MOVIE, ...FIREFLIES_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => FIREFLY_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `fireflies.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const allHidden = () => stage().querySelector("[data-testid=bush]")!.getAttribute("data-closed") === "true";
const outOfBush = () => stage().querySelectorAll("[data-testid^=hiding-firefly-]").length;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toGuessFirst = () => movie.run(60);

describe("fireflies numbers", () => {
  it.each(FIREFLY_NUMBERS)(
    "fit part-whole subtraction and layout: $whole-$shown=$hidden, $secondWhole-$secondShown=$secondHidden, $thirdWhole-$thirdShown=$thirdHidden",
    ({
      whole,
      shown,
      hidden,
      firstOptions,
      secondWhole,
      secondShown,
      secondHidden,
      secondOptions,
      thirdWhole,
      thirdShown,
      thirdHidden,
      thirdOptions,
    }) => {
      expect(shown + hidden).toBe(whole);
      expect(shown).not.toBe(hidden);
      expect(firstOptions).toContain(shown);
      expect(firstOptions).toContain(hidden);
      expect(firstOptions).toContain(whole);

      expect(secondShown + secondHidden).toBe(secondWhole);
      expect(secondShown).not.toBe(secondHidden);
      expect(secondOptions).toContain(secondShown);
      expect(secondOptions).toContain(secondHidden);

      expect(thirdShown + thirdHidden).toBe(thirdWhole);
      expect(thirdShown).not.toBe(thirdHidden);
      expect(thirdOptions).toContain(thirdShown);
      expect(thirdOptions).toContain(thirdHidden);

      expect(Math.max(shown, secondShown, thirdShown)).toBeLessThanOrEqual(OPEN_SPOTS.length);
      expect(Math.max(hidden, secondHidden, thirdHidden)).toBeLessThanOrEqual(BUSH_SPOTS.length);
    }
  );

  it("start with 9-5=4 and move the right button across replays", () => {
    expect(FIREFLY_NUMBERS[0]!.whole).toBe(9);
    expect(FIREFLY_NUMBERS[0]!.shown).toBe(5);
    expect(FIREFLY_NUMBERS[0]!.hidden).toBe(4);
    expect(new Set(FIREFLY_NUMBERS.map((n) => n.firstOptions.indexOf(n.hidden))).size).toBe(FIREFLY_NUMBERS.length);
    expect(new Set(FIREFLY_NUMBERS.map((n) => n.secondOptions.indexOf(n.secondHidden))).size).toBe(FIREFLY_NUMBERS.length);
    expect(new Set(FIREFLY_NUMBERS.map((n) => n.thirdOptions.indexOf(n.thirdHidden))).size).toBe(FIREFLY_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("fireflies movie (%s)", (locale) => {
  it("plays every set with wrong answers, hints, reveal, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l7", locale, onFinish);
    for (const [
      i,
      { whole, shown, hidden, secondWhole, secondShown, secondHidden, thirdWhole, thirdShown, thirdHidden },
    ] of [...FIREFLY_NUMBERS, FIREFLY_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: "part that shows" misconception + whole trap + replay reset
      await toGuessFirst();
      expect(isTurn(locale)).toBe(true);
      expect(allHidden()).toBe(true);
      expect(outOfBush()).toBe(0);
      expect(movie.find(String(shown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(shown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown, whole }));
      expect(movie.find(String(shown))!.getAttribute("aria-disabled")).toBe("true");
      await movie.press(String(whole));
      expect(movie.subtitle()).toBe(say(locale, "wholeMistake", { whole, shown }));
      await movie.press(String(hidden));
      await movie.run(1);
      expect(outOfBush()).toBe(hidden);

      // Challenge 2: guided subtraction + shown misconception
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(String(secondShown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(secondShown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown: secondShown, whole: secondWhole }));
      await movie.press(String(secondHidden));
      await movie.run(1);
      expect(outOfBush()).toBe(secondHidden);

      // Challenge 3: independent missing part + shown misconception
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(String(thirdShown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(thirdShown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown: thirdShown, whole: thirdWhole }));
      await movie.press(String(thirdHidden));
      await movie.run(1);
      expect(outOfBush()).toBe(thirdHidden);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("shows every firefly first, and then some of them hide", async () => {
    movie = await startMovie("g1-n10-l7", locale);
    const shown = () => stage().querySelectorAll("[data-testid^=shown-firefly-]").length;
    await movie.run(1);
    expect([shown(), outOfBush(), allHidden()]).toEqual([5, 4, false]);
    await seekTo(cueStart(locale, "barMethod"));
    await movie.run(0.2);
    expect([shown(), outOfBush(), allHidden()]).toEqual([5, 0, true]);

    // The third game starts with its fireflies behind the bush, also after seeking back.
    await movie.run(60);
    await movie.press("4");
    await movie.run(60);
    await movie.press("5");
    await movie.run(60);
    expect([shown(), outOfBush(), allHidden()]).toEqual([2, 0, true]);
    await movie.press("5");
    await movie.run(1.5);
    expect(outOfBush()).toBe(5);
    await seekTo(cueStart(locale, "guessThird"));
    await movie.run(0.02);
    expect([shown(), outOfBush(), allHidden()]).toEqual([2, 0, true]);
  });

  it("gives subtraction hint for non-shown distractors and resets tries on seek", async () => {
    movie = await startMovie("g1-n10-l7", locale);
    await toGuessFirst();
    expect(movie.container.textContent).toContain(text(locale, "tapHere"));

    // The answer is below the picture, so a tap on the fireflies explains where to tap.
    await act(async () => void stage().querySelector("[data-testid=picture-tap]")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(movie.subtitle()).toBe(text(locale, "tapYellow"));
    await movie.press("4");
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);

    // Non-shown distractor (6 for 8 - 3 = 5)
    await movie.press("6");
    expect(movie.subtitle()).toBe(say(locale, "subtractHint", { whole: 8, shown: 3 }));
    expect(movie.find("6")!.getAttribute("aria-disabled")).toBe("true");

    // Seek back to guessSecond resets the tried "6" button cleanly
    await seekTo(cueStart(locale, "guessSecond"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(movie.find("6")!.getAttribute("aria-disabled")).toBe("false");

    // Solve through to `real`, which shows the 8 - 3 = 5 crayon box
    await movie.press("5");
    await movie.run(60);
    await movie.press("5");
    await movie.run(0.5);
    await seekTo(cueStart(locale, "real") + 0.5);
    await movie.run(0.2);
    expect(stage().textContent).toContain(say(locale, "realLine"));
    expect(stage().textContent).toContain(`${say(locale, "whole")}: 8`);
    const garden = () => [stage().querySelectorAll("[data-testid^=shown-firefly-]").length, outOfBush()];
    expect(garden()).toEqual([3, 5]);
    await seekTo(cueStart(locale, "bye") + 0.5);
    await movie.run(0.2);
    expect(garden()).toEqual([3, 5]);
  });

  it("supports reduced motion cleanly with an instant reveal", async () => {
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
      movie = await startMovie("g1-n10-l7", locale);
      await toGuessFirst();
      await movie.press("4");
      await movie.run(0.2);
      expect(allHidden()).toBe(false);
      expect(outOfBush()).toBe(4);
      await movie.run(60);
      await movie.press("5");
      await movie.run(60);
      await movie.press("5");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
