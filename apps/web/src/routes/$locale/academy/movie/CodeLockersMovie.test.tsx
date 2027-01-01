// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODE_LOCKERS_MOVIE, LOCKER_NUMBERS } from "./CodeLockersMovie";
import { SHELF_Y } from "./codeLockersArt";
import { startMovie } from "./movieTestKit";
import { Word, word } from "./numberWords";
import { buildTimeline } from "./timeline";

const VERSIONS = [CODE_LOCKERS_MOVIE, ...CODE_LOCKERS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => LOCKER_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `codeLockers.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const isOpen = (id: string) => Boolean(stage().querySelector(`[data-testid=${id}-open]`));
const hasDots = (count: number) => Boolean(stage().querySelector(`[data-testid=locker-dots-${count}]`));

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toMatchFirst = () => movie.run(60);
const toMatchSecond = async (first: number) => {
  await toMatchFirst();
  await movie.press(String(first));
  await movie.run(60);
};
const toMatchWord = async (first: number, second: number) => {
  await toMatchSecond(first);
  await movie.press(String(second));
  await movie.run(60);
};

describe("code lockers numbers", () => {
  it.each(LOCKER_NUMBERS)(
    "fit the story and layout: first=$first, second=$second, wordTarget=$wordTarget",
    ({ first, firstMixup, firstOptions, second, secondOptions, wordTarget, wordOptions }) => {
      expect(first).toBeGreaterThanOrEqual(1);
      expect(first).toBeLessThanOrEqual(10);
      expect(firstOptions).toContain(first);
      expect(firstOptions).toContain(firstMixup);
      expect(secondOptions).toContain(second);
      expect(wordOptions).toContain(wordTarget);
      expect(SHELF_Y + 36).toBeLessThanOrEqual(440);
    }
  );

  it("start with 6, 7, and 3, and move the right button across replays", () => {
    expect(LOCKER_NUMBERS[0]!.first).toBe(6);
    expect(LOCKER_NUMBERS[0]!.second).toBe(7);
    expect(LOCKER_NUMBERS[0]!.wordTarget).toBe(3);
    expect(new Set(LOCKER_NUMBERS.map((n) => n.firstOptions.indexOf(n.first))).size).toBe(LOCKER_NUMBERS.length);
    expect(new Set(LOCKER_NUMBERS.map((n) => n.secondOptions.indexOf(n.second))).size).toBe(LOCKER_NUMBERS.length);
    expect(new Set(LOCKER_NUMBERS.map((n) => n.wordOptions.indexOf(n.wordTarget))).size).toBe(LOCKER_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("code lockers movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish with wrong answers, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l5", locale, onFinish);
    for (const [i, { first, firstMixup, second, secondOptions, wordTarget, wordOptions }] of [
      ...LOCKER_NUMBERS,
      LOCKER_NUMBERS[0]!,
    ].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: test mix-up hint and clean replay state
      await toMatchFirst();
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(String(firstMixup))!.getAttribute("aria-disabled")).toBe("false");
      await movie.press(String(firstMixup));
      expect(movie.subtitle()).toBe(
        say(locale, "sixSevenMixup", {
          picked: firstMixup,
          pickedWord: word(locale, firstMixup),
          targetWord: word(locale, first),
        })
      );
      expect(movie.find(String(firstMixup))!.getAttribute("aria-disabled")).toBe("true");
      await movie.press(String(first));
      await movie.run(60);

      // Challenge 2: test wrong-key hint before solving
      const wrongSecond = secondOptions.find((n) => n !== second)!;
      expect(isTurn(locale)).toBe(true);
      await movie.press(String(wrongSecond));
      expect(movie.subtitle()).toBe(
        say(locale, "wrongKey", {
          picked: wrongSecond,
          pickedWord: word(locale, wrongSecond),
          targetWord: word(locale, second),
        })
      );
      expect(movie.find(String(wrongSecond))!.getAttribute("aria-disabled")).toBe("true");
      await movie.press(String(second));
      await movie.run(60);

      // Challenge 3: test wrong-word hint before solving
      const wrongWordNum = wordOptions.find((n) => n !== wordTarget)!;
      expect(isTurn(locale)).toBe(true);
      await movie.press(word(locale, wrongWordNum));
      expect(movie.subtitle()).toBe(
        say(locale, "wrongWord", {
          pickedWord: Word(locale, wrongWordNum),
          picked: wrongWordNum,
          target: wordTarget,
        })
      );
      await movie.press(word(locale, wordTarget));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("catches the six-vs-seven mix-up and reveals dots when unlocked", async () => {
    movie = await startMovie("g1-n10-l5", locale);
    await toMatchFirst();
    expect(isTurn(locale)).toBe(true);
    expect(isOpen("locker-1")).toBe(false);

    // Classic 6 vs 7 mix-up
    await movie.press("7");
    expect(movie.subtitle()).toBe(
      say(locale, "sixSevenMixup", { picked: 7, pickedWord: word(locale, 7), targetWord: word(locale, 6) })
    );
    expect(movie.find("7")!.getAttribute("aria-disabled")).toBe("true");

    // Other wrong key
    await movie.press("4");
    expect(movie.subtitle()).toBe(
      say(locale, "wrongKey", { picked: 4, pickedWord: word(locale, 4), targetWord: word(locale, 6) })
    );

    // Unlock locker 1 and verify 6 dots inside
    await movie.press("6");
    await movie.run(1);
    expect(isOpen("locker-1")).toBe(true);
    expect(hasDots(6)).toBe(true);
  });

  it("gives word-matching hints in challenge 3 and resets tries on seek", async () => {
    movie = await startMovie("g1-n10-l5", locale);
    await toMatchWord(6, 7);
    expect(isTurn(locale)).toBe(true);

    const wrongWord = word(locale, 5);
    await movie.press(wrongWord);
    expect(movie.subtitle()).toBe(
      say(locale, "wrongWord", { pickedWord: Word(locale, 5), picked: 5, target: 3 })
    );
    expect(movie.find(wrongWord)!.getAttribute("aria-disabled")).toBe("true");

    // Seek back to matchFirst resets tried buttons
    await seekTo(cueStart(locale, "matchFirst"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(movie.find("7")!.getAttribute("aria-disabled")).toBe("false");
  });

  it("supports reduced motion cleanly", async () => {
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
      movie = await startMovie("g1-n10-l5", locale);
      await toMatchWord(6, 7);
      await movie.press(word(locale, 3));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
