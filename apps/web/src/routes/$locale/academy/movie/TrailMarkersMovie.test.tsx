// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { TRAIL_MARKERS_MOVIE, TRAIL_NUMBERS } from "./TrailMarkersMovie";
import { TRAIL_Y } from "./trailMarkersArt";

const VERSIONS = [TRAIL_MARKERS_MOVIE, ...TRAIL_MARKERS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => TRAIL_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `trailMarkers.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const stageShows = (n: number) =>
  new RegExp(`(^|\\D)${n}(\\D|$)`).test([...stage().querySelectorAll("text")].map((node) => node.textContent).join(" "));

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("trail markers numbers", () => {
  it.each(TRAIL_NUMBERS)(
    "fit 1..20 number-line range, avoid warm-up overlap, and include all misconceptions ($anchor / $alone)",
    ({ anchor, predictOptions, alone, aloneAfterOptions, aloneBeforeOptions }) => {
      // Trail and gate numbers stay cleanly within 1..20
      expect(anchor - 2).toBeGreaterThanOrEqual(1);
      expect(anchor + 2).toBeLessThanOrEqual(20);
      expect(alone - 2).toBeGreaterThanOrEqual(1);
      expect(alone + 2).toBeLessThanOrEqual(20);

      // Warm-up model uses 3, 4, 5 — never overlaps any anchor, alone, or target answer
      for (const value of [anchor - 1, anchor, anchor + 1, alone - 1, alone, alone + 1]) {
        expect([3, 4, 5]).not.toContain(value);
      }

      // Challenge options contain the exact expected target + misconception traps
      expect([...predictOptions].sort((a, b) => a - b)).toEqual([anchor - 2, anchor - 1, anchor + 1]);
      expect([...aloneAfterOptions].sort((a, b) => a - b)).toEqual([alone - 1, alone, alone + 1, alone + 2]);
      expect([...aloneBeforeOptions].sort((a, b) => a - b)).toEqual([alone - 2, alone - 1, alone, alone + 1]);

      // Hop arcs fit inside the 440-tall canonical stage
      expect(TRAIL_Y + 90).toBeLessThanOrEqual(440);
    }
  );

  it("starts with 14 (13 & 15), varies all anchors/alones, and moves the right button across replays", () => {
    expect(TRAIL_NUMBERS[0]!.anchor).toBe(14);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.anchor)).size).toBe(TRAIL_NUMBERS.length);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.alone)).size).toBe(TRAIL_NUMBERS.length);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.predictOptions.indexOf(n.anchor - 1))).size).toBe(TRAIL_NUMBERS.length);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.aloneAfterOptions.indexOf(n.alone + 1))).size).toBe(TRAIL_NUMBERS.length);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.aloneBeforeOptions.indexOf(n.alone - 1))).size).toBe(TRAIL_NUMBERS.length);
    expect(new Set(TRAIL_NUMBERS.map((n) => n.firstPlace)).size).toBe(2);
  });

  it.each(PLAYS)("keeps the movie between 90 and 150 seconds without words cues ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
      expect(cue.words).toBeUndefined();
    }
  });
});

describe.each(LOCALES)("trail markers movie (%s)", (locale) => {
  it("plays every number set with right + wrong answers, all hints, keyboard/SVG hole placement, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-wn-l3", locale, onFinish);

    for (const [i, { anchor, firstPlace, alone }] of [...TRAIL_NUMBERS, TRAIL_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      const before = anchor - 1;
      const after = anchor + 1;

      // Before predictBefore (during hello & gust), answers are never spoiled in the SVG
      await movie.run(2);
      expect(stageShows(before)).toBe(false);
      expect(stageShows(after)).toBe(false);

      // Challenge 1: predict just before anchor
      await movie.run(70);
      expect(isTurn(locale)).toBe(true);
      expect(stageShows(before)).toBe(false);
      expect(stageShows(after)).toBe(false);
      expect(movie.find(String(after))!.getAttribute("aria-disabled")).toBe("false");

      // Wrong 1: swapped before/after (anchor + 1)
      await movie.press(String(after));
      expect(movie.subtitle()).toBe(say(locale, "predictSwapped", { value: after, anchor }));
      expect(movie.find(String(after))!.getAttribute("aria-disabled")).toBe("true");

      // Wrong 2: two steps back (anchor - 2)
      await movie.press(String(anchor - 2));
      expect(movie.subtitle()).toBe(say(locale, "predictTwoBack", { value: anchor - 2, anchor }));
      expect(movie.find(String(anchor - 2))!.getAttribute("aria-disabled")).toBe("true");

      // Correct: anchor - 1
      await movie.press(String(before));
      await movie.run(20);

      // Challenge 2: hands-on placement of both markers
      expect(isTurn(locale)).toBe(true);
      const firstVal = firstPlace === "before" ? before : after;
      const secondVal = firstPlace === "before" ? after : before;
      const firstBtn = say(locale, firstPlace === "before" ? "beforeButton" : "afterButton", { anchor });
      const wrongFirstBtn = say(locale, firstPlace === "before" ? "afterButton" : "beforeButton", { anchor });
      const firstHole = say(locale, firstPlace === "before" ? "beforeHole" : "afterHole", { anchor });
      const secondHole = say(locale, firstPlace === "before" ? "afterHole" : "beforeHole", { anchor });

      // Wrong side for first marker (swapping before & after)
      await movie.press(wrongFirstBtn);
      expect(movie.subtitle()).toBe(
        say(locale, firstPlace === "before" ? "placeBeforeWrong" : "placeAfterWrong", { marker: firstVal, anchor })
      );

      // Place first marker using portal button; while flying, held-marker waits to avoid overlap, and filled hole is no longer an interactive empty-hole button
      await movie.press(firstBtn);
      expect(movie.subtitle()).toBe(say(locale, "nextMarker", { placed: firstVal, next: secondVal, anchor }));
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(firstHole)).toBeUndefined();
      expect(movie.find(secondHole)).toBeDefined();
      expect(stage().querySelector("[data-testid=held-marker]")).toBeNull();
      await movie.run(0.5);
      expect(stage().querySelector("[data-testid=held-marker]")!.textContent).toContain(String(secondVal));

      // Wrong side for second marker (swapping before & after)
      await movie.press(firstBtn);
      expect(movie.subtitle()).toBe(
        say(locale, firstPlace === "before" ? "placeAfterWrong" : "placeBeforeWrong", { marker: secondVal, anchor })
      );

      // Place second marker via keyboard Enter on the SVG hole itself
      await movie.keys(secondHole, "Enter");
      await movie.run(1);
      expect(stage().querySelector("[data-testid=marker-before]")!.textContent).toContain(String(before));
      expect(stage().querySelector("[data-testid=marker-after]")!.textContent).toContain(String(after));

      // Challenge 3a: alone — just after `alone`
      await movie.run(30);
      expect(isTurn(locale)).toBe(true);
      expect(stageShows(alone + 1)).toBe(false);
      expect(stageShows(alone - 1)).toBe(false);

      await movie.press(String(alone - 1));
      expect(movie.subtitle()).toBe(say(locale, "aloneAfterSwapped", { value: alone - 1, anchor: alone }));
      await movie.press(String(alone));
      expect(movie.subtitle()).toBe(say(locale, "aloneAfterSame", { anchor: alone }));
      await movie.press(String(alone + 2));
      expect(movie.subtitle()).toBe(say(locale, "aloneAfterTooFar", { value: alone + 2, anchor: alone }));
      await movie.press(String(alone + 1));

      // Challenge 3b: alone — just before `alone`
      await movie.run(20);
      expect(isTurn(locale)).toBe(true);
      expect(stage().querySelector("[data-testid=gate-after]")!.textContent).toContain(String(alone + 1));
      expect(stageShows(alone - 1)).toBe(false);

      await movie.press(String(alone + 1));
      expect(movie.subtitle()).toBe(say(locale, "aloneBeforeSwapped", { value: alone + 1, anchor: alone }));
      await movie.press(String(alone));
      expect(movie.subtitle()).toBe(say(locale, "aloneBeforeSame", { anchor: alone }));
      await movie.press(String(alone - 2));
      expect(movie.subtitle()).toBe(say(locale, "aloneBeforeTooFar", { value: alone - 2, anchor: alone }));
      await movie.press(String(alone - 1));

      // Finish movie
      await movie.run(100);
      expect(stage().textContent).toContain(say(locale, "rocketGo"));
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
      expect(movie.find(text(locale, "replay"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets challenge state cleanly on seek and blocks skipping past unsolved turns", async () => {
    movie = await startMovie("g1-wn-l3", locale);
    await movie.run(70);
    expect(isTurn(locale)).toBe(true);

    // Seeking past an unsolved turn clamps to predictBefore
    await seekTo(9999);
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(movie.find("15")).toBeDefined();

    // Mark 15 tried, then seek back to predictBefore — button resets cleanly
    await movie.press("15");
    expect(movie.find("15")!.getAttribute("aria-disabled")).toBe("true");
    await seekTo(cueStart(locale, "predictBefore"));
    await movie.run(0.5);
    expect(movie.find("15")!.getAttribute("aria-disabled")).toBe("false");

    // Advance to placeMarkers, place 13, then seek back to predictBefore — retained placement must not spoil the hole!
    await movie.press("13");
    await movie.run(20);
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "beforeButton", { anchor: 14 }));
    await movie.run(0.6);
    expect(stage().querySelector("[data-testid=marker-before]")!.textContent).toContain("13");

    await seekTo(cueStart(locale, "predictBefore"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(stage().querySelector("[data-testid=marker-before] [data-testid=empty-hole]")).toBeTruthy();
    expect(stageShows(13)).toBe(false);

    // Re-solve predictBefore, re-enter placeMarkers, place 13, then seek back to placeMarkers — hole resets to empty
    await movie.press("13");
    await movie.run(20);
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "beforeButton", { anchor: 14 }));
    await movie.run(0.6);
    expect(stage().querySelector("[data-testid=marker-before]")!.textContent).toContain("13");

    await seekTo(cueStart(locale, "placeMarkers"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(stage().querySelector("[data-testid=marker-before] [data-testid=empty-hole]")).toBeTruthy();
  });

  it("supports reduced motion (calm mode) with instant marker placement", async () => {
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
      movie = await startMovie("g1-wn-l3", locale);
      await movie.run(70);
      await movie.press("13");
      await movie.run(20);
      await movie.press(say(locale, "beforeButton", { anchor: 14 }));
      // Instant snap in calm mode — no flight wait needed
      expect(stage().querySelector("[data-testid=marker-before]")!.textContent).toContain("13");
      await movie.press(say(locale, "afterButton", { anchor: 14 }));
      await movie.run(30);
      await movie.press("9");
      await movie.run(20);
      await movie.press("7");
      await movie.run(100);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
