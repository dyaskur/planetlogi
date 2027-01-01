// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { NUMBER_STATION_MOVIE, STATION_NUMBERS, ticketLabel } from "./NumberStationMovie";
import { STATION_Y } from "./numberStationArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [NUMBER_STATION_MOVIE, ...NUMBER_STATION_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => STATION_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `numberStation.${key}`, vars);
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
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

describe("number station numbers", () => {
  it.each(STATION_NUMBERS)(
    "fit fact families within 10 with distinct parts: $a+$b=$whole, $soloA+$soloB=$soloWhole",
    ({ a, b, whole, predictOrder, soloA, soloB, soloWhole, soloOptions }) => {
      expect(whole).toBeLessThanOrEqual(10);
      expect(a).toBeLessThan(b);
      expect(a + b).toBe(whole);
      expect(new Set(predictOrder).size).toBe(3);

      expect(soloWhole).toBeLessThanOrEqual(10);
      expect(soloA).toBeLessThan(soloB);
      expect(soloA + soloB).toBe(soloWhole);
      expect(new Set(soloOptions).size).toBe(3);
      expect(soloOptions).toContain(soloA);
      expect(soloOptions).toContain(soloB);
      expect(soloOptions).toContain(soloWhole);

      expect(STATION_Y + 38).toBeLessThanOrEqual(440);
    }
  );

  it("start with 3, 5, 8 and vary the right button position across replays", () => {
    expect(STATION_NUMBERS[0]!.a).toBe(3);
    expect(STATION_NUMBERS[0]!.b).toBe(5);
    expect(STATION_NUMBERS[0]!.whole).toBe(8);
    expect(new Set(STATION_NUMBERS.map((n) => n.predictOrder.indexOf("correct"))).size).toBe(STATION_NUMBERS.length);
    expect(new Set(STATION_NUMBERS.map((n) => n.soloOptions.indexOf(n.soloB))).size).toBe(STATION_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("number station movie (%s)", (locale) => {
  it("does not spoil subtraction tickets on the start-screen poster", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-sp-l5" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svgText = container.querySelector("svg")?.textContent ?? "";
      expect(svgText).toContain("3 + 5 = 8");
      expect(svgText).not.toContain("8 − 3 = 5");
      expect(svgText).not.toContain("8 − 5 = 3");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("plays every set with wrong answers, hands-on ticket building, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sp-l5", locale, onFinish);

    for (const [i, numbers] of [...STATION_NUMBERS, STATION_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      const smallFirstText = ticketLabel(numbers, "smallFirst");
      const wrongWholeText = ticketLabel(numbers, "wrongWhole");
      const correctText = ticketLabel(numbers, "correct");

      // Challenge 1: predict Train 3 subtraction ticket (not spoiled on board)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(stage().textContent).not.toContain(correctText);
      expect(movie.find(smallFirstText)!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(smallFirstText);
      expect(movie.subtitle()).toBe(say(locale, "smallFirstMistake", { a: numbers.a, whole: numbers.whole }));
      expect(movie.find(smallFirstText)!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(wrongWholeText);
      expect(movie.subtitle()).toBe(say(locale, "wrongWholeMistake", { b: numbers.b, a: numbers.a, whole: numbers.whole }));

      await movie.press(correctText);
      await movie.run(1);
      expect(stage().textContent).toContain(correctText);

      // Challenge 2: hands-on build Train 4 ticket (whole - b = a)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(statusText()).toBe(say(locale, "buildStatus", { first: "?", second: "?", third: "?" }));

      // Starting with smaller part (a) catches writing a - whole
      await movie.press(String(numbers.a));
      expect(movie.subtitle()).toBe(say(locale, "startWithWhole", { picked: numbers.a, whole: numbers.whole }));

      // Pick whole first
      await movie.press(String(numbers.whole));
      expect(statusText()).toBe(say(locale, "buildStatus", { first: numbers.whole, second: "?", third: "?" }));

      // Picking whole again in slot 2 gives hint
      await movie.press(String(numbers.whole));
      expect(movie.subtitle()).toBe(say(locale, "wholeAlreadyFirst", { whole: numbers.whole, b: numbers.b }));

      // Picking a in slot 2 reminds that Train 3 already used whole - a
      await movie.press(String(numbers.a));
      expect(movie.subtitle()).toBe(say(locale, "alreadyUsedTrain3", { whole: numbers.whole, a: numbers.a, b: numbers.b }));

      // Pick b in slot 2
      await movie.press(String(numbers.b));
      expect(statusText()).toBe(say(locale, "buildStatus", { first: numbers.whole, second: numbers.b, third: "?" }));

      // Wrong answer in slot 3 gives addition-check hint
      await movie.press(String(numbers.whole));
      expect(movie.subtitle()).toBe(say(locale, "checkWithAdd", { b: numbers.b, whole: numbers.whole }));

      // Pick a in slot 3 -> solves Train 4!
      await movie.press(String(numbers.a));
      await movie.run(1);
      expect(stage().textContent).toContain(`${numbers.whole} − ${numbers.b} = ${numbers.a}`);

      // Challenge 3: Express Train twin facts
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(stage().textContent).not.toContain(`= ${numbers.soloB}`);

      await movie.press(String(numbers.soloA));
      expect(movie.subtitle()).toBe(say(locale, "soloPartMistake", { a: numbers.soloA, whole: numbers.soloWhole }));

      await movie.press(String(numbers.soloWhole));
      expect(movie.subtitle()).toBe(say(locale, "soloWholeMistake", { a: numbers.soloA, whole: numbers.soloWhole }));

      await movie.press(String(numbers.soloB));
      await movie.run(1);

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
      movie = await startMovie("g1-sp-l5", locale);
      await seekTo(cueStart(locale, "warning") + 1);
      await movie.run(0.2);
      // PuzzledMarks (?) are omitted in reduced motion (pending tickets stay "? ? ?")
      const singleQuestionMarks = [...stage().querySelectorAll("text")].filter((el) => el.textContent === "?");
      expect(singleQuestionMarks.length).toBe(0);
      expect(stage().textContent).toContain(say(locale, "ticketPending"));

      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      await movie.press("3 − 8 = 5");
      expect(movie.find("3 − 8 = 5")!.getAttribute("aria-disabled")).toBe("true");

      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(movie.find("3 − 8 = 5")!.getAttribute("aria-disabled")).toBe("false");

      await movie.press("8 − 3 = 5");
      await movie.run(60);
      await movie.press("8");
      await movie.press("5");
      // Seeking back from buildTicket to predict must not leak partial ticket draft
      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(stage().textContent).not.toContain("8 − 5 = ?");
      await movie.press("8 − 3 = 5");
      await movie.run(60);

      await movie.press("8");
      await movie.press(say(locale, "reset"));
      expect(statusText()).toBe(say(locale, "buildStatus", { first: "?", second: "?", third: "?" }));

      await movie.press("8");
      await movie.press("5");
      await movie.press("3");
      await movie.run(0.5);
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(60);
      await movie.press("6");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
