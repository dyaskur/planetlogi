// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CART_NUMBERS, CRYSTAL_CART_MOVIE } from "./CrystalCartMovie";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [CRYSTAL_CART_MOVIE, ...CRYSTAL_CART_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => CART_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
});

const asc = (nums: readonly number[]) => [...nums].sort((a, b) => a - b);
const desc = (nums: readonly number[]) => [...nums].sort((a, b) => b - a);

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `crystalCart.${key}`, vars);
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
const pinnedValues = () =>
  [...stage().querySelectorAll("[data-testid^=track-pin-]")].map((el) => Number(el.getAttribute("data-testid")!.replace("track-pin-", "")));

const seekTo = async (seconds: number) => {
  const bar = movie!.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("crystal cart numbers", () => {
  it.each(CART_NUMBERS)(
    "fit 1-digit vs teen comparison rules and track spacing: cart1=$cart1, cart2=$cart2",
    ({ cart1, cart2 }) => {
      for (const cart of [cart1, cart2]) {
        expect(new Set(cart).size).toBe(4);
        const sorted = asc(cart);
        for (const n of cart) {
          expect(n).toBeGreaterThanOrEqual(1);
          expect(n).toBeLessThanOrEqual(19);
        }
        // Not already sorted ascending or descending
        expect(cart).not.toEqual(sorted);
        expect(cart).not.toEqual([...sorted].reverse());
        // Minimum spacing of 2 on the 0..20 track so crystal pins never overlap
        for (let i = 1; i < sorted.length; i++) {
          expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(2);
        }
        // Exactly one 1-digit number and three teen numbers
        expect(sorted[0]!).toBeLessThan(10);
        expect(sorted[1]!).toBeGreaterThan(10);
      }

      // Cart 1: single-digit trap has a larger digit than EVERY teen number's ones digit
      const s1 = asc(cart1);
      for (const teen of s1.slice(1)) {
        expect(s1[0]!).toBeGreaterThan(teen % 10);
      }

      // Cart 2: single-digit smallest has a larger digit than both middle teens' ones digits
      const s2 = asc(cart2);
      expect(s2[0]!).toBeGreaterThan(s2[1]! % 10);
      expect(s2[0]!).toBeGreaterThan(s2[2]! % 10);
    }
  );

  it("start with 9, 17, 12, 15 and move answer positions across replays", () => {
    expect(CART_NUMBERS[0]!.cart1).toEqual([9, 17, 12, 15]);
    expect(new Set(CART_NUMBERS.map(({ cart1 }) => cart1.indexOf(Math.max(...cart1)))).size).toBe(CART_NUMBERS.length);
    expect(new Set(CART_NUMBERS.map(({ cart2 }) => cart2.indexOf(Math.min(...cart2)))).size).toBe(CART_NUMBERS.length);
    expect(new Set(CART_NUMBERS.map(({ cart2 }) => cart2.indexOf(Math.max(...cart2)))).size).toBe(CART_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds without words cues ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.words).toBeUndefined();
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    }
  });
});

