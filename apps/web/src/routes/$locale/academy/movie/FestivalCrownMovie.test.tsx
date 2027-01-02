// @vitest-environment jsdom

import type { Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CROWN_NUMBERS, FESTIVAL_CROWN_MOVIE } from "./FestivalCrownMovie";
import { startMovie, text } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const VERSIONS = [FESTIVAL_CROWN_MOVIE, ...FESTIVAL_CROWN_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;

/** Worked out by hand, so a mistake in the code that fills in the numbers shows up here. */
const EXPECTED = [
  {
    units: 8, one: 6, colors: [18, 30],
    /** Blue and gold gems in the crown when the gold ones run out, and the blue ones left over. */
    stuck: [15, 24, 9],
    wrong: [
      { value: 24, hint: "notHalf", values: { all: 48, rest: 6 }, bars: [24, 24, 0, 0, 0, 0, 0, 0] },
      { value: 16, hint: "notBlueOnly", values: { all: 48, units: 3 }, bars: [16, 16, 16, 0, 0, 0, 0, 0] },
    ],
    lanterns: { red: 4, green: 3, all: 56, units: 7, one: 8, answer: 32, greens: 24 },
    tries: [[28, "half"], [14, "redOnly"], [28, "steps"], [8, "oneUnit"], [7, "unitCount"], [56, "all"], [24, "green"], [99, "tooMany"], [30, "steps"], [30, "other"]],
    words: { en: "Six?", id: "Enam?" },
    digits: { need: "48", rule: "3 5", half: "24 24", units: "3 5", same: "48", shared: "3 5 8 48 8 6 6", blue: "3 3 6 18", gold: "5 5 6 30", glow: "18 30 48", second: "56 4 3", solved: "32 4 3 7 56 7 8 4 8 32" },
  },
  {
    units: 9, one: 8, colors: [32, 40],
    stuck: [32, 36, 4],
    wrong: [
      { value: 36, hint: "notHalf", values: { all: 72, rest: 7 }, bars: [36, 36, 0, 0, 0, 0, 0, 0, 0] },
      { value: 18, hint: "notBlueOnly", values: { all: 72, units: 4 }, bars: [18, 18, 18, 18, 0, 0, 0, 0, 0] },
    ],
    lanterns: { red: 3, green: 4, all: 42, units: 7, one: 6, answer: 18, greens: 24 },
    tries: [[21, "half"], [14, "redOnly"], [21, "steps"], [6, "oneUnit"], [7, "unitCount"], [42, "all"], [24, "green"], [99, "tooMany"], [30, "steps"], [30, "other"]],
    words: { en: "Eight?", id: "Delapan?" },
    digits: { need: "72", rule: "4 5", half: "36 36", units: "4 5", same: "72", shared: "4 5 9 72 9 8 8", blue: "4 4 8 32", gold: "5 5 8 40", glow: "32 40 72", second: "42 3 4", solved: "18 3 4 7 42 7 6 3 6 18" },
  },
  {
    units: 5, one: 12, colors: [24, 36],
    stuck: [22, 30, 8],
    wrong: [
      { value: 30, hint: "notHalf", values: { all: 60, rest: 3 }, bars: [30, 30, 0, 0, 0] },
      { value: 20, hint: "notGoldOnly", values: { all: 60, units: 3 }, bars: [0, 0, 20, 20, 20] },
    ],
    lanterns: { red: 7, green: 3, all: 40, units: 10, one: 4, answer: 28, greens: 12 },
    tries: [[20, "half"], [12, "green"], [20, "steps"], [4, "oneUnit"], [10, "unitCount"], [40, "all"], [12, "green"], [99, "tooMany"], [30, "steps"], [30, "other"]],
    words: { en: "Twelve?", id: "Dua belas?" },
    digits: { need: "60", rule: "2 3", half: "30 30", units: "2 3", same: "60", shared: "2 3 5 60 5 12 12", blue: "2 2 12 24", gold: "3 3 12 36", glow: "24 36 60", second: "40 7 3", solved: "28 7 3 10 40 10 4 7 4 28" },
  },
] as const;
const PLAYS = LOCALES.flatMap((locale) => EXPECTED.map((numbers, version) => ({ locale, version, ...numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const stage = () => movie.container.querySelector("svg[role=group]")!;
const status = () => stage().querySelector("[role=status]")!.textContent!.trim();
const units = () => [...stage().querySelectorAll("[data-unit]")].map((unit) => unit.textContent);
const count = (selector: string) => stage().querySelectorAll(selector).length;
const lanterns = (kind: string) => count(`[data-lantern=${kind}]`);
const isLit = () => stage().querySelector("[data-crown-lit]")!.getAttribute("data-crown-lit");

const controls = (locale: Locale) => {
  const crown = (key: string, values?: Record<string, unknown>) => text(locale, `crown.${key}`, values);
  const open = () => movie.container.textContent!.includes(text(locale, "yourTurn"));
  const guess = (value: number) => movie.press(crown("guess", { value }));
  const share = async (times: number) => {
    for (let i = 0; i < times; i++) await movie.press(crown("share"));
  };
  const tryLanterns = async (value: number) => {
    for (const digit of String(value)) await movie.press(digit);
    await movie.press(crown("light"));
  };
  /** Answers everything and stops at the end of the movie. */
  const playThrough = async ({ one, lanterns: { answer } }: (typeof EXPECTED)[number]) => {
    await movie.run(100);
    await guess(one);
    await movie.run(20);
    await share(one);
    await movie.press(crown("test"));
    await movie.run(60);
    await tryLanterns(answer);
    await movie.run(80);
  };
  const start = async (version: number) => {
    movie = await startMovie("g5-rv-l1", locale);
    for (const numbers of EXPECTED.slice(0, version)) {
      await playThrough(numbers);
      await movie.press(text(locale, "replay"));
    }
  };
  return { crown, open, guess, share, tryLanterns, playThrough, start };
};

describe("festival crown numbers", () => {
  it.each(CROWN_NUMBERS)("fit the story: $crown.parts of $crown.all gems, then $lanterns.parts of $lanterns.all lanterns", ({ crown, lanterns: strings, guesses }) => {
    for (const { parts: [a, b], all, one } of [crown, strings]) {
      expect((a + b) * one).toBe(all);
      // Sharing in half is wrong, and one unit is not a number that the question mentions.
      expect(a).not.toBe(b);
      expect([a, b, all]).not.toContain(one);
      // Two strings of lanterns and half of the gems for each color.
      expect(all % 2).toBe(0);
    }
    expect(guesses).toContain(crown.one);
    expect(guesses).toContain(crown.all / 2);
    expect(new Set(guesses).size).toBe(3);
  });

  it("change every time, and so does the place of the right button", () => {
    const ratios = CROWN_NUMBERS.flatMap(({ crown, lanterns: strings }) => [crown, strings]).map(({ parts }) => parts.join(":"));
    expect(new Set(ratios).size).toBe(ratios.length);
    expect(new Set(CROWN_NUMBERS.map(({ guesses, crown }) => guesses.indexOf(crown.one))).size).toBe(CROWN_NUMBERS.length);
  });

  it.each(PLAYS)("are the right ones in every line of a 90 to 150 second movie ($locale, version $version)", ({ locale, version, words, digits }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    expect(cues.find((cue) => cue.id === "predicted")!.say[locale].startsWith(words[locale])).toBe(true);
    // Two lines have the same numbers in every version, and Indonesian also writes "1 unit" with a digit.
    const said = cues
      .filter((cue) => !["name", "real"].includes(cue.id))
      .map((cue) => [cue.id, (cue.say[locale].replaceAll("1 unit", "").match(/\d+/g) ?? []).join(" ")]);
    expect(Object.fromEntries(said.filter(([, found]) => found))).toEqual(digits);
  });
});

it.each(LOCALES)("shows no amounts behind the start button (%s)", async (locale) => {
  movie = await startMovie("g5-rv-l1", locale);
  const picture = movie.startPicture;
  expect(picture.textContent).not.toMatch(/\d/);
  expect(picture.querySelectorAll("[data-unit]")).toHaveLength(0);
  expect(picture.querySelector("[data-crown-lit]")!.getAttribute("data-crown-lit")).toBe("false");
  // Only the pattern has colors: 3 blue gems and 5 gold ones.
  expect(["blue", "gold"].map((kind) => picture.querySelectorAll(`[data-gem=${kind}]`).length)).toEqual([3, 5]);
});

describe.each(PLAYS)("festival crown movie ($locale, version $version)", (play) => {
  const { locale, version, one, wrong, colors, stuck, lanterns: strings, tries } = play;
  const { crown, open, guess, share, tryLanterns, playThrough, start } = controls(locale);
  const all = play.units * one;
  const startOf = (id: string) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

  it("hints at wrong answers, and lights the crown and the lanterns", async () => {
    await start(version);

    // Challenge 1: the bars show no amounts before the learner guesses.
    await movie.run(100);
    expect(open()).toBe(true);
    expect(units()).toEqual(Array(play.units).fill("?"));
    // A wrong guess fills the units until all gems are used up.
    for (const { value, hint, values, bars } of wrong) {
      expect(movie.find(crown("guess", { value }))!.getAttribute("aria-disabled")).toBe("false");
      await guess(value);
      expect(movie.subtitle()).toBe(crown(hint, { value, ...values }));
      expect(units()).toEqual(bars.map(String));
    }
    await movie.run(20);
    expect(open()).toBe(true);
    await guess(one);

    // Challenge 2: the crown can only be tested when the tray is empty.
    await movie.run(20);
    expect(status()).toBe(crown("status", { count: 0, left: all }));
    await share(1);
    await movie.press(crown("tray", { left: all - play.units }));
    const left = all - 2 * play.units;
    expect(status()).toBe(crown("status", { count: 2, left }));
    expect([count("[data-unit] [data-gem]"), count("[role=button] [data-gem=clear]")]).toEqual([2 * play.units, left]);
    await movie.press(crown("test"));
    expect(movie.subtitle()).toBe(crown("stillLeft", { left }));
    // After a hint, the subtitle follows every round.
    await share(1);
    expect(movie.subtitle()).toBe(crown("nowLeft", { count: 3, left: left - play.units }));
    await share(one - 3);
    expect(count("[data-unit] [data-gem]")).toBe(all);
    await share(1);
    expect(movie.subtitle()).toBe(crown("trayEmpty"));
    expect(status()).toBe(crown("status", { count: one, left: 0 }));
    await movie.run(20);
    expect(open()).toBe(true);
    await movie.press(crown("test"));
    await movie.run(1);
    expect(open()).toBe(false);

    // Challenge 3: each kind of mistake gets its own hint, and every third miss goes through the steps.
    await movie.run(60);
    expect(units()).toEqual([]);
    expect(status()).toBe("?");
    await movie.press(crown("light"));
    expect(movie.subtitle()).toBe(crown("empty"));
    for (const [value, hint] of tries) {
      await tryLanterns(value);
      expect(movie.subtitle()).toBe(crown(`lantern.${hint}`, { value, ...strings }));
      expect(movie.subtitle()).not.toContain(String(strings.answer));
    }
    // After a miss the bars help, still without the answer.
    expect(units()).toEqual(Array(strings.units).fill("?"));
    expect(lanterns("dark")).toBe(strings.all);
    await movie.run(20);
    expect(open()).toBe(true);
    await tryLanterns(strings.answer);
    await movie.run(80);
    expect(movie.find(text(locale, "replay"))).toBeDefined();
  });

  it("shows amounts that match the story", async () => {
    await start(version);
    await playThrough(play);

    // Half of each color: the pattern stops when the gold gems run out. The other blue gems are left over.
    const [blueUsed, goldUsed, blueLeft] = stuck;
    await movie.seek(startOf("broken") + 2);
    expect([count("[data-crown-lit] [data-gem=blue]"), count("[data-crown-lit] [data-gem=gold]")]).toEqual([blueUsed, goldUsed]);
    expect(count("[data-gem=blue]")).toBe(blueUsed + blueLeft + CROWN_NUMBERS[version]!.crown.parts[0]);
    expect(isLit()).toBe("false");

    await movie.seek(startOf("glow") + 5);
    expect([count("[data-crown-lit] [data-gem=blue]"), count("[data-crown-lit] [data-gem=gold]")]).toEqual(colors);
    expect(isLit()).toBe("true");

    // The lanterns light up after the calculation. Two more hang on the sign and in front of the bar.
    await movie.seek(startOf("solved") + 2);
    expect(lanterns("dark")).toBe(strings.all);
    await movie.seek(startOf("solved") + 7.8);
    expect(units()).toEqual(Array(strings.units).fill(String(strings.one)));
    expect([lanterns("red") - 2, lanterns("green") - 1, lanterns("dark")]).toEqual([strings.answer, strings.greens, 0]);

    await movie.seek(startOf("name") + 5);
    expect(stage().textContent).toContain(crown("stepOne"));
    await movie.seek(startOf("real") + 6);
    expect(stage().textContent).toContain(crown("syrup"));
    expect(units()).toHaveLength(5);
  });
});

describe.each(LOCALES)("festival crown controls (%s)", (locale) => {
  const { crown, open, guess, share, playThrough, start } = controls(locale);

  it("goes through every set of numbers, starts over and then opens the practice", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g5-rv-l1", locale, onFinish);
    for (const numbers of [...EXPECTED, EXPECTED[0]]) {
      await playThrough(numbers);
      await movie.press(text(locale, "replay"));
    }
    await playThrough(EXPECTED[1]);
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  });

  it("types and deletes digits of the lantern answer", async () => {
    await start(0);
    await movie.run(100);
    await guess(6);
    await movie.run(20);
    await share(6);
    await movie.press(crown("test"));
    await movie.run(60);
    await movie.keys(crown("light"), "3", "4", "Backspace");
    await movie.press("5");
    await movie.press(crown("delete"));
    expect(status()).toBe("3");
    await movie.press("2");
    await movie.press(crown("light"));
    await movie.run(80);
    expect(movie.find(text(locale, "replay"))).toBeDefined();
  });

  it("lights the lanterns with the number keys and Enter", async () => {
    await start(0);
    await movie.run(100);
    await guess(6);
    await movie.run(20);
    await share(6);
    await movie.press(crown("test"));
    await movie.run(60);
    // The focus is on the play button, as it is when the movie opens.
    const pause = text(locale, "pause");
    // jsdom has no modal dialogs, and nothing in a closed one can have the focus.
    const dialog = movie.container.querySelector("dialog")!;
    dialog.close = () => dialog.removeAttribute("open");
    dialog.setAttribute("open", "");
    movie.find(pause)!.focus();
    expect(document.activeElement).toBe(movie.find(pause));
    await movie.keys(pause, "2", "8", "Enter");
    expect(movie.subtitle()).toBe(crown("lantern.half", { value: 28, ...EXPECTED[0].lanterns }));
    await movie.keys(pause, "3", "2", "Enter");
    expect(open()).toBe(false);
    expect(movie.find(pause)).toBeDefined();
  });

  it("keeps the shared gems after a pause and takes them back after a seek", async () => {
    await start(0);
    await movie.run(100);
    await guess(6);
    await movie.run(20);
    await share(3);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(status()).toBe(crown("status", { count: 3, left: 24 }));
    await movie.seek(buildTimeline(FESTIVAL_CROWN_MOVIE.cues, locale).cues.find((cue) => cue.id === "share")!.start);
    await movie.run(1);
    expect(status()).toBe(crown("status", { count: 0, left: 48 }));
    expect(open()).toBe(true);
  });

  it("shows the same amounts with reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    await start(0);
    await movie.run(100);
    await guess(6);
    await movie.run(20);
    await share(1);
    expect(status()).toBe(crown("status", { count: 1, left: 40 }));
    expect([count("[data-unit] [data-gem=blue]"), count("[data-unit] [data-gem=gold]")]).toEqual([3, 5]);
  });
});
