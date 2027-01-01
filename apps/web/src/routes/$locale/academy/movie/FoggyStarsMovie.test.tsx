// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FOG_NUMBERS, FOGGY_STARS_MOVIE } from "./FoggyStarsMovie";
import { MAP_Y } from "./foggyStarsArt";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [FOGGY_STARS_MOVIE, ...FOGGY_STARS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => FOG_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `foggyStars.${key}`, vars);
const starsUnit = (locale: Locale, count: number) => say(locale, count === 1 ? "starsUnit_one" : "starsUnit", { count });
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
const hasFog = () => Boolean(stage().querySelector("[data-testid=sky-fog]"));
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

describe("foggy stars numbers", () => {
  it.each(FOG_NUMBERS)(
    "fit missing-addend within 20 and catch adding total+seen: $seen+$hidden=$total, $soloSeen+$soloHidden=$soloTotal",
    ({ total, seen, hidden, addedTrap, predictOptions, soloTotal, soloSeen, soloHidden, soloAddedTrap, soloOptions }) => {
      expect(total).toBeLessThanOrEqual(20);
      expect(seen + hidden).toBe(total);
      expect(seen).not.toBe(hidden);
      expect(addedTrap).toBe(total + seen);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(hidden);
      expect(predictOptions).toContain(addedTrap);
      expect(predictOptions).toContain(seen);

      expect(soloTotal).toBeLessThanOrEqual(20);
      expect(soloSeen + soloHidden).toBe(soloTotal);
      expect(soloSeen).not.toBe(soloHidden);
      expect(soloAddedTrap).toBe(soloTotal + soloSeen);
      expect(new Set(soloOptions).size).toBe(3);
      expect(soloOptions).toContain(soloHidden);
      expect(soloOptions).toContain(soloAddedTrap);
      expect(soloOptions).toContain(soloSeen);

      expect(MAP_Y + 30).toBeLessThanOrEqual(440);
    }
  );

  it("start with 9+6=15 and vary the right button position across replays", () => {
    expect(FOG_NUMBERS[0]!.total).toBe(15);
    expect(FOG_NUMBERS[0]!.seen).toBe(9);
    expect(FOG_NUMBERS[0]!.hidden).toBe(6);
    expect(new Set(FOG_NUMBERS.map((n) => n.predictOptions.indexOf(n.hidden))).size).toBe(FOG_NUMBERS.length);
    expect(new Set(FOG_NUMBERS.map((n) => n.soloOptions.indexOf(n.soloHidden))).size).toBe(FOG_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
      if (locale === "en") expect(cue.say.en).not.toMatch(/\b1 stars\b/);
    }
  });
});

describe.each(LOCALES)("foggy stars movie (%s)", (locale) => {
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
            <LessonMoviePlayer lessonCode="g1-sp-l3" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svgText = container.querySelector("svg")?.textContent ?? "";
      expect(svgText).toContain("9 + ? = 15");
      expect(svgText).not.toContain("9 + 6 = 15");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("plays every set with wrong answers, hands-on counting on, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sp-l3", locale, onFinish);

    for (const [i, numbers] of [...FOG_NUMBERS, FOG_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: predict (fog covers hidden part, equation hides answer)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasFog()).toBe(true);
      expect(stage().textContent).toContain(`${numbers.seen} + ? = ${numbers.total}`);
      expect(movie.find(String(numbers.addedTrap))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(numbers.addedTrap));
      expect(movie.subtitle()).toBe(say(locale, "addedMistake", { total: numbers.total, seen: numbers.seen, sum: numbers.addedTrap }));
      expect(movie.find(String(numbers.addedTrap))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(numbers.seen));
      expect(movie.subtitle()).toBe(say(locale, "seenMistake", { seen: numbers.seen, total: numbers.total }));

      await movie.press(String(numbers.hidden));
      await movie.run(1);

      // Challenge 2: hands-on count on to clear the fog
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasFog()).toBe(true);

      // Empty check gives atStart hint
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "atStart", { seen: numbers.seen, total: numbers.total }));

      // Step back at 0 gives atStart hint
      await movie.press(say(locale, "stepBack"));
      expect(movie.subtitle()).toBe(say(locale, "atStart", { seen: numbers.seen, total: numbers.total }));

      // Count on 1 star -> singular status + keepCounting hint
      await movie.press(say(locale, "countUp"));
      expect(statusText()).toBe(say(locale, "countStatus", { current: numbers.seen + 1, added: starsUnit(locale, 1) }));
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(
        say(locale, "keepCounting", { current: numbers.seen + 1, added: starsUnit(locale, 1), total: numbers.total })
      );

      // Overshoot by 1 -> tooFar hint, then step back 1 -> solve
      for (let s = 1; s < numbers.hidden + 1; s++) await movie.press(say(locale, "countUp"));
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "tooFar", { current: numbers.total + 1, total: numbers.total }));

      await movie.press(say(locale, "stepBack"));
      await movie.press(say(locale, "check"));
      await movie.run(1);
      expect(hasFog()).toBe(false);

      // Challenge 3: independent second sky
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasFog()).toBe(true);

      await movie.press(String(numbers.soloAddedTrap));
      expect(movie.subtitle()).toBe(
        say(locale, "addedMistake", { total: numbers.soloTotal, seen: numbers.soloSeen, sum: numbers.soloAddedTrap })
      );

      await movie.press(String(numbers.soloSeen));
      expect(movie.subtitle()).toBe(say(locale, "seenMistake", { seen: numbers.soloSeen, total: numbers.soloTotal }));

      await movie.press(String(numbers.soloHidden));
      await movie.run(1);
      expect(hasFog()).toBe(false);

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
      movie = await startMovie("g1-sp-l3", locale);
      await seekTo(cueStart(locale, "fog") + 1);
      await movie.run(0.2);
      expect(stage().textContent).not.toContain("???");

      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      await movie.press("24");
      expect(movie.find("24")!.getAttribute("aria-disabled")).toBe("true");

      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(movie.find("24")!.getAttribute("aria-disabled")).toBe("false");

      await movie.press("6");
      await movie.run(60);
      await movie.press(say(locale, "countUp"));
      await movie.press(say(locale, "countUp"));
      // Seeking back from clearFog to predict must NOT leak the counted stars into the bar model
      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(isTurn(locale)).toBe(true);
      expect(hasFog()).toBe(true);
      expect(stage().textContent).not.toContain("+2");

      await movie.press("6");
      await movie.run(60);
      await movie.press(say(locale, "countUp"));
      await movie.press(say(locale, "reset"));
      expect(statusText()).toBe(say(locale, "countStatus", { current: 9, added: starsUnit(locale, 0) }));

      for (let s = 0; s < 6; s++) await movie.press(say(locale, "countUp"));
      await movie.press(say(locale, "check"));
      await movie.run(0.5);
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(60);
      await movie.press("5");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
