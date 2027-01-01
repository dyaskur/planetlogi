// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { STEPPING_STONES_MOVIE, STONE_NUMBERS } from "./SteppingStonesMovie";
import { STONE_Y, stoneX } from "./steppingStonesArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [STEPPING_STONES_MOVIE, ...STEPPING_STONES_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => STONE_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, vars?: Record<string, number>) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, number>) => text(locale, `steppingStones.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const stoneText = (side: "left" | "center" | "right") => stage().querySelector(`[data-testid=stone-${side}] [data-testid=stone-value]`)?.textContent ?? null;
const hasMist = (side: "left" | "right") => Boolean(stage().querySelector(`[data-testid=stone-${side}] [data-testid=mist]`));
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toGuess = () => movie.run(60);
const toHopBack = async (start: number) => {
  await toGuess();
  await movie.press(String(start - 1));
  await movie.run(60);
};
const toHopMore = async (locale: Locale, start: number) => {
  await toHopBack(start);
  await movie.press(say(locale, "stepBack"));
  await movie.run(60);
};
const toAloneLess = async (locale: Locale, start: number) => {
  await toHopMore(locale, start);
  await movie.press(say(locale, "stepForward"));
  await movie.run(90);
};
const toAloneMore = async (locale: Locale, start: number, alone: number) => {
  await toAloneLess(locale, start);
  await movie.press(String(alone - 1));
  await movie.run(60);
};

