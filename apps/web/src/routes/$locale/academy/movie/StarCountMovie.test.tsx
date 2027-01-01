// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { aliTouches, STAR_COUNT_MOVIE, STAR_NUMBERS } from "./StarCountMovie";
import { MARK_R, MUDDLE, ORB_PLACES, SPREAD } from "./starCountArt";
import { buildTimeline } from "./timeline";

const VERSIONS = [STAR_COUNT_MOVIE, ...STAR_COUNT_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => STAR_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, value?: number) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return String(found).replace("{{value}}", String(value));
};
const say = (locale: Locale, key: string, value?: number) => text(locale, `starCount.${key}`, value);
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
  await movie.press(say(locale, "starTwoDots"));
  await movie.run(60);
};
const countStars = async (locale: Locale, stars: number) => {
  for (let i = 0; i < stars; i++) await movie.press(say(locale, "star"));
};
const toStill = async (locale: Locale, stars: number) => {
  await toCount(locale);
  await countStars(locale, stars);
  await movie.press(say(locale, "done"));
  await movie.run(60);
};
const toAlone = async (locale: Locale, stars: number) => {
  await toStill(locale, stars);
  await movie.press(String(stars));
  await movie.run(60);
};

describe("star count numbers", () => {
  it.each(STAR_NUMBERS)("fit the story: $stars stars, then $orbs orbs", (numbers) => {
    const { stars, twice, choices, orbs } = numbers;
    expect(Math.max(stars + 1, orbs)).toBeLessThanOrEqual(10);
    expect([...choices].sort()).toEqual([stars - 1, stars, stars + 1]);
    expect([stars, stars + 1]).not.toContain(orbs);

    // Ali touches every star, one of them twice, and never the same one twice in a row.
    const touches = aliTouches(numbers);
    expect(touches).toHaveLength(stars + 1);
    for (let i = 0; i < stars; i++) expect(touches.filter((star) => star === i)).toHaveLength(i === twice ? 2 : 1);
    touches.forEach((star, i) => expect(star).not.toBe(touches[i - 1]));
  });

  it("start small and go up to 10", () => {
    expect(STAR_NUMBERS[0]!.stars).toBeLessThanOrEqual(4);
    const all = STAR_NUMBERS.flatMap(({ stars, orbs }) => [stars, orbs]);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(all.at(-1)).toBe(10);
  });

  it("change every time, and so does the place of the right button", () => {
    expect(new Set(STAR_NUMBERS.map(({ stars }) => stars)).size).toBe(STAR_NUMBERS.length);
    expect(new Set(STAR_NUMBERS.map(({ orbs }) => orbs)).size).toBe(STAR_NUMBERS.length);
    expect(new Set(STAR_NUMBERS.map(({ choices, stars }) => choices.indexOf(stars))).size).toBe(STAR_NUMBERS.length);
  });

  it.each([["muddle", MUDDLE], ["spread", SPREAD], ["orbs", ORB_PLACES]] as const)("leaves a finger of room around everything (%s)", (_, places) => {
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

describe.each(PLAYS)("star count lines ($locale, version $version)", ({ locale, version }) => {
  it("say the right numbers, one word for each touch", () => {
    const { cues } = VERSIONS[version]!;
    const line = (id: string) => cues.find((cue) => cue.id === id)!;
    for (const [id, part] of Object.entries(SPOKEN[version]![locale])) expect(line(id).say[locale]).toContain(part);
    const spoken = cues.filter((cue) => cue.words);
    expect(spoken.map((cue) => cue.id)).toEqual(["aliCount", "check", "launch"]);
    for (const { id } of spoken) {
      const plain = (line: string) => line.toLowerCase().replace(/[!,]/g, "");
      expect(plain(line(id).words!.map((w) => w.say[locale]).join(" "))).toBe(plain(line(id).say[locale]));
    }
  });
});

describe.each(LOCALES)("star count movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l1", locale, onFinish);
    for (const [i, { stars, orbs }] of [...STAR_NUMBERS, STAR_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, stars);
      expect(named(say(locale, "orb"))).toHaveLength(orbs);
      await movie.press(String(orbs));
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("shows two dots only on the star Ali counted twice, and hints at the others", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toFind();
    expect(named(say(locale, "starOneDot"))).toHaveLength(3);
    expect(named(say(locale, "starTwoDots"))).toHaveLength(1);
    expect(stage().querySelectorAll("[data-testid=dot]")).toHaveLength(5);
    await movie.press(say(locale, "starOneDot"));
    expect(movie.subtitle()).toBe(say(locale, "oneDot"));
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "starTwoDots"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("gives each star one number, and notices skipped and repeated stars", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toCount(locale);
    await movie.press(say(locale, "done"));
    expect(movie.subtitle()).toBe(say(locale, "start"));
    await countStars(locale, 2);
    await movie.press(say(locale, "starNumber", 2));
    expect(movie.subtitle()).toBe(say(locale, "again"));
    expect(named(say(locale, "starNumber", 3))).toHaveLength(0);
    await countStars(locale, 1);
    await movie.press(say(locale, "done"));
    expect(movie.subtitle()).toBe(say(locale, "skipped"));
    expect(isTurn(locale)).toBe(true);
    await movie.keys(say(locale, "star"), "Enter");
    expect(named(say(locale, "starNumber", 4))).toHaveLength(1);
    await movie.press(say(locale, "done"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("asks again when the stars only look like more or less, and lets the learner recount", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toStill(locale, 4);
    expect(named(say(locale, "star"))).toHaveLength(4);
    expect(stage().textContent).not.toMatch(/\d/);
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "looksMore"));
    await countStars(locale, 4);
    expect(named(say(locale, "starNumber", 4))).toHaveLength(1);
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "looksLess"));
    expect(isTurn(locale)).toBe(true);
    await movie.press("4");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("helps with the orbs only as much as needed", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    expect(stage().textContent).not.toMatch(/\d/);
    await movie.press(say(locale, "orb"));
    expect(named(say(locale, "orbTick"))).toHaveLength(1);
    await movie.press(say(locale, "orbTick"));
    expect(movie.subtitle()).toBe(say(locale, "orbAgain"));
    await movie.press("10");
    expect(movie.subtitle()).toBe(say(locale, "tooMany"));
    // A wrong answer clears the ticks, so the learner can count again.
    expect(named(say(locale, "orb"))).toHaveLength(6);
    await movie.press("5");
    expect(movie.subtitle()).toBe(say(locale, "together"));
    for (let i = 0; i < 6; i++) await movie.press(say(locale, "orb"));
    expect(named(say(locale, "orbNumber", 6))).toHaveLength(1);
    await movie.press(say(locale, "orbNumber", 6));
    expect(movie.subtitle()).toBe(say(locale, "allChoose"));
    await movie.press("6");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("fits the hint for a second touch to what is touched", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toCount(locale);
    await countStars(locale, 4);
    await movie.press(say(locale, "starNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "allPress"));
    await movie.press(say(locale, "done"));
    await movie.run(60);
    await countStars(locale, 2);
    await movie.press(say(locale, "starNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "again"));
    await countStars(locale, 2);
    await movie.press(say(locale, "starNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "allChoose"));
    await movie.press("4");
    await movie.run(60);
    await movie.press("1");
    await movie.press("2");
    await movie.press(say(locale, "orb"));
    await movie.press(say(locale, "orbNumber", 1));
    expect(movie.subtitle()).toBe(say(locale, "orbNumberAgain"));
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
    await countStars(locale, 4);
    expect(numbers()).toBe(4);
    await movie.press(say(locale, "done"));
    await movie.run(60);
    await movie.press("4");
    await movie.run(60);
    await movie.press("1");
    await movie.press("2");
    for (let i = 0; i < 6; i++) await movie.press(say(locale, "orb"));
    expect(numbers()).toBe(6);
    await movie.press("6");
    await movie.run(1);
    await seekTo(cueStart(locale, "orbs") + 3);
    expect(numbers()).toBe(0);
    await seekTo(cueStart(locale, "wind") + 3);
    expect(numbers()).toBe(0);
  });

  it("puts stars and orbs on board without flying when motion is reduced", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    await movie.press("6");
    await movie.run(1);
    const places = (kind: string) => [...stage().querySelectorAll(`[data-testid=${kind}]`)].map((e) => e.getAttribute("transform"));
    for (const [id, kind, from] of [["load", "star", SPREAD.slice(0, 4)], ["name", "orb", ORB_PLACES.slice(0, 6)]] as const) {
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
    await movie.press(say(locale, "starTwoDots"));
    await watch();
    await countStars(locale, 4);
    await movie.press(say(locale, "done"));
    await watch();
    await movie.press("4");
    await watch();
    await movie.press("6");
    await watch();
    expect(passing).toEqual([]);
  }, 30_000);

  it("keeps Ali's finger on the star that is counted, also with reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l1", locale);
    const touches = aliTouches(STAR_NUMBERS[0]!);
    for (const [i, star] of touches.entries()) {
      await seekTo(cueStart(locale, "aliCount") + 0.6 + i * 0.95 + 0.2);
      const [x, y] = MUDDLE[star]!;
      expect(stage().querySelector("[data-testid=finger] g")!.getAttribute("transform")).toBe(`translate(${x} ${y + 4})`);
      expect(stage().querySelector("[data-testid=finger] text")!.textContent).toBe(String(i + 1));
    }
  });

  it("says too few when the first answer for the orbs is too small", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await toAlone(locale, 4);
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "tooFew"));
  });

  it("starts a challenge clean after going back, and cannot skip one", async () => {
    movie = await startMovie("g1-n10-l1", locale);
    await seekTo(999);
    await movie.run(1);
    expect(named(say(locale, "starTwoDots"))).toHaveLength(1);
    await movie.press(say(locale, "starTwoDots"));
    await movie.run(60);
    await countStars(locale, 2);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(named(say(locale, "starNumber", 2))).toHaveLength(1);
    await seekTo(cueStart(locale, "how"));
    expect(stage().querySelectorAll("[data-testid=dot]")).toHaveLength(0);
    await movie.run(60);
    expect(named(say(locale, "star"))).toHaveLength(4);
  });
});
