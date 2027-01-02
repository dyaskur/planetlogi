// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { carX, LINE_Y } from "./ferryLineArt";
import { FERRY_LINE_MOVIE, LINE_NUMBERS } from "./FerryLineMovie";
import { startMovie } from "./movieTestKit";
import { ordinalBadge } from "./numberWords";
import { buildTimeline } from "./timeline";

const VERSIONS = [FERRY_LINE_MOVIE, ...FERRY_LINE_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => LINE_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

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
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `ferryLine.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const hasTicket = (pos: number) => Boolean(stage().querySelector(`[data-testid=ticket-${pos}]`));
const hasWrongTicket = (pos: number) => Boolean(stage().querySelector(`[data-testid=wrong-ticket-${pos}]`));
const hasFlag = (pos: number) => Boolean(stage().querySelector(`[data-testid=flag-${pos}]`));
const tapPicture = (id: string) => act(async () => void stage().querySelector(`[data-testid=${id}]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const hasGull = (pos: number) => Boolean(stage().querySelector(`[data-testid=gull-${pos}]`));

/** All ten cars stand on the ferry, and the first one drove the farthest. */
const expectAllAboard = () => {
  const cars = [...stage().querySelectorAll("[data-testid^=boarded-]")].map((car) => car.getAttribute("transform")!.match(/translate\((\S+) (\S+)\)/)!.slice(1).map(Number));
  expect(cars).toHaveLength(10);
  expect(new Set(cars.map(([, y]) => y)).size).toBe(1);
  expect(cars.map(([x]) => x)).toEqual(cars.map(([x]) => x!).sort((a, b) => b - a));
};

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) =>
  buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toFlagFirst = () => movie.run(60);
const toFindSecond = async (locale: Locale, firstTarget: number) => {
  await toFlagFirst();
  await movie.press(ordinalBadge(locale, firstTarget));
  await movie.run(60);
};
const toMystery = async (locale: Locale, firstTarget: number, secondTarget: number) => {
  await toFindSecond(locale, firstTarget);
  await movie.press(ordinalBadge(locale, secondTarget));
  await movie.run(60);
};

