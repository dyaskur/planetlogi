// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { PANEL_NUMBERS, SOLAR_PANELS_MOVIE } from "./SolarPanelsMovie";
import { DECK_Y } from "./solarPanelsArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [SOLAR_PANELS_MOVIE, ...SOLAR_PANELS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => PANEL_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(async () => {
  await movie?.stop();
});

const text = (locale: Locale, key: string, vars?: Record<string, string | number>) => {
  const found = key
    .split(".")
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  let out = String(found);
  for (const [k, v] of Object.entries(vars ?? {})) out = out.replaceAll(`{{${k}}}`, String(v));
  return out;
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) =>
  text(locale, `solarPanels.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const statusText = () => movie.container.querySelector("[role=status]")!.textContent!;
const matTensCount = () => stage().querySelectorAll("[data-testid^=mat-ten-]").length;
const matOnesCount = () => stage().querySelectorAll("[data-testid^=mat-one-]").length;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const split = (n: number) => ({ t: Math.floor(n / 10), o: n % 10 });

describe("solar panels numbers", () => {
  it.each(PANEL_NUMBERS)(
    "avoid regrouping and never reward mixing tens with ones: $firstA+$firstB=$firstSum, $aloneA+$aloneB=$aloneSum",
    ({
      firstA,
      firstB,
      firstSum,
      firstCross,
      firstAllOnes,
      predictOptions,
      aloneA,
      aloneB,
      aloneSum,
      aloneCross,
      aloneSwapped,
      aloneOptions,
    }) => {
      const a = split(firstA);
      const b = split(firstB);
      expect(a.o + b.o).toBeLessThanOrEqual(9);
      expect(a.t + b.t).toBeLessThanOrEqual(9);
      expect(firstA + firstB).toBe(firstSum);
      expect(firstSum).toBeLessThanOrEqual(99);

      expect(a.t + b.o).toBeLessThanOrEqual(9);
      expect(a.o + b.t).toBeLessThanOrEqual(9);
      expect((a.t + b.o) * 10 + (a.o + b.t)).toBe(firstCross);
      expect(firstCross).not.toBe(firstSum);
      expect(a.t + a.o + b.t + b.o).toBe(firstAllOnes);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(firstSum);
      expect(predictOptions).toContain(firstCross);
      expect(predictOptions).toContain(firstAllOnes);

      const c = split(aloneA);
      const d = split(aloneB);
      expect(c.o + d.o).toBeLessThanOrEqual(9);
      expect(c.t + d.t).toBeLessThanOrEqual(9);
      expect(aloneA + aloneB).toBe(aloneSum);
      expect(aloneSum).toBeLessThanOrEqual(99);

      expect(c.t + d.o).toBeLessThanOrEqual(9);
      expect(c.o + d.t).toBeLessThanOrEqual(9);
      expect((c.t + d.o) * 10 + (c.o + d.t)).toBe(aloneCross);
      expect(aloneCross).not.toBe(aloneSum);
      expect((aloneSum % 10) * 10 + Math.floor(aloneSum / 10)).toBe(aloneSwapped);
      expect(aloneSwapped).not.toBe(aloneSum);
      expect(new Set(aloneOptions).size).toBe(3);
      expect(aloneOptions).toContain(aloneSum);
      expect(aloneOptions).toContain(aloneCross);
      expect(aloneOptions).toContain(aloneSwapped);
    }
  );

  it("fit the solar deck inside the 440px stage height", () => {
    expect(DECK_Y + 36).toBeLessThanOrEqual(440);
  });

  it("start with 34+25=59 and vary the right button position across replays", () => {
    expect(PANEL_NUMBERS[0]!.firstA).toBe(34);
    expect(PANEL_NUMBERS[0]!.firstB).toBe(25);
    expect(PANEL_NUMBERS[0]!.firstSum).toBe(59);
    expect(new Set(PANEL_NUMBERS.map((n) => n.predictOptions.indexOf(n.firstSum))).size).toBe(PANEL_NUMBERS.length);
    expect(new Set(PANEL_NUMBERS.map((n) => n.aloneOptions.indexOf(n.aloneSum))).size).toBe(PANEL_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds with no words cues ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
      expect(cue.words).toBeUndefined();
      if (locale === "en") {
        expect(cue.say.en).not.toMatch(/\bone (tens|ones|ten-panel strips|single panels|ten-strips)\b/i);
      }
    }
  });

  it("uses singular English place-value wording on replay sets with digit 1", () => {
    const v1Alone = VERSIONS[1]!.cues.find((c) => c.id === "aloneSolved")!.say.en;
    const v2Alone = VERSIONS[2]!.cues.find((c) => c.id === "aloneSolved")!.say.en;
    expect(v1Alone).toContain("one one plus four ones");
    expect(v2Alone).toContain("Three tens plus one ten");
  });
});

describe("start-screen poster", () => {
  it.each(VERSIONS.map((version, set) => ({ version, set })))("uses a cue before the first question in set $set", ({ version }) => {
    const ids = version.cues.map((cue) => cue.id);
    expect(ids.indexOf(version.poster.cue)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(version.poster.cue)).toBeLessThan(version.cues.findIndex((cue) => cue.turn));
  });

  it.each(LOCALES)("shows both roofs without the total (%s)", async (locale) => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <LessonMoviePlayer lessonCode="g1-wn-l6" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svg = container.querySelector("svg[role=group]") ?? container.querySelector("svg")!;
      const { firstA, firstB, firstSum } = PANEL_NUMBERS[0]!;
      expect(svg.textContent).toContain(String(firstA));
      expect(svg.textContent).toContain(String(firstB));
      expect(svg.textContent).not.toContain(String(firstSum));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});

describe.each(LOCALES)("solar panels movie (%s)", (locale) => {
  it("plays every set with wrong answers, hints, hands-on stacking, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-wn-l6", locale, onFinish);

    for (const [i, set] of [...PANEL_NUMBERS, PANEL_NUMBERS[0]!].entries()) {
      const a = split(set.firstA);
      const b = split(set.firstB);
      const c = split(set.aloneA);
      const d = split(set.aloneB);
      const aloneDigits = split(set.aloneSum);

      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: predict without revealing answer + cross-column & all-ones hints
      await movie.run(80);
      expect(isTurn(locale)).toBe(true);
      expect(stage().textContent).not.toContain(String(set.firstSum));
      expect(movie.find(String(set.firstCross))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(set.firstCross));
      expect(movie.subtitle()).toBe(
        say(locale, "crossMistake", { picked: set.firstCross, aT: a.t, bT: b.t, aO: a.o, bO: b.o })
      );
      expect(movie.find(String(set.firstCross))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(set.firstAllOnes));
      const allOnesHint = say(locale, "allOnesMistake", { picked: set.firstAllOnes, aT: a.t, bT: b.t, aO: a.o, bO: b.o });
      expect(movie.subtitle()).toBe(allOnesHint);
      expect(movie.find(String(set.firstAllOnes))!.getAttribute("aria-disabled")).toBe("true");

      // Re-tapping an already-tried wrong choice is ignored and does not overwrite the current hint
      await movie.press(String(set.firstCross));
      expect(movie.subtitle()).toBe(allOnesHint);

      await movie.press(String(set.firstSum));
      await movie.run(0.5);
      expect(isTurn(locale)).toBe(false);

      // Challenge 2: hands-on stacking tens then ones with column-mismatch hints
      await movie.run(40);
      expect(isTurn(locale)).toBe(true);
      expect(statusText()).toBe(say(locale, "matStatus", { tens: a.t, ones: a.o }));
      expect(stage().querySelector("[data-testid=active-piece-tens]")).toBeTruthy();

      // Wrongly trying to put a ten-strip in the Ones column
      await movie.press(say(locale, "putOnes"));
      expect(movie.subtitle()).toBe(say(locale, "tensIntoOnesMistake"));
      expect(stage().querySelector("[data-testid=mismatch-ones]")).toBeTruthy();
      expect(stage().querySelector("[data-testid=guide-tens]")).toBeTruthy();

      // Stack Roof 2's tens into Tens
      for (let t = 0; t < b.t; t++) {
        await movie.press(say(locale, "putTens"));
      }
      expect(statusText()).toBe(say(locale, "matStatus", { tens: a.t + b.t, ones: a.o }));
      expect(movie.subtitle()).toBe(say(locale, "tensStacked", { aT: a.t, bT: b.t, sumT: a.t + b.t }));
      expect(stage().querySelector("[data-testid=active-piece-ones]")).toBeTruthy();

      // Wrongly trying to put a single panel in the Tens column
      await movie.press(say(locale, "putTens"));
      expect(movie.subtitle()).toBe(say(locale, "onesIntoTensMistake"));
      expect(stage().querySelector("[data-testid=mismatch-tens]")).toBeTruthy();
      expect(stage().querySelector("[data-testid=guide-ones]")).toBeTruthy();

      // Stack Roof 2's ones into Ones
      for (let o = 0; o < b.o; o++) {
        await movie.press(say(locale, "putOnes"));
      }
      await movie.run(1);
      expect(isTurn(locale)).toBe(false);
      expect(matTensCount()).toBe(a.t + b.t);
      expect(matOnesCount()).toBe(a.o + b.o);

      // Challenge 3: independent two-digit addition with cross-column & swapped-digit hints
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(stage().textContent).not.toContain(String(set.aloneSum));
      if (locale === "en") {
        expect(stage().textContent).not.toMatch(/\b1 (tens|ones)\b/);
        if (i === 1) expect(stage().textContent).toContain("1 one");
        if (i === 2) expect(stage().textContent).toContain("1 ten");
      }
      expect(movie.find(String(set.aloneCross))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(set.aloneCross));
      expect(movie.subtitle()).toBe(
        say(locale, "crossMistake", { picked: set.aloneCross, aT: c.t, bT: d.t, aO: c.o, bO: d.o })
      );
      expect(movie.find(String(set.aloneCross))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(set.aloneSwapped));
      const swappedHint = say(locale, "swappedMistake", {
        picked: set.aloneSwapped,
        sumT: aloneDigits.t,
        sumO: aloneDigits.o,
      });
      expect(movie.subtitle()).toBe(swappedHint);
      expect(movie.find(String(set.aloneSwapped))!.getAttribute("aria-disabled")).toBe("true");

      // Repeat tap on already-tried wrong option is ignored
      await movie.press(String(set.aloneCross));
      expect(movie.subtitle()).toBe(swappedHint);

      await movie.press(String(set.aloneSum));
      await movie.run(1);
      expect(matTensCount()).toBe(c.t + d.t);
      expect(matOnesCount()).toBe(c.o + d.o);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets challenge state on seek and renders the real-life crayon model", async () => {
    movie = await startMovie("g1-wn-l6", locale);
    await movie.run(80);
    expect(isTurn(locale)).toBe(true);

    // Mark a wrong choice in Challenge 1, then seek back to reset it
    await movie.press("86");
    expect(movie.find("86")!.getAttribute("aria-disabled")).toBe("true");
    await seekTo(cueStart(locale, "predict"));
    await movie.run(0.5);
    expect(movie.find("86")!.getAttribute("aria-disabled")).toBe("false");

    // Solve Challenge 1, partially stack Challenge 2, then seek back to reset mat progress
    await movie.press("59");
    await movie.run(40);
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "putTens"));
    expect(statusText()).toBe(say(locale, "matStatus", { tens: 4, ones: 4 }));
    await seekTo(cueStart(locale, "stack"));
    await movie.run(0.5);
    expect(statusText()).toBe(say(locale, "matStatus", { tens: 3, ones: 4 }));

    // Finish Challenge 2 & 3, then seek to `real` (32 + 26 = 58 crayons)
    for (let t = 0; t < 2; t++) await movie.press(say(locale, "putTens"));
    for (let o = 0; o < 5; o++) await movie.press(say(locale, "putOnes"));
    await movie.run(60);
    await movie.press("68");
    await movie.run(0.5);
    await seekTo(cueStart(locale, "real") + 0.5);
    await movie.run(0.2);
    expect(matTensCount()).toBe(5);
    expect(matOnesCount()).toBe(8);
  });

  it("preserves partial stacking progress across pause and resume", async () => {
    movie = await startMovie("g1-wn-l6", locale);
    await movie.run(80);
    await movie.press("59");
    await movie.run(40);
    expect(isTurn(locale)).toBe(true);

    await movie.press(say(locale, "putTens"));
    expect(statusText()).toBe(say(locale, "matStatus", { tens: 4, ones: 4 }));

    await movie.press(text(locale, "pause"));
    await movie.run(5);
    expect(statusText()).toBe(say(locale, "matStatus", { tens: 4, ones: 4 }));

    await movie.press(text(locale, "play"));
    expect(statusText()).toBe(say(locale, "matStatus", { tens: 4, ones: 4 }));

    await movie.press(say(locale, "putTens"));
    for (let o = 0; o < 5; o++) await movie.press(say(locale, "putOnes"));
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
    expect(matTensCount()).toBe(5);
    expect(matOnesCount()).toBe(9);
  });

  it("supports reduced motion cleanly without confetti or floating marks", async () => {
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
      movie = await startMovie("g1-wn-l6", locale);
      await movie.run(80);
      expect(isTurn(locale)).toBe(true);
      // No PuzzledMarks floating over Ali in calm mode (only "?" inside ColumnSumCard remain)
      expect([...stage().querySelectorAll("text")].filter((el) => el.textContent === "?").length).toBe(2);

      await movie.press("59");
      await movie.run(40);
      for (let t = 0; t < 2; t++) await movie.press(say(locale, "putTens"));
      for (let o = 0; o < 5; o++) await movie.press(say(locale, "putOnes"));
      await movie.run(0.5);
      // Confetti rects (8x5) are omitted in calm mode
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(60);
      await movie.press("68");
      await movie.run(0.5);
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
