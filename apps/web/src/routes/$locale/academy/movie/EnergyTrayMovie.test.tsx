// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENERGY_NUMBERS, ENERGY_TRAY_MOVIE } from "./EnergyTrayMovie";
import { TRAY_Y } from "./energyTrayArt";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [ENERGY_TRAY_MOVIE, ...ENERGY_TRAY_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => ENERGY_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
});

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key
    .split(".")
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `energyTray.${key}`, vars);
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
const hasOverflow = () => Boolean(stage().querySelector("[data-testid=overflow-stars]"));
const addedStarCount = () => stage().querySelectorAll("[data-testid^=star-added-]").length;
const outsideCellCount = () => stage().querySelectorAll("[data-testid^=outside-cell-]").length;
const splitCardText = () => stage().textContent!;

const seekTo = async (seconds: number) => {
  const bar = movie!.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("energy tray numbers", () => {
  it.each(ENERGY_NUMBERS)(
    "satisfy make-10 arithmetic, non-degenerate splits, distinct choices, and stage bounds ($a+$b=$total, $aloneA+$aloneB=$aloneTotal)",
    ({ a, b, need, left, total, predictOptions, sumOptions, aloneA, aloneB, aloneNeed, aloneLeft, aloneTotal, aloneOptions }) => {
      expect(a + need).toBe(10);
      expect(need + left).toBe(b);
      expect(10 + left).toBe(total);
      expect(a + b).toBe(total);
      expect(need).not.toBe(left);
      expect(a).not.toBe(b);
      expect(total).toBeGreaterThan(11);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(need);
      expect(predictOptions).toContain(a);
      expect(predictOptions).toContain(b);
      expect(new Set(sumOptions).size).toBe(3);
      expect(sumOptions).toContain(total);
      expect(sumOptions).toContain(total - 1);
      expect(sumOptions).toContain(10 + b);

      expect(aloneA + aloneNeed).toBe(10);
      expect(aloneNeed + aloneLeft).toBe(aloneB);
      expect(10 + aloneLeft).toBe(aloneTotal);
      expect(aloneA + aloneB).toBe(aloneTotal);
      expect(aloneNeed).not.toBe(aloneLeft);
      expect(aloneA).not.toBe(aloneB);
      expect(aloneTotal).not.toBe(total);
      expect(aloneTotal).toBeGreaterThan(11);
      expect(new Set(aloneOptions).size).toBe(3);
      expect(aloneOptions).toContain(aloneTotal);
      expect(aloneOptions).toContain(aloneTotal - 1);
      expect(aloneOptions).toContain(10 + aloneB);

      expect(TRAY_Y + 36).toBeLessThanOrEqual(440);
    }
  );

  it("start with 8+5=13 and 7+5=12, and rotate the right button across replays", () => {
    expect(ENERGY_NUMBERS[0]!.a).toBe(8);
    expect(ENERGY_NUMBERS[0]!.b).toBe(5);
    expect(ENERGY_NUMBERS[0]!.total).toBe(13);
    expect(ENERGY_NUMBERS[0]!.aloneA).toBe(7);
    expect(ENERGY_NUMBERS[0]!.aloneB).toBe(5);
    expect(ENERGY_NUMBERS[0]!.aloneTotal).toBe(12);
    expect(new Set(ENERGY_NUMBERS.map((n) => n.predictOptions.indexOf(n.need))).size).toBe(ENERGY_NUMBERS.length);
    expect(new Set(ENERGY_NUMBERS.map((n) => n.sumOptions.indexOf(n.total))).size).toBe(ENERGY_NUMBERS.length);
    expect(new Set(ENERGY_NUMBERS.map((n) => n.aloneOptions.indexOf(n.aloneTotal))).size).toBe(ENERGY_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds with no words cues ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.words).toBeUndefined();
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    }
  });
});

