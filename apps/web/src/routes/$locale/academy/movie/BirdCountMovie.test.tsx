// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { aliTouches, BIRD_COUNT_MOVIE, BIRD_NUMBERS } from "./BirdCountMovie";
import { MARK_R, CROWD, BERRY_PLACES, SPREAD } from "./birdCountArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [BIRD_COUNT_MOVIE, ...BIRD_COUNT_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => BIRD_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, value?: number) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return String(found).replace("{{value}}", String(value));
};
const say = (locale: Locale, key: string, value?: number) => text(locale, `birdCount.${key}`, value);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const named = (name: string) => [...stage().querySelectorAll("[role=button]")].filter((b) => b.getAttribute("aria-label") === name);
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toFind = () => movie.run(90);
const toCount = async (locale: Locale) => {
  await toFind();
  await movie.press(say(locale, "birdTwoSeeds"));
  await movie.run(60);
};
const countBirds = async (locale: Locale, birds: number) => {
  for (let i = 0; i < birds; i++) await movie.press(say(locale, "bird"));
};
const toStill = async (locale: Locale, birds: number) => {
  await toCount(locale);
  await countBirds(locale, birds);
  await movie.press(say(locale, "done"));
  await movie.run(60);
};
const toAlone = async (locale: Locale, birds: number) => {
  await toStill(locale, birds);
  await movie.press(String(birds));
  await movie.run(60);
};

