// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { ZERO_NUMBERS, ZERO_PODS_MOVIE } from "./ZeroPodsMovie";
import { RACK_Y, SLOT, slotX } from "./zeroPodsArt";

const VERSIONS = [ZERO_PODS_MOVIE, ...ZERO_PODS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => ZERO_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, value?: number) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return String(found).replace("{{value}}", String(value));
};
const say = (locale: Locale, key: string, value?: number) => text(locale, `zeroPods.${key}`, value);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const count = (id: string) => stage().querySelectorAll(`[data-testid=${id}]`).length;
const rackNumber = () => stage().querySelector("[data-testid=rack-number]")?.textContent;
const roverX = () => Number(/translate\(([-\d.]+)/.exec(stage().querySelector("[data-testid=rover]")!.getAttribute("transform")!)![1]);
const places = (locale: Locale) => [...stage().querySelectorAll("[role=button]")].map((b) => b.getAttribute("aria-label") === say(locale, "pod"));
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toGuess = () => movie.run(60);
const toDrive = async (locale: Locale) => {
  await toGuess();
  await movie.press(say(locale, "rackEmpty"));
  await movie.run(60);
};
const toNumber = async (locale: Locale, pods: number) => {
  await toDrive(locale);
  for (let i = 0; i < pods; i++) await movie.press(say(locale, "pod"));
  await movie.run(60);
};
const toAlone = async (locale: Locale, pods: number) => {
  await toNumber(locale, pods);
  await movie.press("0");
  await movie.run(90);
};

describe("zero pods numbers", () => {
  it.each(ZERO_NUMBERS)("fit the story: $pods pods, $orbs orbs", ({ pods, racks, digits, orbs }) => {
    expect(pods).toBeGreaterThanOrEqual(3);
    expect([...racks].sort()).toEqual([0, 1, pods - 1]);
    expect([...digits].sort()).toEqual([0, 1, pods]);
    expect(orbs).not.toBe(pods);
    expect(orbs).toBeLessThanOrEqual(9);
    // The rack and its number stay in the 400 wide picture, and a place is at least 44 px on a screen 300 px high.
    expect(slotX(pods, 0) - SLOT / 2).toBeGreaterThanOrEqual(0);
    expect(slotX(pods, pods - 1) + SLOT / 2 + 62).toBeLessThanOrEqual(400);
    expect((SLOT * 300) / 440).toBeGreaterThanOrEqual(44);
    expect(RACK_Y + 54).toBeLessThanOrEqual(440);
  });

  it("start small, and move the right button each time", () => {
    expect(ZERO_NUMBERS[0]!.pods).toBe(3);
    for (const list of ["racks", "digits"] as const) expect(new Set(ZERO_NUMBERS.map((n) => n[list].indexOf(0))).size).toBe(ZERO_NUMBERS.length);
    for (const key of ["pods", "orbs"] as const) expect(new Set(ZERO_NUMBERS.map((n) => n[key])).size).toBe(ZERO_NUMBERS.length);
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
    en: { hills: "three hills", rack: "three fuel pods", orbs: "Four energy orbs", load: "all four", empty: "All four orbs" },
    id: { hills: "tiga bukit", rack: "tiga tabung", orbs: "Empat bola energi", load: "empat-empatnya", empty: "Nol! Semua" },
  },
  {
    en: { hills: "four hills", rack: "four fuel pods", orbs: "Six energy orbs", load: "all six", empty: "All six orbs" },
    id: { hills: "empat bukit", rack: "empat tabung", orbs: "Enam bola energi", load: "enam-enamnya", empty: "Nol! Semua" },
  },
  {
    en: { hills: "five hills", rack: "five fuel pods", orbs: "Seven energy orbs", load: "all seven", empty: "All seven orbs" },
    id: { hills: "lima bukit", rack: "lima tabung", orbs: "Tujuh bola energi", load: "tujuh-tujuhnya", empty: "Nol! Semua" },
  },
];

it.each(PLAYS)("says the right numbers ($locale, version $version)", ({ locale, version }) => {
  for (const [id, part] of Object.entries(SPOKEN[version]![locale])) expect(VERSIONS[version]!.cues.find((cue) => cue.id === id)!.say[locale]).toContain(part);
});

it.each(PLAYS)("never says zero before the learner finds it ($locale, version $version)", ({ locale, version }) => {
  const { cues } = VERSIONS[version]!;
  for (const cue of cues.slice(0, cues.findIndex(({ id }) => id === "zero"))) expect(cue.say[locale]).not.toMatch(/zero|none|nol|kosong|empty/i);
});

describe.each(LOCALES)("zero pods movie (%s)", (locale) => {
  it("plays every set of numbers from start to finish", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-n10-l2", locale, onFinish);
    for (const [i, { pods }] of [...ZERO_NUMBERS, ZERO_NUMBERS[0]!].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, pods);
      expect(isTurn(locale)).toBe(true);
      await movie.press("0");
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("explains each wrong guess", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toGuess();
    expect(rackNumber()).toBe("3");
    await movie.press(say(locale, "rackOne"));
    expect(movie.subtitle()).toBe(say(locale, "guessOne"));
    await movie.press(say(locale, "rackMany", 2));
    expect(movie.subtitle()).toBe(say(locale, "guessMany", 3));
    expect(movie.find(say(locale, "rackOne"))!.getAttribute("aria-disabled")).toBe("true");
    expect(isTurn(locale)).toBe(true);
    await movie.press(say(locale, "rackEmpty"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("uses one pod for each hill, also when the learner is quick", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toDrive(locale);
    const begin = roverX();
    await movie.keys(say(locale, "pod"), "Enter");
    expect(movie.subtitle()).toBe(say(locale, "left", 2));
    expect(rackNumber()).toBe("2");
    await movie.press(say(locale, "place"));
    expect(movie.subtitle()).toBe(say(locale, "placeEmpty"));
    expect(rackNumber()).toBe("2");
    await movie.run(3);
    const hill = roverX() - begin;
    expect(hill).toBeGreaterThan(40);
    expect(places(locale)).toEqual([false, true, true]);
    await movie.press(say(locale, "pod"));
    expect(movie.subtitle()).toBe(say(locale, "leftOne"));
    await movie.press(say(locale, "pod"));
    expect(rackNumber()).toBe("?");
    await movie.run(4);
    expect(roverX() - begin).toBeCloseTo(3 * hill, 3);
    expect(count("pod")).toBe(0);
  });

  it("does not show the number until the learner finds it", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toNumber(locale, 3);
    expect(stage().textContent).not.toContain("0");
    expect(count("pod")).toBe(0);
    await movie.press("1");
    expect(movie.subtitle()).toBe(say(locale, "isOne"));
    await movie.press("3");
    expect(movie.subtitle()).toBe(say(locale, "had", 3));
    expect(stage().textContent).not.toContain("0");
    await movie.press("0");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
    expect(rackNumber()).toBe("0");
  });

  it("keeps the box closed until the learner looks, and fits the hints", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toAlone(locale, 3);
    expect(count("door")).toBe(1);
    expect(stage().textContent).not.toContain("0");
    await movie.press("4");
    expect(movie.subtitle()).toBe(say(locale, "inRocket", 4));
    expect(count("door")).toBe(1);
    await movie.keys(say(locale, "box"), "Enter");
    expect(movie.subtitle()).toBe(say(locale, "open"));
    expect(count("door")).toBe(0);
    expect(count("orb")).toBe(0);
    expect(stage().textContent).not.toContain("0");
    await movie.press("0");
    await movie.run(2);
    expect(isTurn(locale)).toBe(false);
    expect(stage().textContent).toContain("0");
  });

  it("opens the box by itself after two wrong answers", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toAlone(locale, 3);
    await movie.press("1");
    expect(movie.subtitle()).toBe(say(locale, "oneOrb"));
    expect(count("door")).toBe(1);
    // The same answer again keeps the box closed, so Ali must not say that it is open.
    await movie.press("1");
    expect(movie.subtitle()).toBe(say(locale, "oneOrb"));
    expect(count("door")).toBe(1);
    await movie.press("7");
    expect(movie.subtitle()).toBe(say(locale, "open"));
    expect(count("door")).toBe(0);
  });

  it("sends the learner to the box after another wrong first answer", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await toAlone(locale, 3);
    await movie.press("7");
    expect(movie.subtitle()).toBe(say(locale, "look"));
  });

  it("starts a challenge clean after going back, and keeps the story right after jumping ahead", async () => {
    movie = await startMovie("g1-n10-l2", locale);
    await seekTo(999);
    await movie.run(1);
    expect(movie.find(say(locale, "rackEmpty"))).toBeTruthy();
    await movie.press(say(locale, "rackEmpty"));
    await movie.run(60);
    for (let i = 0; i < 3; i++) await movie.press(say(locale, "pod"));
    await movie.run(60);
    await seekTo(cueStart(locale, "drive"));
    expect(places(locale)).toEqual([true, true, true]);
    expect(rackNumber()).toBe("3");
    await movie.press(say(locale, "pod"));
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    expect(rackNumber()).toBe("2");
    await seekTo(cueStart(locale, "hills") + 3);
    expect(count("pod")).toBe(0);
    await seekTo(cueStart(locale, "over") + 1);
    expect(count("pod")).toBe(0);
    expect(rackNumber()).toBe("?");
    await seekTo(cueStart(locale, "rack") + 3);
    expect(count("pod")).toBe(3);
    expect(rackNumber()).toBe("3");
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-n10-l2", locale);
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
    await movie.press(say(locale, "rackEmpty"));
    await watch();
    for (let i = 0; i < 3; i++) await movie.press(say(locale, "pod"));
    await watch();
    await movie.press("0");
    await watch();
    await movie.press("0");
    await watch();
    expect(passing).toEqual([]);
  }, 30_000);
});
