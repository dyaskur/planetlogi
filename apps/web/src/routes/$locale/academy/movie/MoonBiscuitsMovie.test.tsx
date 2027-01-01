// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { BISCUIT_NUMBERS, MOON_BISCUITS_MOVIE } from "./MoonBiscuitsMovie";
import { TIN_Y } from "./moonBiscuitsArt";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [MOON_BISCUITS_MOVIE, ...MOON_BISCUITS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => BISCUIT_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `moonBiscuits.${key}`, vars);
const tensUnit = (locale: Locale, count: number) => say(locale, count === 1 ? "tensUnit_one" : "tensUnit", { count });
const onesUnit = (locale: Locale, count: number) => say(locale, count === 1 ? "onesUnit_one" : "onesUnit", { count });
const isTurn = (locale: Locale) => movie!.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie!.container.querySelector("svg[role=group]")!;
const hasLid = () => Boolean(stage().querySelector("[data-testid=tin-lid]"));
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

describe("moon biscuits numbers", () => {
  it.each(BISCUIT_NUMBERS)(
    "fit no-regrouping subtraction and distinct misconceptions: $start-$eat=$left, $soloStart-$soloEat=$soloLeft",
    ({ start, eat, left, swapped, onlyTens, predictOptions, soloStart, soloEat, soloLeft, soloSwapped, soloOnlyTens, soloOptions }) => {
      const sT = Math.floor(start / 10);
      const sO = start % 10;
      const eT = Math.floor(eat / 10);
      const eO = eat % 10;

      expect(start - eat).toBe(left);
      expect(sT).toBeGreaterThan(eT);
      expect(sO).toBeGreaterThan(eO);
      expect(eT).not.toBe(eO);
      expect(swapped).toBe((sT - eO) * 10 + (sO - eT));
      expect(onlyTens).toBe((sT - eT) * 10 + sO);
      expect(new Set(predictOptions).size).toBe(3);
      expect(predictOptions).toContain(left);
      expect(predictOptions).toContain(swapped);
      expect(predictOptions).toContain(onlyTens);

      const s2T = Math.floor(soloStart / 10);
      const s2O = soloStart % 10;
      const e2T = Math.floor(soloEat / 10);
      const e2O = soloEat % 10;

      expect(soloStart - soloEat).toBe(soloLeft);
      expect(s2T).toBeGreaterThan(e2T);
      expect(s2O).toBeGreaterThan(e2O);
      expect(e2T).not.toBe(e2O);
      expect(soloSwapped).toBe((s2T - e2O) * 10 + (s2O - e2T));
      expect(soloOnlyTens).toBe((s2T - e2T) * 10 + s2O);
      expect(new Set(soloOptions).size).toBe(3);
      expect(soloOptions).toContain(soloLeft);
      expect(soloOptions).toContain(soloSwapped);
      expect(soloOptions).toContain(soloOnlyTens);

      expect(TIN_Y + 30).toBeLessThanOrEqual(440);
    }
  );

  it("start with 48-23=25 and vary the right button position across replays", () => {
    expect(BISCUIT_NUMBERS[0]!.start).toBe(48);
    expect(BISCUIT_NUMBERS[0]!.eat).toBe(23);
    expect(BISCUIT_NUMBERS[0]!.left).toBe(25);
    expect(new Set(BISCUIT_NUMBERS.map((n) => n.predictOptions.indexOf(n.left))).size).toBe(BISCUIT_NUMBERS.length);
    expect(new Set(BISCUIT_NUMBERS.map((n) => n.soloOptions.indexOf(n.soloLeft))).size).toBe(BISCUIT_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds with grammatical plurals ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
      if (locale === "en") expect(cue.say.en).not.toMatch(/\b1 (tens|ones)\b/);
    }
  });
});