describe("bird count numbers", () => {
  it.each(BIRD_NUMBERS)("fit the story: $birds birds, then $berries berries", (numbers) => {
    const { birds, twice, choices, berries } = numbers;
    expect(Math.max(birds + 1, berries)).toBeLessThanOrEqual(10);
    expect([...choices].sort()).toEqual([birds - 1, birds, birds + 1]);
    expect([birds, birds + 1]).not.toContain(berries);

    // Ali touches every bird, one of them twice, and never the same one twice in a row.
    const touches = aliTouches(numbers);
    expect(touches).toHaveLength(birds + 1);
    for (let i = 0; i < birds; i++) expect(touches.filter((bird) => bird === i)).toHaveLength(i === twice ? 2 : 1);
    touches.forEach((bird, i) => expect(bird).not.toBe(touches[i - 1]));
  });

  it("start small and go up to 10", () => {
    expect(BIRD_NUMBERS[0]!.birds).toBeLessThanOrEqual(4);
    const all = BIRD_NUMBERS.flatMap(({ birds, berries }) => [birds, berries]);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(all.at(-1)).toBe(10);
  });

  it("change every time, and so does the place of the right button", () => {
    expect(new Set(BIRD_NUMBERS.map(({ birds }) => birds)).size).toBe(BIRD_NUMBERS.length);
    expect(new Set(BIRD_NUMBERS.map(({ berries }) => berries)).size).toBe(BIRD_NUMBERS.length);
    expect(new Set(BIRD_NUMBERS.map(({ choices, birds }) => choices.indexOf(birds))).size).toBe(BIRD_NUMBERS.length);
  });

  it.each([["muddle", CROWD], ["spread", SPREAD], ["berries", BERRY_PLACES]] as const)("leaves a finger of room around everything (%s)", (_, places) => {
    // 44 px on a screen that is 300 px high, where the 440 high picture is at its smallest.
    expect((2 * MARK_R * 300) / 440).toBeGreaterThanOrEqual(44);
    places.forEach(([x, y], i) => {
      expect(y + MARK_R).toBeLessThanOrEqual(440);
      expect(Math.abs(x - 200) + MARK_R).toBeLessThanOrEqual(200);
      for (const [x2, y2] of places.slice(i + 1)) expect(Math.hypot(x - x2, y - y2)).toBeGreaterThanOrEqual(2 * MARK_R);
    });
  });

  it.each(PLAYS)("keep the movie between 90 and 200 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

/** Written out by hand, so a mistake in the code that fills in the numbers shows up here. */
const SPOKEN = [
  {
    en: { aliCount: "One, two, three, four, five!", found: "so five is too many", total: "Four!", same: "Still four!", check: "check! One, two, three, four, five, six! You" },
    id: { aliCount: "Satu, dua, tiga, empat, lima!", found: "jadi lima terlalu banyak", total: "Empat!", same: "Tetap empat!", check: "periksa! Satu, dua, tiga, empat, lima, enam! Kamu" },
  },
  {
    en: { aliCount: "One, two, three, four, five, six, seven!", found: "so seven is too many", total: "Six!", same: "Still six!", check: "five, six, seven, eight! You got it!" },
    id: { aliCount: "Satu, dua, tiga, empat, lima, enam, tujuh!", found: "jadi tujuh terlalu banyak", total: "Enam!", same: "Tetap enam!", check: "lima, enam, tujuh, delapan! Kamu benar!" },
  },
  {
    en: { aliCount: "six, seven, eight, nine!", found: "so nine is too many", total: "Eight!", same: "Still eight!", check: "eight, nine, ten! You got it!" },
    id: { aliCount: "enam, tujuh, delapan, sembilan!", found: "jadi sembilan terlalu banyak", total: "Delapan!", same: "Tetap delapan!", check: "delapan, sembilan, sepuluh! Kamu benar!" },
  },
];

describe.each(PLAYS)("bird count lines ($locale, version $version)", ({ locale, version }) => {
  it("say the right numbers, one word for each touch", () => {
    const { cues } = VERSIONS[version]!;
    const line = (id: string) => cues.find((cue) => cue.id === id)!;
    for (const [id, part] of Object.entries(SPOKEN[version]![locale])) expect(line(id).say[locale]).toContain(part);
    const spoken = cues.filter((cue) => cue.words);
    expect(spoken.map((cue) => cue.id)).toEqual(["aliCount", "check", "eat"]);
    for (const { id } of spoken) {
      const plain = (line: string) => line.toLowerCase().replace(/[!,]/g, "");
      expect(plain(line(id).words!.map((w) => w.say[locale]).join(" "))).toBe(plain(line(id).say[locale]));
    }
  });
});

describe.each(LOCALES)("bird count movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l1", locale, onFinish);
    for (const [i, { birds, berries }] of [...BIRD_NUMBERS, BIRD_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, birds);
      expect(named(say(locale, "berry"))).toHaveLength(berries);
      await movie.press(String(berries));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("shows two seeds only on the bird Ali counted twice, and hints at the others", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toFind();
    expect(named(say(locale, "birdOneSeed"))).toHaveLength(3);
    expect(named(say(locale, "birdTwoSeeds"))).toHaveLength(1);
    expect(stage().querySelectorAll("[data-testid=seed]")).toHaveLength(5);
    await movie.press(say(locale, "birdOneSeed"));
    expect(movie.subtitle()).toBe(say(locale, "oneSeed"));
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "birdTwoSeeds"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("gives each bird one number, and notices skipped and repeated birds", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toCount(locale);
    await movie.press(say(locale, "done"));
    expect(movie.subtitle()).toBe(say(locale, "start"));
    await countBirds(locale, 2);
    await movie.press(say(locale, "birdNumber", 2));
    expect(movie.subtitle()).toBe(say(locale, "again"));
    expect(named(say(locale, "birdNumber", 3))).toHaveLength(0);
    await countBirds(locale, 1);
    await movie.press(say(locale, "done"));
    expect(movie.subtitle()).toBe(say(locale, "skipped"));
    expect(isTurn(locale)).toBe(true);
    await movie.keys(say(locale, "bird"), "Enter");
    expect(named(say(locale, "birdNumber", 4))).toHaveLength(1);
    await movie.press(say(locale, "done"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("asks again when the birds only look like more or less, and lets the learner recount", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toStill(locale, 4);
    expect(named(say(locale, "bird"))).toHaveLength(4);
    expect(stage().textContent).not.toMatch(/\d/);
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "looksMore"));
    await countBirds(locale, 4);
    expect(named(say(locale, "birdNumber", 4))).toHaveLength(1);
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "looksLess"));
    expect(isTurn(locale)).toBe(true);
    await movie.press("4");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("helps with the berries only as much as needed", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    expect(stage().textContent).not.toMatch(/\d/);
    await movie.press(say(locale, "berry"));
    expect(named(say(locale, "berryTick"))).toHaveLength(1);
    await movie.press(say(locale, "berryTick"));
    expect(movie.subtitle()).toBe(say(locale, "berryAgain"));
    await movie.press("10");
    expect(movie.subtitle()).toBe(say(locale, "tooMany"));
    // A wrong answer clears the ticks, so the learner can count again.
    expect(named(say(locale, "berry"))).toHaveLength(6);
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "together"));
    for (let i = 0; i < 6; i++) await movie.press(say(locale, "berry"));
    expect(named(say(locale, "berryNumber", 6))).toHaveLength(1);
    await movie.press(say(locale, "berryNumber", 6));
    expect(movie.subtitle()).toBe(say(locale, "allChoose"));
    await movie.press("6");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("fits the hint for a second touch to what is touched", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toCount(locale);
    await countBirds(locale, 4);
    await movie.press(say(locale, "birdNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "allPress"));
    await movie.press(say(locale, "done"));
    await movie.run(60);
    await countBirds(locale, 2);
    await movie.press(say(locale, "birdNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "again"));
    await countBirds(locale, 2);
    await movie.press(say(locale, "birdNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "allChoose"));
    await movie.press("4");
    await movie.run(60);
    await movie.press("1");
    await movie.press("2");
    await movie.press(say(locale, "berry"));
    await movie.press(say(locale, "berryNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "berryNumberAgain"));
  });

  it("shows no numbers from a finished count after going back", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toStill(locale, 4);
    const numbers = () => [...stage().querySelectorAll("[data-testid=number]")].length;
    for (const id of ["aliCount", "doubt", "how"]) {
      await seekTo(cueStart(locale, id) + 0.1);
      expect(numbers()).toBe(0);
    }
    await seekTo(cueStart(locale, "count"));
    expect(numbers()).toBe(0);
    await countBirds(locale, 4);
    expect(numbers()).toBe(4);
    await movie.press(say(locale, "done"));
    await movie.run(60);
    await movie.press("4");
    await movie.run(60);
    await movie.press("1");
    await movie.press("2");
    for (let i = 0; i < 6; i++) await movie.press(say(locale, "berry"));
    expect(numbers()).toBe(6);
    await movie.press("6");
    await movie.run(1);
    await seekTo(cueStart(locale, "berries") + 3);
    expect(numbers()).toBe(0);
    await seekTo(cueStart(locale, "wind") + 3);
    expect(numbers()).toBe(0);
  });

  it("lets every bird carry one berry from the tray to its branch and eat all of it", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    await movie.press("6");
    await movie.run(1);
    const count = (kind: string) => stage().querySelectorAll(`[data-testid=${kind}]`).length;
    const call = cueStart(locale, "eat") + 3.5;
    const seen = { carried: 0, meal: 0 };
    for (let e = 0; e < 3.3; e += 0.3) {
      await seekTo(call + e);
      expect(count("tray-berry") + count("carried") + count("meal")).toBe(6);
      seen.carried = Math.max(seen.carried, count("carried"));
      seen.meal = Math.max(seen.meal, count("meal"));
    }
    expect(seen.carried).toBeGreaterThan(1);
    expect(seen.meal).toBe(4);
    await seekTo(cueStart(locale, "bye") + 0.5);
    expect([count("bird"), count("tray-berry"), count("carried"), count("meal")]).toEqual([4, 2, 0, 0]);
  });

  it("puts birds and berries on board without flying when motion is reduced", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    await movie.press("6");
    await movie.run(1);
    const places = (kind: string) => [...stage().querySelectorAll(`[data-testid=${kind}]`)].map((e) => e.getAttribute("transform"));
    for (const [id, kind, from] of [["rest", "bird", SPREAD.slice(0, 4)], ["name", "berry", BERRY_PLACES.slice(0, 6)]] as const) {
      const still = from.map(([x, y]) => `translate(${x} ${y}) scale(1)`);
      const left: number[] = [];
      for (let e = 0; e < 3.4; e += 0.2) {
        await seekTo(cueStart(locale, id) + e);
        const now = places(kind);
        for (const place of now) expect(still).toContain(place);
        left.push(now.length);
      }
      expect(left[0]).toBe(from.length);
      expect(left[left.length - 1]).toBe(0);
      expect(new Set(left).size).toBeGreaterThan(3);
    }
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l1", locale);
    const look = () => new Set(stage().innerHTML.match(/ [\w-]+="[^"]*\d[^"]*"/g));
    // A size, place or opacity that is there for only a tenth of a second belongs to an animation.
    const passing: string[] = [];
    const watch = async () => {
      let before = look();
      let fresh: string[] = [];
      for (let i = 0; i < 900 && !isTurn(locale); i++) {
        await movie.run(0.1);
        const now = look();
        passing.push(...fresh.filter((value) => !now.has(value)).map((value) => `${movie.subtitle()}:${value}`));
        fresh = [...now].filter((value) => !before.has(value));
        before = now;
      }
    };
    await watch();
    await movie.press(say(locale, "birdTwoSeeds"));
    await watch();
    await countBirds(locale, 4);
    await movie.press(say(locale, "done"));
    await watch();
    await movie.press("4");
    await watch();
    await movie.press("6");
    await watch();
    expect(passing).toEqual([]);
  }, 30_000);

  it("keeps Ali's finger on the bird that is counted, also with reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l1", locale);
    const touches = aliTouches(BIRD_NUMBERS[0]!);
    for (const [i, bird] of touches.entries()) {
      await seekTo(cueStart(locale, "aliCount") + 0.6 + i * 0.95 + 0.2);
      const [x, y] = CROWD[bird]!;
      expect(stage().querySelector("[data-testid=finger] g")!.getAttribute("transform")).toBe(`translate(${x} ${y + 4})`);
      expect(stage().querySelector("[data-testid=finger] text")!.textContent).toBe(String(i + 1));
    }
  });

  it("says too few when the first answer for the berries is too small", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "tooFew"));
  });

  it("starts a challenge clean after going back, and cannot skip one", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await seekTo(999);
    await movie.run(1);
    expect(named(say(locale, "birdTwoSeeds"))).toHaveLength(1);
    await movie.press(say(locale, "birdTwoSeeds"));
    await movie.run(60);
    await countBirds(locale, 2);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(named(say(locale, "birdNumber", 2))).toHaveLength(1);
    await seekTo(cueStart(locale, "how"));
    expect(stage().querySelectorAll("[data-testid=seed]")).toHaveLength(0);
    await movie.run(60);
    expect(named(say(locale, "bird"))).toHaveLength(4);
  });
});
