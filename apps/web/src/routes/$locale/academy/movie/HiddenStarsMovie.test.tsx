// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOX_NUMBERS, HIDDEN_STARS_MOVIE } from "./HiddenStarsMovie";
import { BOX_Y } from "./hiddenStarsArt";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [HIDDEN_STARS_MOVIE, ...HIDDEN_STARS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => BOX_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `hiddenStars.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const hasLid = () => Boolean(stage().querySelector("[data-testid=box-lid]"));
const revealedHiddenCount = () => stage().querySelectorAll("[data-testid^=hidden-star-]").length;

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

describe("hidden stars numbers", () => {
  it.each(BOX_NUMBERS)(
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

      expect(BOX_Y + 36).toBeLessThanOrEqual(440);
    }
  );

  it("start with 9-5=4 and move the right button across replays", () => {
    expect(BOX_NUMBERS[0]!.whole).toBe(9);
    expect(BOX_NUMBERS[0]!.shown).toBe(5);
    expect(BOX_NUMBERS[0]!.hidden).toBe(4);
    expect(new Set(BOX_NUMBERS.map((n) => n.firstOptions.indexOf(n.hidden))).size).toBe(BOX_NUMBERS.length);
    expect(new Set(BOX_NUMBERS.map((n) => n.secondOptions.indexOf(n.secondHidden))).size).toBe(BOX_NUMBERS.length);
    expect(new Set(BOX_NUMBERS.map((n) => n.thirdOptions.indexOf(n.thirdHidden))).size).toBe(BOX_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("hidden stars movie (%s)", (locale) => {
  it("plays every set with wrong answers, hints, lid reveal, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l7", locale, onFinish);
    for (const [
      i,
      { whole, shown, hidden, secondWhole, secondShown, secondHidden, thirdWhole, thirdShown, thirdHidden },
    ] of [...BOX_NUMBERS, BOX_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: "part that shows" misconception + whole trap + replay reset
      await toGuessFirst();
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(true);
      expect(movie.find(String(shown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(shown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown, whole }));
      expect(movie.find(String(shown))!.getAttribute("aria-disabled")).toBe("true");
      await movie.press(String(whole));
      expect(movie.subtitle()).toBe(say(locale, "wholeMistake", { whole, shown }));
      await movie.press(String(hidden));
      await movie.run(1);
      expect(revealedHiddenCount()).toBe(hidden);

      // Challenge 2: guided subtraction + shown misconception
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(String(secondShown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(secondShown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown: secondShown, whole: secondWhole }));
      await movie.press(String(secondHidden));
      await movie.run(1);
      expect(revealedHiddenCount()).toBe(secondHidden);

      // Challenge 3: independent missing part + shown misconception
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(String(thirdShown))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(thirdShown));
      expect(movie.subtitle()).toBe(say(locale, "shownMistake", { shown: thirdShown, whole: thirdWhole }));
      await movie.press(String(thirdHidden));
      await movie.run(1);
      expect(revealedHiddenCount()).toBe(thirdHidden);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("gives subtraction hint for non-shown distractors and resets tries on seek", async () => {
    movie = await startMovie("g1-n10-l7", locale);
    await toGuessFirst();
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

    // Solve through to `real` and verify box matches the 8 - 3 = 5 crayon example
    await movie.press("5");
    await movie.run(60);
    await movie.press("5");
    await movie.run(0.5);
    await seekTo(cueStart(locale, "real") + 0.5);
    await movie.run(0.2);
    expect(revealedHiddenCount()).toBe(5);
    expect(stage().querySelectorAll("[data-testid^=shown-star-]").length).toBe(3);
  });

  it("supports reduced motion cleanly with instant lid reveal", async () => {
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
      expect(hasLid()).toBe(false);
      expect(revealedHiddenCount()).toBe(4);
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