describe.each(LOCALES)("moon biscuits movie (%s)", (locale) => {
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
            <LessonMoviePlayer lessonCode="g1-sp-l2" locale={locale} title="Movie" onFinish={() => {}} />
          </I18nextProvider>
        );
      });
      const svgText = container.querySelector("svg")?.textContent ?? "";
      expect(svgText).toContain("48 − 23 = ?");
      expect(svgText).not.toContain("25");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("plays every set with wrong answers, hands-on subtraction, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sp-l2", locale, onFinish);

    for (const [i, numbers] of [...BISCUIT_NUMBERS, BISCUIT_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      const eT = Math.floor(numbers.eat / 10);
      const eO = numbers.eat % 10;
      const e2T = Math.floor(numbers.soloEat / 10);
      const e2O = numbers.soloEat % 10;

      // Challenge 1: predict (lid closed and stage hides the answer)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(true);
      expect(stage().textContent).toContain(`${numbers.start} − ${numbers.eat} = ?`);
      expect(stage().textContent).not.toContain(`= ${numbers.left}`);
      expect(movie.find(String(numbers.swapped))!.getAttribute("aria-disabled")).toBe("false");

      await movie.press(String(numbers.swapped));
      expect(movie.subtitle()).toBe(say(locale, "swappedHint", { eatTens: tensUnit(locale, eT), eatOnes: onesUnit(locale, eO) }));
      expect(movie.find(String(numbers.swapped))!.getAttribute("aria-disabled")).toBe("true");

      await movie.press(String(numbers.onlyTens));
      expect(movie.subtitle()).toBe(say(locale, "onlyTensHint", { eatOnes: onesUnit(locale, eO) }));

      await movie.press(String(numbers.left));
      await movie.run(1);

      // Challenge 2: hands-on taking away tens and ones via HTML controls
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(false);
      // Verify the tin has no small SVG button duplicates
      expect(stage().querySelectorAll("[role=button]").length).toBe(0);

      // Empty check gives hint
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "noneTaken", { eatTens: tensUnit(locale, eT), eatOnes: onesUnit(locale, eO) }));

      // Check singular status after 1 ten tap ("1 ten" in EN)
      await movie.press(say(locale, "takeTen"));
      expect(statusText()).toBe(say(locale, "takenStatus", { tens: tensUnit(locale, 1), ones: onesUnit(locale, 0) }));
      if (eO < eT) {
        // Legitimate mid-way check on e.g. 67 - 31 (1 ten taken, 0 ones) must say needMoreTens, NOT swapped!
        await movie.press(say(locale, "check"));
        expect(movie.subtitle()).toBe(say(locale, "needMoreTens", { have: tensUnit(locale, 1), need: tensUnit(locale, eT) }));
        // Swapping both columns (eO tens and eT ones) triggers tookOnesFromTens
        for (let o = 0; o < eT; o++) await movie.press(say(locale, "takeOne"));
        await movie.press(say(locale, "check"));
        expect(movie.subtitle()).toBe(
          say(locale, "tookOnesFromTens", {
            pickedTens: tensUnit(locale, eO),
            onesDigit: eO,
            eatTens: tensUnit(locale, eT),
            eatOnes: onesUnit(locale, eO),
          })
        );
      } else {
        // Taking eO tens (> eT) directly triggers tookOnesFromTens
        for (let t = 1; t < eO; t++) await movie.press(say(locale, "takeTen"));
        await movie.press(say(locale, "check"));
        expect(movie.subtitle()).toBe(
          say(locale, "tookOnesFromTens", {
            pickedTens: tensUnit(locale, eO),
            onesDigit: eO,
            eatTens: tensUnit(locale, eT),
            eatOnes: onesUnit(locale, eO),
          })
        );
      }

      // Reset and take the right tens and ones
      await movie.press(say(locale, "putBack"));
      for (let t = 0; t < eT; t++) await movie.press(say(locale, "takeTen"));
      for (let o = 0; o < eO; o++) await movie.press(say(locale, "takeOne"));
      await movie.press(say(locale, "check"));
      await movie.run(1);

      // Challenge 3: independent second tin
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasLid()).toBe(true);

      await movie.press(String(numbers.soloSwapped));
      expect(movie.subtitle()).toBe(say(locale, "swappedHint", { eatTens: tensUnit(locale, e2T), eatOnes: onesUnit(locale, e2O) }));

      await movie.press(String(numbers.soloOnlyTens));
      expect(movie.subtitle()).toBe(say(locale, "onlyTensHint", { eatOnes: onesUnit(locale, e2O) }));

      await movie.press(String(numbers.soloLeft));
      await movie.run(1);
      expect(hasLid()).toBe(false);

      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie!.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("gives specific hints for too-many/too-few tens and ones and empty tin limits", async () => {
    movie = await startMovie("g1-sp-l2", locale);
    await movie.run(60);
    await movie.press("25");
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);

    // 48 - 23: take 4 tens -> tooManyTens; tapping 5th ten -> noMoreTens
    for (let t = 0; t < 4; t++) await movie.press(say(locale, "takeTen"));
    await movie.press(say(locale, "check"));
    expect(movie.subtitle()).toBe(say(locale, "tooManyTens", { have: tensUnit(locale, 4), need: tensUnit(locale, 2) }));
    await movie.press(say(locale, "takeTen"));
    expect(movie.subtitle()).toBe(say(locale, "noMoreTens"));

    // Reset, take 2 tens + 1 one -> needMoreOnes
    await movie.press(say(locale, "putBack"));
    for (let t = 0; t < 2; t++) await movie.press(say(locale, "takeTen"));
    await movie.press(say(locale, "takeOne"));
    await movie.press(say(locale, "check"));
    expect(movie.subtitle()).toBe(say(locale, "needMoreOnes", { have: onesUnit(locale, 1), need: onesUnit(locale, 3) }));

    // Take 7 more ones (total 8) -> tooManyOnes; 9th one -> noMoreOnes
    for (let o = 0; o < 7; o++) await movie.press(say(locale, "takeOne"));
    await movie.press(say(locale, "check"));
    expect(movie.subtitle()).toBe(say(locale, "tooManyOnes", { have: onesUnit(locale, 8), need: onesUnit(locale, 3) }));
    await movie.press(say(locale, "takeOne"));
    expect(movie.subtitle()).toBe(say(locale, "noMoreOnes"));
  });

  it("resets tries on seek and hides animated marks/confetti under reduced motion", async () => {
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
      movie = await startMovie("g1-sp-l2", locale);
      // Seek to `crew`: PuzzledMarks (?) should not float over Ali in calm mode
      await seekTo(cueStart(locale, "crew") + 1);
      await movie.run(0.2);
      expect(stage().textContent).not.toContain("???");

      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      await movie.press("16");
      expect(movie.find("16")!.getAttribute("aria-disabled")).toBe("true");

      // Seeking back to predict resets tried buttons cleanly
      await seekTo(cueStart(locale, "predict"));
      await movie.run(0.5);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find("16")!.getAttribute("aria-disabled")).toBe("false");

      await movie.press("25");
      await movie.run(60);
      for (let t = 0; t < 2; t++) await movie.press(say(locale, "takeTen"));
      for (let o = 0; o < 3; o++) await movie.press(say(locale, "takeOne"));
      await movie.press(say(locale, "check"));
      await movie.run(0.5);
      // No confetti rects rendered in reduced motion
      expect(stage().querySelectorAll('rect[width="8"][height="5"]').length).toBe(0);

      await movie.run(60);
      await movie.press("24");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