describe("start-screen poster", () => {
  it.each(VERSIONS.map((version, set) => ({ version, set })))("uses a cue before the first question in set $set", ({ version }) => {
    const ids = version.cues.map((cue) => cue.id);
    expect(ids.indexOf(version.poster.cue)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(version.poster.cue)).toBeLessThan(version.cues.findIndex((cue) => cue.turn));
  });

  it.each(LOCALES)("shows the crystals without the greatest number or their order (%s)", async (locale) => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-wn-l4" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svg = container.querySelector("svg[role=group]") ?? container.querySelector("svg")!;
      for (const value of CART_NUMBERS[0]!.cart1) expect(svg.textContent).toContain(String(value));
      expect(svg.textContent).not.toContain(say(locale, "greatestFound", { value: 17 }));
      expect(container.querySelectorAll("[data-testid^=track-pin-]")).toHaveLength(0);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe.each(LOCALES)("crystal cart movie (%s)", (locale) => {
  it("plays all 3 sets and wraps around with wrong answers, hints, and clean replay state", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-wn-l4", locale, onFinish);

    for (const [i, { cart1, cart2 }] of [...CART_NUMBERS, CART_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      const [max1, mid1High, mid1Low, min1] = desc(cart1) as [number, number, number, number];
      const [min2, mid2Low, mid2High, max2] = asc(cart2) as [number, number, number, number];

      // Challenge 1: predict greatest (no pins before answering; test 1-digit trap + middle teen)
      await movie.run(80);
      expect(isTurn(locale)).toBe(true);
      expect(pinnedValues()).toEqual([]);
      expect(movie.find(String(min1))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(min1));
      expect(movie.subtitle()).toBe(say(locale, "singleDigitTrap", { picked: min1 }));
      expect(movie.find(String(min1))!.getAttribute("aria-disabled")).toBe("true");
      expect(pinnedValues()).not.toContain(max1);

      await movie.press(String(mid1Low));
      expect(movie.subtitle()).toBe(say(locale, "notGreatestTeen", { picked: mid1Low, small: min1 }));
      expect(movie.find(String(mid1Low))!.getAttribute("aria-disabled")).toBe("true");
      expect(pinnedValues()).not.toContain(max1);

      await movie.press(String(max1));
      await movie.run(1);
      expect(pinnedValues().sort((a, b) => a - b)).toEqual(asc(cart1));

      // Challenge 2: hands-on load cart greatest -> smallest (portaled >=48px HTML buttons only; no cramped SVG pin buttons)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(stage().querySelectorAll("[role=button]").length).toBe(0);
      expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "loadedStatus", { count: 0, total: 4 }));

      await movie.press(String(min1));
      expect(movie.subtitle()).toBe(say(locale, "loadSingleDigitTooEarly", { picked: min1 }));
      await movie.press(String(mid1Low));
      expect(movie.subtitle()).toBe(say(locale, "loadOrderTeen", { picked: mid1Low }));

      await movie.press(String(max1));
      expect(movie.subtitle()).toBe(say(locale, "loadedNext", { picked: max1, left: 3 }));
      expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "loadedStatus", { count: 1, total: 4 }));
      expect(movie.find(String(max1))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(mid1High));
      await movie.press(String(mid1Low));
      await movie.press(String(min1));
      await movie.run(1);
      expect(isTurn(locale)).toBe(false);

      // Challenge 3a: alone smallest on cart 2 (no pins beforehand; test right-side swap + teen ones trap)
      await movie.run(80);
      expect(isTurn(locale)).toBe(true);
      expect(pinnedValues()).toEqual([]);

      await movie.press(String(max2));
      expect(movie.subtitle()).toBe(say(locale, "swappedGreatestForSmallest", { picked: max2 }));
      expect(pinnedValues()).not.toContain(min2);

      await movie.press(String(mid2Low));
      expect(movie.subtitle()).toBe(say(locale, "teenOnesTrapSmallest", { picked: mid2Low, ones: mid2Low % 10 }));
      expect(pinnedValues()).not.toContain(min2);

      await movie.press(String(min2));
      await movie.run(1);
      expect(pinnedValues()).toEqual([min2]);

      // Challenge 3b: alone greatest on cart 2 (only min2 pinned; test smallest swap + middle teen)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(pinnedValues()).toEqual([min2]);

      await movie.press(String(min2));
      expect(movie.subtitle()).toBe(say(locale, "swappedSmallestForGreatest", { picked: min2 }));
      expect(pinnedValues()).not.toContain(max2);

      await movie.press(String(mid2High));
      expect(movie.subtitle()).toBe(say(locale, "aloneNotGreatestTeen", { picked: mid2High, ones: mid2High % 10 }));
      expect(pinnedValues()).not.toContain(max2);

      await movie.press(String(max2));
      await movie.run(1);
      expect(pinnedValues().sort((a, b) => a - b)).toEqual(asc(cart2));

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
      expect(movie.find(text(locale, "replay"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie!.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets challenge state on seek, supports keyboard focus on native buttons, and preserves replay version", async () => {
    movie = await startMovie("g1-wn-l4", locale);

    // Seek forward is clamped at Challenge 1 until solved
    await movie.run(5);
    await seekTo(9999);
    await movie.run(1);
    expect(isTurn(locale)).toBe(true);
    const btn9 = movie.find("9") as HTMLButtonElement;
    expect(btn9.tagName).toBe("BUTTON");
    expect(btn9.type).toBe("button");
    expect(btn9.disabled).toBe(false);
    expect(btn9.tabIndex).toBe(0);

    // Mark 9 wrong, then seek back to predictGreatest -> cleanly reset!
    await movie.press("9");
    expect(movie.find("9")!.getAttribute("aria-disabled")).toBe("true");
    await seekTo(cueStart(locale, "predictGreatest"));
    await movie.run(0.5);
    expect(movie.find("9")!.getAttribute("aria-disabled")).toBe("false");

    // Finish Set 0 and replay to Set 1 (cart1 = [13, 8, 16, 11])
    await movie.press("17");
    await movie.run(60);
    for (const v of [17, 15, 12, 9]) await movie.press(String(v));
    await movie.run(80);
    await movie.press("8");
    await movie.run(60);
    await movie.press("19");
    await movie.run(120);

    await movie.press(text(locale, "replay"));
    await movie.run(80);
    expect(movie.find("16")).toBeTruthy();
    expect(movie.find("17")).toBeUndefined();

    // Pause, resume, close and reopen keep Set 1 numbers
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    await movie.press(text(locale, "close"));
    await act(async () => movie!.container.querySelector<HTMLElement>("button[class*='absolute']")!.click());
    expect(movie.find("16")).toBeTruthy();
    expect(movie.find("17")).toBeUndefined();
  });

  it("supports reduced motion cleanly without confetti or puzzled motion marks", async () => {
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
      movie = await startMovie("g1-wn-l4", locale);
      await movie.run(80);
      // In calm mode, animated PuzzledMarks (?) above Ali are suppressed (only the 4 cart slot "?" remain)
      const questionMarks = [...stage().querySelectorAll("text")].filter((el) => el.textContent === "?");
      expect(questionMarks.length).toBe(4);

      await movie.press("17");
      await movie.run(0.4);
      // Confetti rects (rx="1.5") are suppressed in calm mode
      expect(stage().querySelectorAll('rect[rx="1.5"]').length).toBe(0);

      await movie.run(60);
      for (const v of [17, 15, 12, 9]) await movie.press(String(v));
      await movie.run(0.4);
      expect(stage().querySelectorAll('rect[rx="1.5"]').length).toBe(0);

      await movie.run(80);
      await movie.press("8");
      await movie.run(60);
      await movie.press("19");
      await movie.run(0.4);
      expect(stage().querySelectorAll('rect[rx="1.5"]').length).toBe(0);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});

describe("mid-movie locale switching", () => {
  it("switches subtitles and controls cleanly from en to id mid-playback", async () => {
    let frames: FrameRequestCallback[] = [];
    let now = 0;
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: "en", ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const run = async (seconds: number) => {
      await act(async () => {
        for (let i = 0; i < seconds * 10 && frames.length > 0; i++) {
          const batch = frames;
          frames = [];
          now += 100;
          batch.forEach((f) => f(now));
        }
      });
    };

    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-wn-l4" locale="en" title="Movie" />
          </I18nextProvider>
        );
      });
      await act(async () => container.querySelector<HTMLElement>("button")!.click());
      await run(80);
      expect(container.textContent).toContain("Your turn!");
      expect(container.querySelector("p[aria-live]")!.textContent).toContain("greatest number");

      // Switch locale to id mid-challenge
      await act(async () => {
        await i18n.changeLanguage("id");
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-wn-l4" locale="id" title="Film" />
          </I18nextProvider>
        );
      });
      expect(container.textContent).toContain("Giliranmu!");
      expect(container.querySelector("p[aria-live]")!.textContent).toContain("paling besar");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
      container.remove();
    }
  });
});
