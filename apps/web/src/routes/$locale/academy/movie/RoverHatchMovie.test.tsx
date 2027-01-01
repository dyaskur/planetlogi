// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { HATCH_NUMBERS, ROVER_HATCH_MOVIE } from "./RoverHatchMovie";
import { polygonSegments, regularPolygon } from "./shapesArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [ROVER_HATCH_MOVIE, ...ROVER_HATCH_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => HATCH_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return Object.entries(vars ?? {}).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), String(found));
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `roverHatch.${key}`, vars);
const shapeName = (locale: Locale, sides: number) => say(locale, `shapes.${sides}`);
const patchLabel = (locale: Locale, sides: number) => say(locale, "patchButton", { shape: shapeName(locale, sides) });
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const hatchCount = () => stage().querySelector("[data-testid=hatch-count]")?.textContent;
const windowCount = () => stage().querySelector("[data-testid=window-count]")?.textContent;
const sideMarks = () => stage().querySelectorAll("[data-testid=side-mark]").length;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toGuess = () => movie.run(60);
const toTrace = async (locale: Locale, first: number) => {
  await toGuess();
  await movie.press(patchLabel(locale, first));
  await movie.run(60);
};
const toAlone = async (locale: Locale, first: number) => {
  await toTrace(locale, first);
  for (let i = 0; i < first; i++) await movie.press(say(locale, "sideUncountedLabel"));
  await movie.press(say(locale, "fitPatch"));
  await movie.run(60);
};