describe("stepping stones numbers", () => {
  it.each(STONE_NUMBERS)("fit the story and layout: start=$start, alone=$alone", ({ start, guessOptions, alone }) => {
    expect(start).toBeGreaterThanOrEqual(4);
    expect(start).toBeLessThanOrEqual(9);
    expect([...guessOptions].sort((a, b) => a - b)).toEqual([start - 2, start - 1, start + 1]);
    expect(alone).toBeGreaterThanOrEqual(12);
    expect(alone).toBeLessThanOrEqual(18);
    expect(stoneX(-1) - 42).toBeGreaterThanOrEqual(0);
    expect(stoneX(1) + 42).toBeLessThanOrEqual(400);
    expect(STONE_Y + 78).toBeLessThanOrEqual(440);
  });

  it("start with 7 and 15, vary every set, and move the right button each time", () => {
    expect(STONE_NUMBERS[0]!.start).toBe(7);
    expect(STONE_NUMBERS[0]!.alone).toBe(15);
    expect(new Set(STONE_NUMBERS.map((n) => n.start)).size).toBe(STONE_NUMBERS.length);
    expect(new Set(STONE_NUMBERS.map((n) => n.alone)).size).toBe(STONE_NUMBERS.length);
    expect(new Set(STONE_NUMBERS.map((n) => n.guessOptions.indexOf(n.start - 1))).size).toBe(STONE_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 200 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

const SPOKEN = [
  {
    en: { mist: "stone seven", foundLess: "Six! One step back from seven is six", foundMore: "Eight! One step forward from seven is eight", ridge: "stone fifteen", gotAloneLess: "fourteen", gotAloneMore: "Sixteen!" },
    id: { mist: "batu tujuh", foundLess: "Enam! Satu langkah mundur dari tujuh adalah enam", foundMore: "Delapan! Satu langkah maju dari tujuh adalah delapan", ridge: "batu lima belas", gotAloneLess: "empat belas", gotAloneMore: "Enam belas!" },
  },
  {
    en: { mist: "stone five", foundLess: "Four! One step back from five is four", foundMore: "Six! One step forward from five is six", ridge: "stone thirteen", gotAloneLess: "twelve", gotAloneMore: "Fourteen!" },
    id: { mist: "batu lima", foundLess: "Empat! Satu langkah mundur dari lima adalah empat", foundMore: "Enam! Satu langkah maju dari lima adalah enam", ridge: "batu tiga belas", gotAloneLess: "dua belas", gotAloneMore: "Empat belas!" },
  },
  {
    en: { mist: "stone eight", foundLess: "Seven! One step back from eight is seven", foundMore: "Nine! One step forward from eight is nine", ridge: "stone sixteen", gotAloneLess: "fifteen", gotAloneMore: "Seventeen!" },
    id: { mist: "batu delapan", foundLess: "Tujuh! Satu langkah mundur dari delapan adalah tujuh", foundMore: "Sembilan! Satu langkah maju dari delapan adalah sembilan", ridge: "batu enam belas", gotAloneLess: "lima belas", gotAloneMore: "Tujuh belas!" },
  },
];

it.each(PLAYS)("says the right numbers ($locale, version $version)", ({ locale, version }) => {
  for (const [id, part] of Object.entries(SPOKEN[version]![locale])) {
    expect(VERSIONS[version]!.cues.find((cue) => cue.id === id)!.say[locale]).toContain(part);
  }
});

describe.each(LOCALES)("stepping stones movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l3", locale, onFinish);
    for (const [i, { start, alone }] of [...STONE_NUMBERS, STONE_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAloneMore(locale, start, alone);
      expect(isTurn(locale)).toBe(true);
      await movie.press(String(alone + 1));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("explains wrong-way and too-far guesses without spoiling the hidden stones", async () => {
    movie = await startMovie("g1-n10-l3", locale);
    await toGuess();
    expect(stoneText("center")).toBe("7");
    expect(stoneText("left")).toBeNull();
    expect(stoneText("right")).toBeNull();
    expect(hasMist("left")).toBe(true);
    expect(hasMist("right")).toBe(true);

    // Moving the wrong way (+1 instead of -1)
    await movie.press("8");
    expect(movie.subtitle()).toBe(say(locale, "wrongWayMore", { value: 8, start: 7 }));
    expect(movie.find("8")!.getAttribute("aria-disabled")).toBe("true");
    // Two steps back (-2)
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "twoBack", { value: 5, start: 7 }));
    expect(isTurn(locale)).toBe(true);

    await movie.press("6");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("catches wrong-way hops and reveals each stone only when the learner steps onto it", async () => {
    movie = await startMovie("g1-n10-l3", locale);
    await toHopBack(7);
    expect(stoneText("left")).toBeNull();
    expect(stoneText("right")).toBeNull();

    // Wrong way: forward instead of back
    await movie.press(say(locale, "stepForward"));
    expect(movie.subtitle()).toBe(say(locale, "hopWrongForward"));
    expect(stoneText("right")).toBeNull();
    expect(isTurn(locale)).toBe(true);

    // Keyboard press on the left SVG stone
    await movie.keys(say(locale, "leftStone"), "Enter");
    await movie.run(1);
    expect(stoneText("left")).toBe("6");
    expect(hasMist("left")).toBe(false);
    expect(stoneText("right")).toBeNull();

    // Advance to hopMore
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);

    // Wrong way: back instead of forward
    await movie.press(say(locale, "stepBack"));
    expect(movie.subtitle()).toBe(say(locale, "hopWrongBack"));
    expect(stoneText("right")).toBeNull();
    expect(isTurn(locale)).toBe(true);

    // Keyboard press on the right SVG stone
    await movie.keys(say(locale, "rightStone"), "Enter");
    await movie.run(1);
    expect(stoneText("right")).toBe("8");
    expect(hasMist("right")).toBe(false);
  });

  it("gives specific hints for every mistake in the independent ridge challenges", async () => {
    movie = await startMovie("g1-n10-l3", locale);
    await toAloneLess(locale, 7);
    expect(stoneText("center")).toBe("15");
    expect(stoneText("left")).toBeNull();
    expect(stoneText("right")).toBeNull();

    await movie.press("16");
    expect(movie.subtitle()).toBe(say(locale, "aloneWrongMore", { value: 16, start: 15 }));
    await movie.press("15");
    expect(movie.subtitle()).toBe(say(locale, "sameStoneLess", { start: 15 }));
    await movie.press("13");
    expect(movie.subtitle()).toBe(say(locale, "tooFarLess", { value: 13, start: 15 }));
    await movie.press("17");
    expect(movie.subtitle()).toBe(say(locale, "tooFarMoreForLess", { value: 17, start: 15 }));

    await movie.press("14");
    await movie.run(60);
    expect(stoneText("left")).toBe("14");
    expect(stoneText("right")).toBeNull();
    expect(isTurn(locale)).toBe(true);

    await movie.press("14");
    expect(movie.subtitle()).toBe(say(locale, "aloneWrongLess", { value: 14, start: 15 }));
    await movie.press("15");
    expect(movie.subtitle()).toBe(say(locale, "sameStoneMore", { start: 15 }));
    await movie.press("17");
    expect(movie.subtitle()).toBe(say(locale, "tooFarMore", { value: 17, start: 15 }));
    await movie.press("13");
    expect(movie.subtitle()).toBe(say(locale, "tooFarLessForMore", { value: 13, start: 15 }));

    await movie.press("16");
    await movie.run(1);
    expect(stoneText("right")).toBe("16");
  });

  it("resets challenge state on seek and preserves state across pause and resume", async () => {
    movie = await startMovie("g1-n10-l3", locale);
    await toGuess();
    await movie.press("8");
    expect(movie.find("8")!.getAttribute("aria-disabled")).toBe("true");
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(movie.find("8")!.getAttribute("aria-disabled")).toBe("true");

    await movie.press("6");
    await movie.run(60);
    // Seek back to guess: previously tried wrong button should be clean again
    await seekTo(cueStart(locale, "guess"));
    expect(movie.find("8")!.getAttribute("aria-disabled")).toBe("false");
    expect(stoneText("left")).toBeNull();
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l3", locale);
    const look = () => new Set(stage().innerHTML.match(/ [\w-]+="[^"]*\d[^"]*"/g));
    // A size, place or opacity that is there for only a tenth of a second belongs to an animation.
    const passing: string[] = [];
    const watch = async () => {
      let before = look();
      let fresh: string[] = [];
      for (let i = 0; i < 900 && !isTurn(locale); i++) {
        await movie.run(0.1);
        const now = look();
        passing.push(...fresh.filter((value) => !now.has(value)).map((value) => `${movie.subtitle()}:${value}`));
        fresh = [...now].filter((value) => !before.has(value));
        before = now;
      }
    };
    await watch();
    await movie.press("6");
    await watch();
    await movie.press(say(locale, "stepBack"));
    await watch();
    await movie.press(say(locale, "stepForward"));
    await watch();
    await movie.press("14");
    await watch();
    await movie.press("16");
    await watch();
    expect(passing).toEqual([]);
  }, 30_000);
});