describe("ferry line numbers", () => {
  it.each(LINE_NUMBERS)(
    "fit the story and layout: first=$firstTarget, second=$secondTarget, mystery=$mysteryTarget",
    ({ firstTarget, firstOptions, secondTarget, secondOptions, mysteryTarget, mysteryOptions }) => {
      expect(firstTarget).toBeGreaterThanOrEqual(2);
      expect(firstTarget).toBeLessThanOrEqual(5);
      expect(secondTarget).toBeGreaterThanOrEqual(7);
      expect(secondTarget).toBeLessThanOrEqual(10);
      expect(mysteryTarget).toBeGreaterThanOrEqual(5);
      expect(mysteryTarget).toBeLessThanOrEqual(9);
      expect(firstOptions).toContain(firstTarget);
      expect(secondOptions).toContain(secondTarget);
      expect(mysteryOptions).toContain(mysteryTarget);
      expect(carX(1) - 16).toBeGreaterThanOrEqual(0);
      expect(carX(10) + 16).toBeLessThanOrEqual(400);
      expect(LINE_Y + 42).toBeLessThanOrEqual(440);
    }
  );

  it("start with 4th and 9th, vary every set, and move the right button each time", () => {
    expect(LINE_NUMBERS[0]!.firstTarget).toBe(4);
    expect(LINE_NUMBERS[0]!.secondTarget).toBe(9);
    expect(new Set(LINE_NUMBERS.map((n) => n.firstTarget)).size).toBe(LINE_NUMBERS.length);
    expect(new Set(LINE_NUMBERS.map((n) => n.secondTarget)).size).toBe(LINE_NUMBERS.length);
    expect(new Set(LINE_NUMBERS.map((n) => n.mysteryTarget)).size).toBe(LINE_NUMBERS.length);
    expect(new Set(LINE_NUMBERS.map((n) => n.firstOptions.indexOf(n.firstTarget))).size).toBe(LINE_NUMBERS.length);
    expect(new Set(LINE_NUMBERS.map((n) => n.secondOptions.indexOf(n.secondTarget))).size).toBe(LINE_NUMBERS.length);
    expect(new Set(LINE_NUMBERS.map((n) => n.mysteryOptions.indexOf(n.mysteryTarget))).size).toBe(LINE_NUMBERS.length);
  });

  it.each(PLAYS)("keep the movie between 60 and 200 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(60);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

const SPOKEN = [
  {
    en: { order: "fourth car", gotFirst: "fourth car", beyond: "ninth car", gotMystery: "seventh car" },
    id: { order: "mobil keempat", gotFirst: "mobil keempat", beyond: "mobil kesembilan", gotMystery: "mobil ketujuh" },
  },
  {
    en: { order: "third car", gotFirst: "third car", beyond: "eighth car", gotMystery: "sixth car" },
    id: { order: "mobil ketiga", gotFirst: "mobil ketiga", beyond: "mobil kedelapan", gotMystery: "mobil keenam" },
  },
  {
    en: { order: "fifth car", gotFirst: "fifth car", beyond: "tenth car", gotMystery: "eighth car" },
    id: { order: "mobil kelima", gotFirst: "mobil kelima", beyond: "mobil kesepuluh", gotMystery: "mobil kedelapan" },
  },
];

it.each(PLAYS)("says the right ordinals ($locale, version $version)", ({ locale, version }) => {
  for (const [id, part] of Object.entries(SPOKEN[version]![locale])) {
    expect(VERSIONS[version]!.cues.find((cue) => cue.id === id)!.say[locale]).toContain(part);
  }
});

describe.each(LOCALES)("ferry line movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l4", locale, onFinish);
    for (const [i, { firstTarget, secondTarget, mysteryTarget }] of [...LINE_NUMBERS, LINE_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toMystery(locale, firstTarget, secondTarget);
      expect(isTurn(locale)).toBe(true);
      expect(hasGull(mysteryTarget)).toBe(true);
      await movie.press(ordinalBadge(locale, mysteryTarget));
      await movie.run(120);
      expectAllAboard();
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("lights up each car when Ali says its position", async () => {
    movie = await startMovie("g1-n10-l4", locale);
    await movie.run(1);
    const cue = FERRY_LINE_MOVIE.cues.find(({ id }) => id === "count")!;
    const spoken = cue.words!.slice(1);
    expect(spoken).toHaveLength(10);
    expect(cue.sfx!.map(({ at }) => at)).toEqual(spoken.map(({ at }) => at));
    const lit = () => [...stage().querySelectorAll("[data-testid^=car-]")].filter((car) => car.querySelector("[data-testid=lit]")).map((car) => car.textContent);
    for (const [i, { at }] of spoken.entries()) {
      await seekTo(cueStart(locale, "count") + at + 0.3);
      expect(lit()).toEqual([ordinalBadge(locale, i + 1)]);
    }
  });

  it("shows four wrong tickets in the story, then only one", async () => {
    movie = await startMovie("g1-n10-l4", locale);
    await seekTo(cueStart(locale, "oopsFour") + 1);
    await movie.run(0.3);
    expect([1, 2, 3, 4, 5].map(hasWrongTicket)).toEqual([true, true, true, true, false]);
    await seekTo(cueStart(locale, "oopsFour") + 4);
    await movie.run(0.3);
    expect([1, 2, 3, 4, 5].map(hasWrongTicket)).toEqual([false, false, false, false, false]);
    expect(hasTicket(4)).toBe(true);
  });

  it("lets the learner tap a car or its number to give the ticket", async () => {
    movie = await startMovie("g1-n10-l4", locale);
    await toFlagFirst();
    expect(isTurn(locale)).toBe(true);
    expect(movie.container.textContent).toContain(text(locale, "tapHere"));
    const wrongSpot = (pos: number) => say(locale, "wrongSpot", { picked: ordinalBadge(locale, pos), target: ordinalBadge(locale, 4) });

    // Next to the cars, for example on the sea, Ali says where to tap. The cars stay on top.
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(say(locale, "tapCar"));
    const order = [...stage().querySelectorAll("[data-testid=picture-tap],[data-testid^=tap-car-]")].map((el) => el.getAttribute("data-testid"));
    expect(order).toEqual(["picture-tap", ...Array.from({ length: 10 }, (_, i) => `tap-car-${i + 1}`)]);

    // A wrong car lights up and crosses out its number. A car without a button works too.
    await tapPicture("tap-car-3");
    expect(movie.subtitle()).toBe(wrongSpot(3));
    expect(movie.find(ordinalBadge(locale, 3))!.getAttribute("aria-disabled")).toBe("true");
    expect(stage().querySelector("[data-testid=car-3] [data-testid=lit]")).toBeTruthy();
    await tapPicture("tap-car-8");
    expect(movie.subtitle()).toBe(wrongSpot(8));
    await movie.press(ordinalBadge(locale, 5));
    expect(movie.subtitle()).toBe(wrongSpot(5));

    await tapPicture("tap-car-4");
    await movie.run(1);
    expect(hasTicket(4)).toBe(true);
    expect(hasTicket(3)).toBe(false);
    expect(stage().querySelector("[data-testid^=tap-car-]")).toBeNull();
  });

  it("gives directional hints in challenge 2 and waves Grandpa's flag on solve", async () => {
    movie = await startMovie("g1-n10-l4", locale);
    await toFindSecond(locale, 4);
    expect(isTurn(locale)).toBe(true);

    // Too early (8th)
    await movie.press(ordinalBadge(locale, 8));
    expect(movie.subtitle()).toBe(
      say(locale, "tooEarly", { picked: ordinalBadge(locale, 8), target: ordinalBadge(locale, 9) })
    );

    // Too late (10th)
    await movie.press(ordinalBadge(locale, 10));
    expect(movie.subtitle()).toBe(
      say(locale, "tooLate", { picked: ordinalBadge(locale, 10), target: ordinalBadge(locale, 9) })
    );

    // The cars can be tapped here too: first one without a button, then the 9th.
    await tapPicture("tap-car-2");
    expect(movie.subtitle()).toBe(say(locale, "tooEarly", { picked: ordinalBadge(locale, 2), target: ordinalBadge(locale, 9) }));
    await tapPicture("tap-car-9");
    await movie.run(1);
    expect(hasFlag(9)).toBe(true);
  });

  it("hides badges during the mystery challenge and resets tries on seek", async () => {
    movie = await startMovie("g1-n10-l4", locale);
    await toMystery(locale, 4, 9);
    expect(stage().querySelector("[data-testid=car-7]")?.textContent).toContain("?");

    // The answer is a number now, so a tap on the cars only explains where to tap.
    expect(stage().querySelector("[data-testid^=tap-car-]")).toBeNull();
    await tapPicture("picture-tap");
    expect(movie.subtitle()).toBe(text(locale, "tapYellow"));
    expect(isTurn(locale)).toBe(true);

    const wrongSix = ordinalBadge(locale, 6);
    await movie.press(wrongSix);
    expect(movie.subtitle()).toBe(say(locale, "countAgain", { picked: wrongSix }));
    expect(movie.find(wrongSix)!.getAttribute("aria-disabled")).toBe("true");

    // Seek back to flagFirst resets tries cleanly
    await seekTo(cueStart(locale, "flagFirst"));
    await movie.run(0.5);
    expect(isTurn(locale)).toBe(true);
    for (const pos of LINE_NUMBERS[0]!.firstOptions) expect(movie.find(ordinalBadge(locale, pos))!.getAttribute("aria-disabled")).toBe("false");
  });

  it("supports reduced motion without breaking the finale", async () => {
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
      movie = await startMovie("g1-n10-l4", locale);
      await toMystery(locale, 4, 9);
      await movie.press(ordinalBadge(locale, 7));
      await movie.run(120);
      expectAllAboard();
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    } finally {
      window.matchMedia = previous;
    }
  });
});
