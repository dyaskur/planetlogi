// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CAMP_NUMBERS, CAMP_STICKERS_MOVIE } from "./CampStickersMovie";
import { TRAY_Y } from "./campStickersArt";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [CAMP_STICKERS_MOVIE, ...CAMP_STICKERS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => CAMP_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
});

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `campStickers.${key}`, vars);
const stickersUnit = (locale: Locale, count: number) => say(locale, count === 1 ? "stickersUnit_one" : "stickersUnit", { count });
const moreStickers = (locale: Locale, count: number) => say(locale, count === 1 ? "moreStickers_one" : "moreStickers", { count });
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
const hasCover = () => Boolean(stage().querySelector("[data-testid=tray-cover]"));
const statusText = () => movie!.container.querySelector('[role="status"]')?.textContent ?? "";

const seekTo = async (seconds: number) => {
  const bar = movie!.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("camp stickers numbers", () => {
  it.each(CAMP_NUMBERS)(
    "fit taking-away within 10 and distinguish given vs left: $start-$give=$left, $soloStart-$soloGive=$soloLeft",
    ({ start, give, left, predictOptions, soloStart, soloGive, soloLeft, soloOptions }) => {
      expect(start).toBeLessThanOrEqual(10);
      expect(start - give).toBe(left);
      expect(give).not.toBe(left);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(left);
      expect(predictOptions).toContain(give);
      expect(predictOptions).toContain(start);

      expect(soloStart).toBeLessThanOrEqual(10);
      expect(soloStart - soloGive).toBe(soloLeft);
      expect(soloGive).not.toBe(soloLeft);
      expect(new Set(soloOptions).size).toBe(3);
      expect(soloOptions).toContain(soloLeft);
      expect(soloOptions).toContain(soloGive);
      expect(soloOptions).toContain(soloStart);

      expect(TRAY_Y + 30).toBeLessThanOrEqual(440);
    }
  );

  it("start with 9-4=5 and vary the right button position across replays", () => {
    expect(CAMP_NUMBERS[0]!.start).toBe(9);
    expect(CAMP_NUMBERS[0]!.give).toBe(4);
    expect(CAMP_NUMBERS[0]!.left).toBe(5);
    expect(new Set(CAMP_NUMBERS.map((n) => n.predictOptions.indexOf(n.left))).size).toBe(CAMP_NUMBERS.length);
    expect(new Set(CAMP_NUMBERS.map((n) => n.soloOptions.indexOf(n.soloLeft))).size).toBe(CAMP_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
      if (locale === "en") expect(cue.say.en).not.toMatch(/\b1 stickers\b/);
    }
  });
});

describe.each(LOCALES)("camp stickers movie (%s)", (locale) => {
  it("does not spoil the answer on the start-screen poster", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-sp-l4" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svgText = container.querySelector("svg")?.textContent ?? "";
      expect(svgText).toContain("9 − 4 = ?");
      expect(svgText).not.toContain("9 − 4 = 5");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("plays every set with wrong answers, hands-on peeling, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sp-l4", locale, onFinish);

    for (const [i, numbers] of [...CAMP_NUMBERS, CAMP_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: predict (tray covered, equation hides answer)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasCover()).toBe(true);
      expect(stage().textContent).toContain(`${numbers.start} − ${numbers.give} = ?`);
      expect(movie.find(String(numbers.give))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(numbers.give));
      expect(movie.subtitle()).toBe(say(locale, "givenMistake", { give: numbers.give, start: numbers.start }));
      expect(movie.find(String(numbers.give))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(numbers.start));
      expect(movie.subtitle()).toBe(say(locale, "startMistake", { start: numbers.start, give: numbers.give }));

      await movie.press(String(numbers.left));
      await movie.run(1);

      // Challenge 2: hands-on peeling stickers
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasCover()).toBe(false);

      // Empty check gives nonePeeled hint
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "nonePeeled", { give: numbers.give }));

      // Put back at 0 gives nonePeeled hint
      await movie.press(say(locale, "putBackOne"));
      expect(movie.subtitle()).toBe(say(locale, "nonePeeled", { give: numbers.give }));

      // Peel 1 sticker -> peelMore hint with grammatical English/Indonesian wording
      await movie.press(say(locale, "peelOne"));
      expect(statusText()).toBe(say(locale, "peelStatus", { given: 1, left: numbers.start - 1 }));
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(
        say(locale, "peelMore", { have: stickersUnit(locale, 1), more: moreStickers(locale, numbers.give - 1), need: numbers.give })
      );
      if (locale === "en") {
        expect(movie.subtitle()).not.toMatch(/stickers? more/);
      }

      // Peel too many (give + 1) -> peelTooMany hint, then put back 1 -> solve
      for (let p = 1; p < numbers.give + 1; p++) await movie.press(say(locale, "peelOne"));
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(
        say(locale, "peelTooMany", { have: stickersUnit(locale, numbers.give + 1), extra: stickersUnit(locale, 1), need: numbers.give })
      );

      await movie.press(say(locale, "putBackOne"));
      await movie.press(say(locale, "check"));
      await movie.run(1);

      // Challenge 3: independent second sheet
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasCover()).toBe(true);

      await movie.press(String(numbers.soloGive));
      expect(movie.subtitle()).toBe(say(locale, "givenMistake", { give: numbers.soloGive, start: numbers.soloStart }));

      await movie.press(String(numbers.soloStart));
      expect(movie.subtitle()).toBe(say(locale, "startMistake", { start: numbers.soloStart, give: numbers.soloGive }));

      await movie.press(String(numbers.soloLeft));
      await movie.run(1);
      expect(hasCover()).toBe(false);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie!.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets tries on seek, supports reset button, and hides animated marks/confetti in reduced motion", async () => {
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
      movie = await startMovie("g1-sp-l4", locale);
      await seekTo(cueStart(locale, "warning") + 1);
      await movie.run(0.2);
      expect(stage().textContent).not.toContain("???");

      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      await movie.press("4");
      expect(movie.find("4")!.getAttribute("aria-disabled")).toBe("true");

      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(movie.find("4")!.getAttribute("aria-disabled")).toBe("false");

      await movie.press("5");
      await movie.run(60);
      // Peeling all 9 stickers shows accurate trail down to 0 and triggers noneLeft on 10th press
      for (let p = 0; p < 9; p++) await movie.press(say(locale, "peelOne"));
      expect(statusText()).toBe(say(locale, "peelStatus", { given: 9, left: 0 }));
      expect(stage().querySelector("[data-testid=count-back-trail]")!.textContent).toContain("→ 0");
      await movie.press(say(locale, "peelOne"));
      expect(movie.subtitle()).toBe(say(locale, "noneLeft", { give: 4 }));

      // Seeking back from peelStickers to predict keeps tray covered and leaks nothing
      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(hasCover()).toBe(true);
      await movie.press("5");
      await movie.run(60);

      await movie.press(say(locale, "peelOne"));
      await movie.press(say(locale, "reset"));
      expect(statusText()).toBe(say(locale, "peelStatus", { given: 0, left: 9 }));

      for (let p = 0; p < 4; p++) await movie.press(say(locale, "peelOne"));
      await movie.press(say(locale, "check"));
      await movie.run(0.5);
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(60);
      await movie.press("7");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
