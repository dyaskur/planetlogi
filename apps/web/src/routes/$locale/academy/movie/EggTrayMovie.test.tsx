// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MovieAudio } from "./movieAudio";
import { startMovie } from "./movieTestKit";
import { EGG_TRAY_MOVIE, TRAY_NUMBERS } from "./EggTrayMovie";
import { TRAY_Y } from "./starTrayArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [EGG_TRAY_MOVIE, ...EGG_TRAY_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => TRAY_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `eggTray.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const tapPicture = (id: string) => act(async () => void stage().querySelector(`[data-testid=${id}]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const hasOverflow = () => Boolean(stage().querySelector("[data-testid=overflow-eggs]"));
const addedEggCount = () => stage().querySelectorAll("[data-testid^=egg-added-]").length;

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

describe("egg tray numbers", () => {
  it.each(TRAY_NUMBERS)(
    "fit make-10 bonds and layout: have=$have, need=$need, aloneHave=$aloneHave, aloneNeed=$aloneNeed",
    ({ have, need, guessOptions, aloneHave, aloneNeed, aloneOptions }) => {
      expect(have + need).toBe(10);
      expect(aloneHave + aloneNeed).toBe(10);
      expect(guessOptions).toContain(need);
      expect(guessOptions).toContain(10);
      expect(aloneOptions).toContain(aloneNeed);
      expect(aloneOptions).toContain(10);
      expect(TRAY_Y + 36).toBeLessThanOrEqual(440);
    }
  );

  it("start with 6+4=10 and 9+1=10, and move the right button across replays", () => {
    expect(TRAY_NUMBERS[0]!.have).toBe(6);
    expect(TRAY_NUMBERS[0]!.need).toBe(4);
    expect(TRAY_NUMBERS[0]!.aloneHave).toBe(9);
    expect(TRAY_NUMBERS[0]!.aloneNeed).toBe(1);
    expect(new Set(TRAY_NUMBERS.map((n) => n.guessOptions.indexOf(n.need))).size).toBe(TRAY_NUMBERS.length);
    expect(new Set(TRAY_NUMBERS.map((n) => n.aloneOptions.indexOf(n.aloneNeed))).size).toBe(TRAY_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 90 and 150 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("egg tray movie (%s)", (locale) => {
  it("plays every set with wrong answers, hands-on fill, hints, and replay reset", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l6", locale, onFinish);
    for (const [i, { have, need, aloneHave, aloneNeed, aloneOptions }] of [
      ...TRAY_NUMBERS,
      TRAY_NUMBERS[0]!,
    ].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: "adding 10 more" misconception trap + replay reset check
      await toGuess();
      expect(isTurn(locale)).toBe(true);
      expect(movie.find("10")!.getAttribute("aria-disabled")).toBe("false");
      await movie.press("10");
      expect(movie.subtitle()).toBe(say(locale, "addTenMistake", { have }));
      expect(movie.find("10")!.getAttribute("aria-disabled")).toBe("true");
      expect(hasOverflow()).toBe(true);

      // Solve Challenge 1
      await movie.press(String(need));
      await movie.run(60);

      // Challenge 2: hands-on filling the tray one egg at a time
      expect(isTurn(locale)).toBe(true);
      expect(addedEggCount()).toBe(0);
      for (let step = 1; step <= need; step += 1) {
        await movie.press(say(locale, "addEgg"));
      }
      await movie.run(1);
      expect(addedEggCount()).toBe(need);

      // Advance to Challenge 3 (independent make-10)
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.find("10")!.getAttribute("aria-disabled")).toBe("false");
      await movie.press("10");
      expect(movie.subtitle()).toBe(say(locale, "addTenMistake", { have: aloneHave }));
      const otherWrong = aloneOptions.find((n) => n !== aloneNeed && n !== 10)!;
      await movie.press(String(otherWrong));
      expect(movie.subtitle()).toBe(say(locale, "countOnHint", { have: aloneHave }));

      // Solve Challenge 3 and finish
      await movie.press(String(aloneNeed));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("lets every egg fly from the nest to its hole, also the last one", async () => {
    movie = await startMovie("g1-n10-l6", locale);
    await toGuess();
    await movie.press("4");
    await movie.run(60);
    const place = (id: string) => stage().querySelector(`[data-testid=${id}]`)!.getAttribute("transform")!.match(/translate\(([^)]+)\)/)![1];
    for (const hole of [7, 8, 9, 10]) {
      await movie.press(say(locale, "addEgg"));
      await movie.run(0.2);
      expect(place(`egg-added-${hole}`)).not.toBe(place(`hole-${hole}`));
      await movie.run(0.6);
      expect(place(`egg-added-${hole}`)).toBe(place(`hole-${hole}`));
    }
  });

  it("points at the green button and says what to do after each tap", async () => {
    movie = await startMovie("g1-n10-l6", locale);
    await toGuess();
    expect(movie.container.textContent).toContain(text(locale, "tapHere"));
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(text(locale, "tapYellow"));
    await movie.press("4");
    await movie.run(60);

    const hand = () => Boolean(movie.find(say(locale, "addEgg"))!.querySelector("svg[viewBox='-28 -26 62 84']"));
    expect(hand()).toBe(true);
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(say(locale, "tapGreen"));
    expect(addedEggCount()).toBe(0);

    await movie.press(say(locale, "addEgg"));
    expect(movie.subtitle()).toBe("7");
    await movie.run(3);
    expect(hand()).toBe(false);
    expect(movie.subtitle()).toBe(say(locale, "tapAgain", { count: 3 }));
    // A tap on the picture, also right after an egg, does not lose the next step.
    await movie.press(say(locale, "addEgg"));
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(say(locale, "tapGreen"));
    const said = vi.spyOn(MovieAudio.prototype, "say");
    await movie.run(6);
    expect(movie.subtitle()).toBe(say(locale, "tapAgain", { count: 2 }));
    expect(said.mock.calls.map(([line]) => line)).toEqual([say(locale, "tapAgain", { count: 2 })]);
    said.mockRestore();
    // It also works when the movie is paused, and starts it again.
    await movie.press(text(locale, "pause"));
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(say(locale, "tapGreen"));
    expect(movie.find(text(locale, "pause"))).toBeTruthy();
    await movie.run(6);
    // The hand comes back when nothing happens.
    expect(hand()).toBe(true);

    await movie.press(say(locale, "addEgg"));
    await movie.run(3);
    expect(movie.subtitle()).toBe(say(locale, "tapAgain_one", { count: 1 }));
    await movie.press(say(locale, "addEgg"));
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
  });

  it("explains picking the existing count and resets tries on seek", async () => {
    movie = await startMovie("g1-n10-l6", locale);
    await toGuess();
    await movie.press("6");
    expect(movie.subtitle()).toBe(say(locale, "sameAsHave", { have: 6 }));
    expect(movie.find("6")!.getAttribute("aria-disabled")).toBe("true");

    // Seek back to guess resets tried buttons
    await seekTo(cueStart(locale, "guess"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    expect(movie.find("6")!.getAttribute("aria-disabled")).toBe("false");
  });

  it("supports reduced motion cleanly", async () => {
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
      movie = await startMovie("g1-n10-l6", locale);
      await toGuess();
      await movie.press("4");
      await movie.run(60);
      for (let i = 0; i < 4; i += 1) await movie.press(say(locale, "addEgg"));
      await movie.run(120);
      await movie.press("1");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