describe.each(LOCALES)("energy tray movie (%s)", (locale) => {
  it("renders the poster frame without spoiling any first-play answer", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-wn-l7" locale={locale} title="Movie" />
          </I18nextProvider>
        );
      });
      const svg = container.querySelector("svg[role=group]")!;
      expect(svg.textContent).toContain("8 + ? = 10");
      expect(svg.textContent).not.toContain("= 13");
      expect(svg.textContent).not.toContain("8 + 2");
      expect(svg.textContent).not.toContain("10 + 3");
      expect(svg.querySelectorAll("[data-testid^=star-added-]").length).toBe(0);
      expect(svg.querySelectorAll("[data-testid^=outside-cell-]").length).toBe(5);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("plays every set with wrong answers, hints, hands-on cell moves, set-matched real scene, and clean replay", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-wn-l7", locale, onFinish);
    for (const [i, { a, b, need, left, total, aloneA, aloneB, aloneNeed, aloneLeft, aloneTotal }] of [
      ...ENERGY_NUMBERS,
      ENERGY_NUMBERS[0]!,
    ].entries()) {
      const version = i % ENERGY_NUMBERS.length;
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: predict how many cells fill the tray to 10 (no answer revealed beforehand)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(splitCardText()).not.toContain(`= ${total}`);
      expect(splitCardText()).not.toContain(`${a} + ${need}`);
      expect(movie.find(String(b))!.getAttribute("aria-disabled")).toBe("false");

      // Mistake 1: trying to push all b cells in -> overflow hint + visual overflow
      await movie.press(String(b));
      expect(movie.subtitle()).toBe(say(locale, "allCellsOverflow", { a, b }));
      expect(movie.find(String(b))!.getAttribute("aria-disabled")).toBe("true");
      expect(hasOverflow()).toBe(true);

      // Mistake 2: picking a (already inside / counting from 1) -> recount hint
      await movie.press(String(a));
      expect(movie.subtitle()).toBe(say(locale, "recountTrayMistake", { a }));
      expect(movie.find(String(a))!.getAttribute("aria-disabled")).toBe("true");

      // Solve Challenge 1
      await movie.press(String(need));
      await movie.run(60);

      // Challenge 2: hands-on move cells from outside dock into the 10-slot tray
      expect(isTurn(locale)).toBe(true);
      expect(addedStarCount()).toBe(0);
      expect(outsideCellCount()).toBe(b);
      for (let step = 1; step <= need; step += 1) {
        await movie.press(say(locale, "moveCell"));
      }
      await movie.run(1);
      expect(addedStarCount()).toBe(need);
      expect(outsideCellCount()).toBe(left);

      // Challenge 3: find 10 + left without counting from 1 (no answer revealed beforehand)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(splitCardText()).not.toContain(`= ${total}`);
      expect(movie.find(String(10 + b))!.getAttribute("aria-disabled")).toBe("false");

      // Mistake 1: forgot to split b (picked 10 + b)
      await movie.press(String(10 + b));
      expect(movie.subtitle()).toBe(say(locale, "forgotToSplit", { value: 10 + b, b, need, left }));
      expect(movie.find(String(10 + b))!.getAttribute("aria-disabled")).toBe("true");

      // Mistake 2: off-by-one from counting from 1
      await movie.press(String(total - 1));
      expect(movie.subtitle()).toBe(say(locale, "countFromOneSlip", { left }));
      expect(movie.find(String(total - 1))!.getAttribute("aria-disabled")).toBe("true");

      // Solve Challenge 3
      await movie.press(String(total));
      await movie.run(60);

      // Challenge 4: independent make-10 problem (no answer or split revealed beforehand)
      expect(isTurn(locale)).toBe(true);
      expect(addedStarCount()).toBe(0);
      expect(outsideCellCount()).toBe(aloneB);
      expect(splitCardText()).not.toContain(`= ${aloneTotal}`);
      expect(movie.find(String(10 + aloneB))!.getAttribute("aria-disabled")).toBe("false");

      // Mistake 1: forgot to split aloneB
      await movie.press(String(10 + aloneB));
      expect(movie.subtitle()).toBe(say(locale, "aloneForgotSplit", { value: 10 + aloneB, a: aloneA, b: aloneB }));

      // Mistake 2: off-by-one from counting from 1
      await movie.press(String(aloneTotal - 1));
      expect(movie.subtitle()).toBe(say(locale, "aloneCountSlip", { a: aloneA }));

      // Solve Challenge 4 and verify the real-life egg-carton cue uses this set's numbers
      await movie.press(String(aloneTotal));
      await movie.run(1.5);
      expect(addedStarCount()).toBe(aloneNeed);
      expect(outsideCellCount()).toBe(aloneLeft);

      await seekTo(cueStart(locale, "real", version) + 0.5);
      await movie.run(0.2);
      expect(addedStarCount()).toBe(aloneNeed);
      expect(outsideCellCount()).toBe(aloneLeft);
      expect(splitCardText()).toContain(say(locale, "realLine1", { a: aloneA, b: aloneB }));
      expect(splitCardText()).toContain(say(locale, "realLine2", { need: aloneNeed, left: aloneLeft, total: aloneTotal }));

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie!.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("ignores repeat taps on tried wrong choices, supports keyboard dock, pause preservation, and seek reset", async () => {
    movie = await startMovie("g1-wn-l7", locale);
    await movie.run(60);

    // Repeat tap on already-tried wrong choice in Challenge 1 is a no-op
    await movie.press("5");
    expect(movie.find("5")!.getAttribute("aria-disabled")).toBe("true");
    await movie.press("8");
    expect(movie.subtitle()).toBe(say(locale, "recountTrayMistake", { a: 8 }));
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "recountTrayMistake", { a: 8 }));

    // Seek back to predict resets tried choices cleanly
    await seekTo(cueStart(locale, "predict"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(movie.find("5")!.getAttribute("aria-disabled")).toBe("false");

    // Solve predict and reach move
    await movie.press("2");
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);

    // Move first cell via keyboard on the SVG dock, pause/resume, verify state kept
    await movie.keys(say(locale, "moveCellAria"), "Enter");
    expect(addedStarCount()).toBe(1);
    expect(outsideCellCount()).toBe(4);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(addedStarCount()).toBe(1);
    expect(outsideCellCount()).toBe(4);

    // Finish move and verify repeat tap no-op in Challenge 3 (findSum)
    await movie.keys(say(locale, "moveCellAria"), " ");
    await movie.run(60);
    await movie.press("15");
    await movie.press("12");
    expect(movie.subtitle()).toBe(say(locale, "countFromOneSlip", { left: 3 }));
    await movie.press("15");
    expect(movie.subtitle()).toBe(say(locale, "countFromOneSlip", { left: 3 }));
    await movie.press("13");

    // Verify repeat tap no-op in Challenge 4 (alone)
    await movie.run(60);
    await movie.press("15");
    await movie.press("11");
    expect(movie.subtitle()).toBe(say(locale, "aloneCountSlip", { a: 7 }));
    await movie.press("15");
    expect(movie.subtitle()).toBe(say(locale, "aloneCountSlip", { a: 7 }));
    await movie.press("12");
    await movie.run(1.5);
    expect(addedStarCount()).toBe(3);
    expect(outsideCellCount()).toBe(2);
  });

  it("supports reduced motion cleanly with frozen ambient scene, instant reveals, and static overlays", async () => {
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
      movie = await startMovie("g1-wn-l7", locale);
      // Ambient SpaceStage (twinkling stars, planet drift) and Ali stay completely still across frames
      await movie.run(0.5);
      const snapshotA = stage().innerHTML;
      await movie.run(0.6);
      expect(stage().innerHTML).toBe(snapshotA);

      await movie.run(cueStart(locale, "dontCount") - 0.8);
      expect(stage().querySelector("[data-testid=slow-count-overlay]")).toBeTruthy();

      await movie.run(60);
      await movie.press("2");
      await movie.run(60);
      await movie.press(say(locale, "moveCell"));
      await movie.press(say(locale, "moveCell"));
      await movie.run(60);
      await movie.press("13");
      await movie.run(60);
      await movie.press("12");
      await movie.run(0.2);
      // Instant reveal in calm mode: all 3 cells already in tray, 2 outside
      expect(addedStarCount()).toBe(3);
      expect(outsideCellCount()).toBe(2);
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
