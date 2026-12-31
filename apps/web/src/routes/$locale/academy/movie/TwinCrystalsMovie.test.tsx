// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it } from "vitest";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { TWIN_CRYSTALS_MOVIE, TWIN_NUMBERS } from "./TwinCrystalsMovie";

const VERSIONS = [TWIN_CRYSTALS_MOVIE, ...TWIN_CRYSTALS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => TWIN_NUMBERS.map((numbers, version) => ({ locale, version, ...numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const multiples = (step: number, upTo: number) => Array.from({ length: Math.floor(upTo / step) }, (_, i) => (i + 1) * step);
/** Counts up instead of trusting a formula, the way a learner does. */
const firstShared = (a: number, b: number) => {
  let n = b;
  while (n % a !== 0) n += b;
  return n;
};
/** Fills in the real text of the app. */
const text = (locale: Locale, key: string, values: Record<string, unknown> = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return String(found).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name]));
};
const stage = () => movie.container.querySelector("svg[role=group]")!.textContent!;
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const tryDoor = async (locale: Locale, value: number) => {
  for (const digit of String(value)) await movie.press(digit);
  await movie.press(text(locale, "twins.open"));
};
const jump = (locale: Locale, name: "red" | "blue", way: "forward" | "back", step: number) =>
  movie.press(text(locale, `twins.${way}`, { name: text(locale, `twins.${name}`), step }));

/** Answers everything and stops at the end of the movie. */
async function playThrough(locale: Locale, { first, second }: (typeof TWIN_NUMBERS)[number]) {
  await movie.run(120);
  await movie.press(text(locale, "twins.seconds", { value: first.match }));
  await movie.run(60);
  for (let n = 0; n < first.match; n += first.a) await jump(locale, "red", "forward", first.a);
  for (let n = 0; n < first.match; n += first.b) await jump(locale, "blue", "forward", first.b);
  await movie.run(60);
  await tryDoor(locale, second.match);
  await movie.run(100);
}

describe("twin crystals numbers", () => {
  it.each(TWIN_NUMBERS)("fit the story: $first.a and $first.b, then $second.a and $second.b", ({ first, second, choices }) => {
    for (const { a, b, match } of [first, second]) {
      expect(match).toBe(firstShared(a, b));
      expect(match).toBeLessThan(a * b);
      expect(b % a).not.toBe(0);
    }
    // Red flashes alone, then blue does, before red flashes again.
    expect(first.b).toBeLessThan(2 * first.a);
    expect([...choices].sort((x, y) => x - y)).toEqual([first.a + first.b, first.match, first.a * first.b]);
    const flashes = [...new Set([...multiples(second.a, second.match), ...multiples(second.b, second.match)])].sort((x, y) => x - y);
    for (let i = 1; i < flashes.length; i++) expect(flashes[i]! - flashes[i - 1]!).toBeGreaterThanOrEqual(2);
  });

  it("change every time, and so does the place of the right button", () => {
    const pairs = TWIN_NUMBERS.flatMap(({ first, second }) => [first, second]).map(({ a, b }) => `${a}+${b}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(new Set(TWIN_NUMBERS.map(({ choices, first }) => choices.indexOf(first.match))).size).toBe(TWIN_NUMBERS.length);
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
    en: { six: "Six!", nine: "Seven, eight, nine!", predicted: "Eighteen seconds?", open: "Eighteen and eighteen!" },
    id: { six: "Enam!", nine: "Tujuh, delapan, sembilan!", predicted: "Delapan belas detik?", open: "Delapan belas dan delapan belas!" },
    digits: { speeds: "6 9", jumps: "6 9", why: "6 12 18 9 18 18", second: "4 10", solved: "20 4 8 12 16 20 10 20", recap: "6 9 18 4 10 20" },
  },
  {
    en: { six: "Four!", nine: "Five, six!", predicted: "Twelve seconds?", open: "Twelve and twelve!" },
    id: { six: "Empat!", nine: "Lima, enam!", predicted: "Dua belas detik?", open: "Dua belas dan dua belas!" },
    digits: { speeds: "4 6", jumps: "4 6", why: "4 8 12 6 12 12", second: "6 8", solved: "24 6 12 18 24 8 16 24", recap: "4 6 12 6 8 24" },
  },
  {
    en: { six: "Eight!", nine: "Nine, ten, eleven, twelve!", predicted: "Twenty-four seconds?", open: "Twenty-four and twenty-four!" },
    id: { six: "Delapan!", nine: "Sembilan, sepuluh, sebelas, dua belas!", predicted: "Dua puluh empat detik?", open: "Dua puluh empat dan dua puluh empat!" },
    digits: { speeds: "8 12", jumps: "8 12", why: "8 16 24 12 24 24", second: "6 10", solved: "30 6 12 18 24 30 10 20 30", recap: "8 12 24 6 10 30" },
  },
];

it.each(PLAYS)("says the right numbers ($locale, version $version)", ({ locale, version }) => {
  const line = (id: string) => VERSIONS[version]!.cues.find((cue) => cue.id === id)!.say[locale];
  const { digits, [locale]: words } = SPOKEN[version]!;
  for (const [id, start] of Object.entries(words)) expect(line(id).startsWith(start), line(id)).toBe(true);
  const said = VERSIONS[version]!.cues.map((cue) => [cue.id, (cue.say[locale].match(/\d+/g) ?? []).join(" ")]).filter(([, found]) => found);
  expect(Object.fromEntries(said)).toEqual(digits);
});

describe.each(PLAYS)("twin crystals ($locale, version $version)", ({ locale, version, first, second }) => {
  const start = async () => {
    movie = await startMovie("g4-fm-l1", locale);
    for (let i = 0; i < version; i++) {
      await playThrough(locale, TWIN_NUMBERS[i]!);
      await movie.press(text(locale, "replay"));
    }
  };
  const turn = () => movie.container.textContent!.includes(text(locale, "yourTurn"));

  it("asks, hints and answers with its own numbers", async () => {
    await start();
    await movie.run(120);
    expect(turn()).toBe(true);
    const shows = (n: number) => new RegExp(`(^|\\D)${n}(\\D|$)`).test([...movie.container.querySelectorAll("svg[role=group] text")].map((node) => node.textContent).join(" "));
    expect(shows(first.match)).toBe(false);
    // The challenges ahead are closed again, also after an earlier play.
    await seekTo(9999);
    await movie.run(1);
    expect(movie.find(text(locale, "twins.seconds", { value: first.match }))).toBeDefined();

    const sum = first.a + first.b;
    await movie.press(text(locale, "twins.seconds", { value: sum }));
    expect(movie.subtitle()).toBe(text(locale, "twins.notSum", { value: sum, one: first.a, two: 2 * first.a }));
    await movie.press(text(locale, "twins.seconds", { value: first.a * first.b }));
    expect(movie.subtitle()).toBe(text(locale, "twins.notProduct"));
    expect(shows(first.match)).toBe(false);
    await movie.press(text(locale, "twins.seconds", { value: first.match }));
    await movie.run(60);

    // Red can go one jump too far. Blue cannot, so the lights never meet at a later number.
    for (let n = 0; n <= first.match; n += first.a) await jump(locale, "red", "forward", first.a);
    expect(movie.subtitle()).toContain(String(first.match + first.a));
    const forward = (name: "red" | "blue", step: number) =>
      movie.find(text(locale, "twins.forward", { name: text(locale, `twins.${name}`), step })) as HTMLButtonElement;
    expect(forward("red", first.a).disabled).toBe(true);
    for (let n = 0; n < first.match; n += first.b) await jump(locale, "blue", "forward", first.b);
    expect(forward("blue", first.b).disabled).toBe(true);
    expect(turn()).toBe(true);
    await jump(locale, "red", "back", first.a);
    await movie.run(60);

    const { a, b, match } = second;
    const pastB = Math.ceil(b / a) * a;
    const steps = { a, b, inA: text(locale, `twins.steps.${a}`), inB: text(locale, `twins.steps.${b}`), greens: multiples(a, pastB).join(", ") };
    const tries = [[a + b, "added"], [2, "tooSoon"], [a + b, "search"], [pastB, "notPurple"], [b, "notGreen"], [match + 1, "search"], [match + 1, "neither"], [2 * match, "earlier"]] as const;
    for (const [value, hint] of tries) {
      await tryDoor(locale, value);
      expect(movie.subtitle()).toBe(text(locale, `twins.door.${hint}`, { value, ...steps }));
      expect(shows(match)).toBe(false);
    }
    await tryDoor(locale, match);
    await movie.run(100);
    expect(movie.find(text(locale, "replay"))).toBeDefined();
  });

  it("lights both shapes on the second door only at the answer", async () => {
    await start();
    await movie.run(120);
    await movie.press(text(locale, "twins.seconds", { value: first.match }));
    await movie.run(60);
    for (let n = 0; n < first.match; n += first.a) await jump(locale, "red", "forward", first.a);
    for (let n = 0; n < first.match; n += first.b) await jump(locale, "blue", "forward", first.b);
    await movie.run(60);
    await tryDoor(locale, second.match);
    const lit = () => ["green", "purple"].filter((name) => movie.container.querySelector(`[data-door-shape=${name}]`)?.getAttribute("data-lit") === "true").join("+");
    const seen: string[] = [];
    for (let i = 0; i < 25 + second.match * 2.5; i++) {
      await movie.run(0.1);
      if (seen[seen.length - 1] !== lit()) seen.push(lit());
    }
    const expected = multiples(1, second.match)
      .map((n) => [n % second.a === 0 && "green", n % second.b === 0 && "purple"].filter(Boolean).join("+"))
      .filter(Boolean);
    expect(seen.filter(Boolean)).toEqual(expected);
  });
});

describe("watching again", () => {
  it("goes through every set of numbers, then starts over", async () => {
    movie = await startMovie("g4-fm-l1", "en");
    for (const numbers of [...TWIN_NUMBERS, TWIN_NUMBERS[0]!]) {
      await playThrough("en", numbers);
      expect(stage()).toContain(text("en", "twins.lcmOf", { a: numbers.second.a, b: numbers.second.b, value: numbers.second.match }));
      await movie.press(text("en", "replay"));
    }
  });

  it("keeps the numbers after a pause, a jump back and leaving the movie", async () => {
    movie = await startMovie("g4-fm-l1", "en");
    await playThrough("en", TWIN_NUMBERS[0]!);
    await movie.press("Watch again");
    await movie.run(120);
    await movie.press("Pause");
    await movie.press("Play");
    await seekTo(3);
    await movie.run(120);
    expect(movie.find("12 seconds")).toBeDefined();
    await movie.press("Close the movie");
    await act(async () => movie.container.querySelector<HTMLElement>("button[class*='absolute']")!.click());
    expect(movie.find("12 seconds")).toBeDefined();
    expect(movie.find("18 seconds")).toBeUndefined();
  });
});