describe("rover hatch numbers & geometry", () => {
  it.each(HATCH_NUMBERS)("fit the story: first=$first, second=$second", ({ first, patches, second, choices }) => {
    expect(patches).toContain(first);
    expect(new Set(patches).size).toBe(3);
    expect(second).not.toBe(first);
    expect(choices).toContain(second);
    // Counting the starting side twice (second + 1) is always a selectable distractor.
    expect(choices).toContain(second + 1);
    // Every polygon's vertices and outward badges stay inside the 400x440 stage when centered at (265, 240).
    for (const sides of [first, second]) {
      const verts = regularPolygon(sides, 52);
      const segs = polygonSegments(verts);
      expect(segs).toHaveLength(sides);
      for (const seg of segs) {
        const bx = 265 + seg.mid.x + seg.out.x * 37;
        const by = 240 + seg.mid.y + seg.out.y * 37;
        expect(bx).toBeGreaterThanOrEqual(0);
        expect(bx).toBeLessThanOrEqual(400);
        expect(by).toBeGreaterThanOrEqual(0);
        expect(by).toBeLessThanOrEqual(440);
      }
    }
  });

  it("starts with the hexagon story and moves the right patch across replays", () => {
    expect(HATCH_NUMBERS[0]!.first).toBe(6);
    expect(HATCH_NUMBERS[0]!.patches).toEqual([3, 4, 6]);
    expect(new Set(HATCH_NUMBERS.map((n) => n.patches.indexOf(n.first))).size).toBe(HATCH_NUMBERS.length);
    expect(new Set(HATCH_NUMBERS.map((n) => n.first)).size).toBe(HATCH_NUMBERS.length);
    expect(new Set(HATCH_NUMBERS.map((n) => n.second)).size).toBe(HATCH_NUMBERS.length);
  });

  it.each(PLAYS)("keeps the movie between 90 and 200 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });

  it.each(PLAYS)("never reveals the hole side count before the learner finds it ($locale, version $version)", ({ locale, version, numbers }) => {
    const { cues } = VERSIONS[version]!;
    const beforeSealed = cues.slice(0, cues.findIndex(({ id }) => id === "sealed"));
    const targetWord =
      locale === "en"
        ? { 3: /\btriangle\b/i, 4: /\bfour\b|\bsquare\b/i, 5: /\bfive\b|\bpentagon\b/i, 6: /\bsix\b|\bhexagon\b/i }[numbers.first]!
        : { 3: /\bsegitiga\b/i, 4: /\bempat\b|\bpersegi\b/i, 5: /\blima\b|\bsegi lima\b/i, 6: /\benam\b|\bsegi enam\b/i }[numbers.first]!;
    for (const cue of beforeSealed) {
      expect(cue.say[locale]).not.toMatch(targetWord);
    }
  });
});

describe.each(LOCALES)("rover hatch movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish and hands off to practice", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sh-l1", locale, onFinish);
    for (const [i, { first, second }] of [...HATCH_NUMBERS, HATCH_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, first);
      expect(isTurn(locale)).toBe(true);
      await movie.press(String(second));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("gives specific hints for wrong patch guesses and marks them tried", async () => {
    movie = await startMovie("g1-sh-l1", locale);
    await toGuess();
    expect(hatchCount()).toBe("?");
    await movie.press(patchLabel(locale, 3));
    expect(movie.subtitle()).toBe(say(locale, "guessTooFew", { shape: shapeName(locale, 3), count: 3 }));
    expect(movie.find(patchLabel(locale, 3))!.getAttribute("aria-disabled")).toBe("true");
    await movie.press(patchLabel(locale, 4));
    expect(movie.subtitle()).toBe(say(locale, "guessTooFew", { shape: shapeName(locale, 4), count: 4 }));
    expect(isTurn(locale)).toBe(true);
    await movie.press(patchLabel(locale, 6));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("catches counting the starting side twice and premature fit during tracing", async () => {
    movie = await startMovie("g1-sh-l1", locale);
    await toTrace(locale, 6);
    expect(hatchCount()).toBe("?");
    expect(sideMarks()).toBe(0);

    // Pressing Fit before tracing any side
    await movie.press(say(locale, "fitPatch"));
    expect(movie.subtitle()).toBe(say(locale, "traceStartFirst"));

    // Keyboard Enter on first side marks side 1 with start flag
    await movie.keys(say(locale, "sideUncountedLabel"), "Enter");
    expect(movie.subtitle()).toBe(say(locale, "firstSideMarked"));
    expect(hatchCount()).toBe("1");
    expect(sideMarks()).toBe(1);

    // Tapping side 1 again catches counting the starting side twice
    await movie.press(say(locale, "sideStartLabel"));
    expect(movie.subtitle()).toBe(say(locale, "startSideTwice"));
    expect(hatchCount()).toBe("1");

    // Trace side 2, then tap side 2 again
    await movie.press(say(locale, "sideUncountedLabel"));
    expect(movie.subtitle()).toBe(say(locale, "countedSoFar", { count: 2 }));
    await movie.press(say(locale, "sideNumberedLabel", { num: 2 }));
    expect(movie.subtitle()).toBe(say(locale, "sideAlreadyCounted", { num: 2 }));

    // Pressing Fit when incomplete
    await movie.press(say(locale, "fitPatch"));
    expect(movie.subtitle()).toBe(say(locale, "traceMoreSides", { count: 2 }));

    // Trace remaining 4 sides
    for (let i = 0; i < 4; i++) await movie.press(say(locale, "sideUncountedLabel"));
    expect(hatchCount()).toBe("6");
    expect(movie.subtitle()).toBe(say(locale, "allSidesCounted", { count: 6 }));

    // Even after all 6 are counted, tapping side 1 again reminds not to count it twice
    await movie.press(say(locale, "sideStartLabel"));
    expect(movie.subtitle()).toBe(say(locale, "startSideTwiceDone"));

    // Fit patch solves challenge 2
    await movie.press(say(locale, "fitPatch"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("catches counting the start side twice and gives specific hints on the second window", async () => {
    movie = await startMovie("g1-sh-l1", locale);
    await toAlone(locale, 6);
    expect(windowCount()).toBe("?");

    // Optional side marking on second window
    await movie.press(say(locale, "sideUncountedLabel"));
    expect(movie.subtitle()).toBe(say(locale, "aloneFlagPlaced"));
    await movie.press(say(locale, "sideStartLabel"));
    expect(movie.subtitle()).toBe(say(locale, "aloneStartTwice"));
    await movie.press(say(locale, "sideUncountedLabel"));
    await movie.press(say(locale, "sideMarkedLabel"));
    expect(movie.subtitle()).toBe(say(locale, "aloneAlreadyMarked"));

    // Wrong answer: second + 1 (5 for square) -> counted starting side twice
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "aloneCountedTwice", { value: 5 }));
    expect(windowCount()).toBe("?");

    // Wrong answer: first hatch (6) -> reminds that was the first hatch
    await movie.press("6");
    expect(movie.subtitle()).toBe(say(locale, "aloneFirstHatch", { value: 6 }));

    // Wrong answer: too few (3)
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "aloneTooFew", { value: 3 }));

    // Right answer (4)
    await movie.press("4");
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(false);
    expect(windowCount()).toBe("4");
  });

  it("starts a challenge clean after seeking back and preserves state across pause/play", async () => {
    movie = await startMovie("g1-sh-l1", locale);
    await toTrace(locale, 6);
    await movie.press(say(locale, "sideUncountedLabel"));
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(hatchCount()).toBe("1");

    // Seek back to trace -> resets cleanly via runs.trace
    await seekTo(cueStart(locale, "wind"));
    await seekTo(cueStart(locale, "trace"));
    expect(hatchCount()).toBe("?");
    expect(sideMarks()).toBe(0);
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    const origMatchMedia = window.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      movie = await startMovie("g1-sh-l1", locale);
      const look = () => new Set(stage().innerHTML.match(/ [\w-]+="[^"]*\d[^"]*"/g));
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
      await movie.press(patchLabel(locale, 6));
      await watch();
      for (let i = 0; i < 6; i++) await movie.press(say(locale, "sideUncountedLabel"));
      await movie.press(say(locale, "fitPatch"));
      await watch();
      await movie.press("4");
      await watch();
      expect(passing).toEqual([]);
    } finally {
      window.matchMedia = origMatchMedia;
    }
  }, 30_000);
});
