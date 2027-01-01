// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BENCH_Y } from "./gemCratesArt";
import { CRATE_NUMBERS, GEM_CRATES_MOVIE, type PairChoice } from "./GemCratesMovie";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [GEM_CRATES_MOVIE, ...GEM_CRATES_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => CRATE_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `gemCrates.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const hasTenBlock = () => Boolean(stage().querySelector("[data-testid=ten-block]"));
const stageHasNumber = (n: number) =>
  new RegExp(`(^|\\D)${n}(\\D|$)`).test([...stage().querySelectorAll("text")].map((node) => node.textContent).join(" "));

const pairLabel = (locale: Locale, crates: readonly [number, number, number], pair: PairChoice) =>
  say(locale, "pairButton", { a: crates[pair[0]], b: crates[pair[1]] });

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

describe("gem crates numbers", () => {
  it.each(CRATE_NUMBERS)(
    "fit make-10 grouping, distinct crates, and non-trapping choices: $first.crates and $second.crates",
    ({ first, pairOrder, second, twoCrateDistractor, aloneOptions }) => {
      for (const shipment of [first, second]) {
        const [a, b, c] = shipment.crates;
        for (const v of shipment.crates) {
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(9);
        }
        expect(new Set(shipment.crates).size).toBe(3);
        const [m0, m1] = shipment.makeTen;
        expect(shipment.crates[m0] + shipment.crates[m1]).toBe(10);
        expect([m0, m1, shipment.third].sort()).toEqual([0, 1, 2]);
        expect(10 + shipment.crates[shipment.third]).toBe(shipment.total);
        expect(a + b + c).toBe(shipment.total);
        // No other pair makes 10.
        const allPairs: readonly PairChoice[] = [
          [0, 1],
          [0, 2],
          [1, 2],
        ];
        const otherPairs = allPairs.filter(([i, j]) => !(i === m0 && j === m1));
        for (const [i, j] of otherPairs) {
          expect(shipment.crates[i] + shipment.crates[j]).not.toBe(10);
        }
      }

      // Challenge 1 pair buttons contain all three distinct pairs.
      expect(new Set(pairOrder.map(([i, j]) => `${i}-${j}`)).size).toBe(3);

      // Challenge 3 distractors catch leaving out a crate (either the leftover crate or one of the make-10 crates) and never equal the right answer.
      const [d0, d1] = twoCrateDistractor.pair;
      expect(second.crates[d0] + second.crates[d1]).toBe(twoCrateDistractor.sum);
      expect([d0, d1, twoCrateDistractor.missed].sort()).toEqual([0, 1, 2]);
      expect(twoCrateDistractor.sum).not.toBe(10);
      expect(twoCrateDistractor.sum).not.toBe(second.total);
      expect(new Set(aloneOptions).size).toBe(3);
      expect(aloneOptions).toContain(10);
      expect(aloneOptions).toContain(twoCrateDistractor.sum);
      expect(aloneOptions).toContain(second.total);

      // Bench stays within the 440-tall canonical SVG stage.
      expect(BENCH_Y + 34).toBeLessThanOrEqual(440);
    }
  );

  it("starts with 6, 7 and 4 (= 17) and varies make-10 positions and right button indices across replays", () => {
    expect(CRATE_NUMBERS[0]!.first.crates).toEqual([6, 7, 4]);
    expect(CRATE_NUMBERS[0]!.first.total).toBe(17);

    const firstPairPositions = CRATE_NUMBERS.map(({ first, pairOrder }) =>
      pairOrder.findIndex(([i, j]) => i === first.makeTen[0] && j === first.makeTen[1])
    );
    expect(new Set(firstPairPositions).size).toBe(CRATE_NUMBERS.length);

    const alonePositions = CRATE_NUMBERS.map(({ second, aloneOptions }) => aloneOptions.indexOf(second.total));
    expect(new Set(alonePositions).size).toBe(CRATE_NUMBERS.length);
  });

  it.each(PLAYS)("keeps the movie between 90 and 150 seconds with no words cues ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) {
      expect(cue.words).toBeUndefined();
      expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    }
  });
});

describe.each(LOCALES)("gem crates movie (%s)", (locale) => {
  it("plays every set with wrong answers, hints, place-value packing, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-wn-l5", locale, onFinish);

    for (const [i, { first, pairOrder, second, twoCrateDistractor }] of [...CRATE_NUMBERS, CRATE_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: predict which two crates make 10 (no ten-block or total revealed beforehand)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasTenBlock()).toBe(false);
      expect(stageHasNumber(first.total)).toBe(false);

      const wrongPairs = pairOrder.filter(([p0, p1]) => first.crates[p0] + first.crates[p1] !== 10);
      for (const wp of wrongPairs) {
        const label = pairLabel(locale, first.crates, wp);
        const a = first.crates[wp[0]];
        const b = first.crates[wp[1]];
        const sum = a + b;
        expect(movie.find(label)!.getAttribute("aria-disabled")).toBe("false");
        await movie.press(label);
        expect(movie.subtitle()).toBe(say(locale, sum > 10 ? "pairTooBig" : "pairTooSmall", { a, b, sum }));
        expect(movie.find(label)!.getAttribute("aria-disabled")).toBe("true");
        expect(hasTenBlock()).toBe(false);
      }

      // Repeat tap on an already-tried wrong pair is ignored (does not overwrite the latest hint).
      const latestPairHint = movie.subtitle();
      await movie.press(pairLabel(locale, first.crates, wrongPairs[0]!));
      expect(movie.subtitle()).toBe(latestPairHint);

      // Pick the make-10 pair
      await movie.press(pairLabel(locale, first.crates, first.makeTen));
      await movie.run(1);
      expect(hasTenBlock()).toBe(true);
      expect(stage().querySelector(`[data-testid=gem-crate-${first.makeTen[0]}]`)?.getAttribute("data-packed")).toBe("true");
      expect(stage().querySelector(`[data-testid=gem-crate-${first.makeTen[1]}]`)?.getAttribute("data-packed")).toBe("true");
      expect(stage().querySelector(`[data-testid=gem-crate-${first.third}]`)?.getAttribute("data-packed")).toBe("false");

      // Challenge 2: hands-on pack the remaining crate — catches forgetting the remaining crate!
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find(say(locale, "addGem"))).toBeTruthy();
      expect(movie.find(say(locale, "scanDone"))).toBeTruthy();
      const extra = first.crates[first.third];
      expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "packStatus", { added: 0, total: 10 }));

      expect(stage().textContent).toContain(say(locale, "thirdCrate"));

      // Tapping Check total at 0 catches the listed mistake ("forgetting the third crate")
      await movie.press(say(locale, "scanDone"));
      expect(movie.subtitle()).toBe(say(locale, "forgotThirdHandsOn", { extra }));
      expect(stage().querySelector(`[data-testid=crate-warn-${first.third}]`)).toBeTruthy();

      // Add 1 gem -> subtitle updates immediately after a hint so it never shows the stale "10" warning
      await movie.press(say(locale, "addGem"));
      expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "packStatus", { added: 1, total: 11 }));
      expect(movie.subtitle()).toBe(say(locale, "addedProgress", { total: 11, left: extra - 1 }));
      await movie.press(say(locale, "scanDone"));
      expect(movie.subtitle()).toBe(say(locale, "stillInThirdCrate", { total: 11, left: extra - 1 }));

      // Add the rest of the third crate's gems
      for (let step = 1; step < extra; step += 1) {
        await movie.press(say(locale, "addGem"));
      }
      await movie.run(1);
      expect(stage().querySelectorAll("[data-testid^=ones-cube-]").length).toBe(extra);
      expect(stage().textContent).not.toContain(say(locale, "thirdCrate"));
      expect(stageHasNumber(first.total)).toBe(true);

      // Challenge 3: independent three-crate shipment (no ten-block or answer shown beforehand)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hasTenBlock()).toBe(false);
      expect(stageHasNumber(second.total)).toBe(false);

      // Distractor 1: 10 (forgot the third crate after making 10!)
      const sp1 = second.crates[second.makeTen[0]];
      const sp2 = second.crates[second.makeTen[1]];
      const sExtra = second.crates[second.third];
      expect(movie.find("10")!.getAttribute("aria-disabled")).toBe("false");
      await movie.press("10");
      expect(movie.subtitle()).toBe(say(locale, "forgotThirdAlone", { a: sp1, b: sp2, extra: sExtra }));
      expect(movie.find("10")!.getAttribute("aria-disabled")).toBe("true");
      expect(stage().querySelector(`[data-testid=crate-warn-${second.third}]`)).toBeTruthy();

      // Distractor 2: two-crate sum (added two crates and forgot the other!)
      const dSum = twoCrateDistractor.sum;
      await movie.press(String(dSum));
      expect(movie.subtitle()).toBe(
        say(locale, "forgotOtherCrate", {
          value: dSum,
          a: second.crates[twoCrateDistractor.pair[0]],
          b: second.crates[twoCrateDistractor.pair[1]],
          missed: second.crates[twoCrateDistractor.missed],
        })
      );
      expect(stage().querySelector(`[data-testid=crate-warn-${twoCrateDistractor.missed}]`)).toBeTruthy();

      // Repeat tap on already-tried "10" is ignored (keeps the latest hint for dSum).
      const latestAloneHint = movie.subtitle();
      await movie.press("10");
      expect(movie.subtitle()).toBe(latestAloneHint);

      // Correct answer
      await movie.press(String(second.total));
      await movie.run(1);
      expect(hasTenBlock()).toBe(true);
      expect(stage().querySelectorAll("[data-testid^=ones-cube-]").length).toBe(sExtra);
      expect(stage().textContent).not.toContain(say(locale, "thirdCrate"));

      await seekTo(cueStart(locale, "anyPair", i % CRATE_NUMBERS.length) + 1);
      expect(stage().textContent).toContain("8 + 8 + 3  →  16 + 3 = 19");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }

    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("resets challenge state on seek and blocks seeking past an unsolved challenge", async () => {
    movie = await startMovie("g1-wn-l5", locale);
    const { first } = CRATE_NUMBERS[0]!;
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);

    // Seeking past an unsolved challenge stays clamped at pickPair
    await seekTo(9999);
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);

    // Wrong try on pickPair, then seek back to pickPair -> button resets cleanly
    const wrongLabel = pairLabel(locale, first.crates, [0, 1]);
    await movie.press(wrongLabel);
    expect(movie.find(wrongLabel)!.getAttribute("aria-disabled")).toBe("true");
    await seekTo(cueStart(locale, "pickPair"));
    await movie.run(0.5);
    expect(movie.find(wrongLabel)!.getAttribute("aria-disabled")).toBe("false");

    // Solve pickPair, move to packTotal, add 2 gems, then seek back to packTotal -> count resets to 0
    await movie.press(pairLabel(locale, first.crates, first.makeTen));
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "addGem"));
    await movie.press(say(locale, "addGem"));
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "packStatus", { added: 2, total: 12 }));
    await seekTo(cueStart(locale, "packTotal"));
    await movie.run(0.5);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "packStatus", { added: 0, total: 10 }));
  });

  it("supports reduced motion cleanly with full information and no skipped steps", async () => {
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
      movie = await startMovie("g1-wn-l5", locale);
      const { first, second } = CRATE_NUMBERS[0]!;
      await movie.run(60);
      await movie.press(pairLabel(locale, first.crates, first.makeTen));
      await movie.run(0.2);
      expect(hasTenBlock()).toBe(true);
      await movie.run(60);
      for (let i = 0; i < first.crates[first.third]; i += 1) {
        await movie.press(say(locale, "addGem"));
      }
      await movie.run(60);
      await movie.press(String(second.total));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
