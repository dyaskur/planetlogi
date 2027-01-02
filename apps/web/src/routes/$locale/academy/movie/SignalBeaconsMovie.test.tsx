// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { word } from "./numberWords";
import { BEACON_NUMBERS, jumpHint, missingTerm, shownTerms, SIGNAL_BEACONS_MOVIE } from "./SignalBeaconsMovie";
import { buildTimeline } from "./timeline";

const VERSIONS = [SIGNAL_BEACONS_MOVIE, ...SIGNAL_BEACONS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => BEACON_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, vars: Record<string, string | number> = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), String(found));
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `signalBeacons.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const lamps = () => [...stage().querySelectorAll("[data-testid=beacon]")].map((b) => b.textContent);
const tiles = () => [...stage().querySelectorAll("[data-testid=code-tile]")].map((b) => b.textContent);
const jumps = () => [...stage().querySelectorAll("[data-testid=jump]")].map((b) => b.getAttribute("data-state"));
const landings = () => movie.container.querySelector("[role=status] .sr-only")!.textContent;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string) => buildTimeline(VERSIONS[0]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toJump = async (version = 0) => {
  await movie.run(60);
  await movie.press(String(missingTerm(BEACON_NUMBERS[version]!.beacons)));
  await movie.run(40);
};
const jumpOf = async (locale: Locale, size: number) => {
  for (let i = 1; i < size; i++) await movie.press(say(locale, "bigger"));
  await movie.press(say(locale, "light"));
};
const toAlone = async (locale: Locale, version = 0) => {
  await toJump(version);
  await jumpOf(locale, BEACON_NUMBERS[version]!.beacons.step);
  await movie.run(70);
};
const hint = (locale: Locale, value: number, pattern: { start: number; step: number }, used?: number) => {
  const terms = shownTerms(pattern);
  return say(locale, `hint.${jumpHint(value, pattern, used)}`, { value, last: terms[3]!, jump: value - terms[3]!, a: terms[0]!, b: terms[1]! });
};

describe("beacon numbers", () => {
  it.each(BEACON_NUMBERS)("never reward adding 1 ($beacons, $door)", ({ beacons, guesses, door, choices }) => {
    for (const [pattern, options] of [[beacons, guesses], [door, choices]] as const) {
      const last = shownTerms(pattern)[3]!;
      expect(options).toContain(missingTerm(pattern));
      expect(options).toContain(last + 1);
      expect(missingTerm(pattern)).not.toBe(last + 1);
      expect(jumpHint(last + 1, pattern)).toBe("plusOne");
      // Same range as the practice questions.
      expect(pattern.start).toBeGreaterThanOrEqual(2);
      expect(pattern.start).toBeLessThanOrEqual(6);
      expect([2, 3, 4]).toContain(pattern.step);
    }
    // The door needs its own jump, and using the old one is a choice with its own hint.
    expect(door.step).not.toBe(beacons.step);
    expect(choices.map((value) => jumpHint(value, door, beacons.step))).toContain("usedJump");
  });

  it("starts with 3, 6, 9, 12 and changes the jump and the place of the answer", () => {
    expect(shownTerms(BEACON_NUMBERS[0]!.beacons)).toEqual([3, 6, 9, 12]);
    expect(missingTerm(BEACON_NUMBERS[0]!.beacons)).toBe(15);
    expect(new Set(BEACON_NUMBERS.map(({ beacons }) => beacons.step)).size).toBe(3);
    expect(new Set(BEACON_NUMBERS.map(({ door }) => door.step)).size).toBe(3);
    expect(new Set(BEACON_NUMBERS.map(({ door, choices }) => choices.indexOf(missingTerm(door)))).size).toBe(3);
  });

  it.each(PLAYS)("lasts between 90 and 200 seconds and keeps the answers secret ($locale, version $version)", ({ locale, version, numbers }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    for (const [until, pattern] of [["lit", numbers.beacons], ["aloneSolved", numbers.door]] as const) {
      const before = cues.slice(until === "lit" ? 0 : cues.findIndex(({ id }) => id === "door"), cues.findIndex(({ id }) => id === until));
      for (const cue of before) expect(cue.say[locale]).not.toMatch(new RegExp(`\\b${word(locale, missingTerm(pattern))}\\b`, "i"));
    }
    // Every lamp is lit before the next line starts.
    const beacons = cues.find(({ id }) => id === "beacons")!;
    expect(beacons.end - beacons.start).toBeGreaterThan(4.5);
  });
});

describe.each(LOCALES)("signal beacons movie (%s)", (locale) => {
  it("plays every set from start to finish and hands off to practice", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sh-l4", locale, onFinish);
    for (const [i, version] of [0, 1, 2, 0].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      expect(isTurn(locale)).toBe(true);
      await movie.press(String(missingTerm(BEACON_NUMBERS[version]!.door)));
      await movie.run(90);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("keeps the last beacon dark until the jump is right", async () => {
    movie = await startMovie("g1-sh-l4", locale);
    await movie.run(60);
    expect(lamps()).toEqual(["3", "6", "9", "12", "?"]);
    expect(jumps()).toEqual([]);
    await movie.press("15");
    await movie.run(40);
    expect(lamps()).toEqual(["3", "6", "9", "12", "?"]);
    await jumpOf(locale, 3);
    await movie.run(3);
    expect(lamps()).toEqual(["3", "6", "9", "12", "15"]);
    expect(jumps()).toEqual(["right", "right", "right", "right"]);
  });

  it("gives each wrong guess its own hint", async () => {
    movie = await startMovie("g1-sh-l4", locale);
    await movie.run(60);
    await movie.press("13");
    expect(movie.subtitle()).toBe(say(locale, "hint.plusOne", { value: 13, last: 12, a: 3, b: 6 }));
    expect(movie.find("13")!.getAttribute("aria-disabled")).toBe("true");
    await movie.press("14");
    const second = say(locale, "hint.otherJump", { value: 14, last: 12, jump: 2, a: 3, b: 6 });
    expect(movie.subtitle()).toBe(second);
    await movie.press("13");
    expect(movie.subtitle()).toBe(second);
    await movie.press("15");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("lets the child change the jump and says where it lands", async () => {
    movie = await startMovie("g1-sh-l4", locale);
    await toJump();
    const [smaller, bigger, light] = ["smaller", "bigger", "light"].map((key) => say(locale, key)) as [string, string, string];
    // It starts with the mistake of this lesson.
    expect(landings()).toBe(say(locale, "landsOn", { numbers: "4, 7, 10, 13" }));
    expect(movie.find(smaller)!.getAttribute("aria-disabled")).toBe("true");
    await movie.press(smaller);
    expect(landings()).toBe(say(locale, "landsOn", { numbers: "4, 7, 10, 13" }));
    await movie.press(light);
    expect(movie.subtitle()).toBe(say(locale, "jump.tooSmall", { size: 1, a: 3, land: 4, b: 6 }));
    for (let i = 0; i < 6; i++) await movie.press(bigger);
    expect(landings()).toBe(say(locale, "landsOn", { numbers: "8, 11, 14, 17" }));
    expect(movie.find(bigger)!.getAttribute("aria-disabled")).toBe("true");
    await movie.press(light);
    expect(movie.subtitle()).toBe(say(locale, "jump.tooBig", { size: 5, a: 3, land: 8, b: 6 }));
    await movie.press(smaller);
    await movie.press(smaller);
    // The picture does not say that the jump fits. The child has to see it.
    expect(jumps()).toEqual(["trying", "trying", "trying", "trying"]);
    expect(isTurn(locale)).toBe(true);
    await movie.press(light);
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("explains wrong door codes in every set", async () => {
    movie = await startMovie("g1-sh-l4", locale);
    for (const version of [0, 1, 2]) {
      if (version > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      const { beacons, door, choices } = BEACON_NUMBERS[version]!;
      expect(tiles()).toEqual([...shownTerms(door).map(String), "?"]);
      // The jumps are a help that only comes after a wrong answer.
      expect(stage().querySelectorAll("[data-testid=door-code] [data-testid=jump]")).toHaveLength(0);
      for (const value of choices.filter((n) => n !== missingTerm(door))) {
        await movie.press(String(value));
        expect(movie.subtitle()).toBe(hint(locale, value, door, beacons.step));
      }
      expect(jumps()).toEqual(["open", "open", "open", "open"]);
      expect(stage().querySelector("[data-testid=ship-door]")!.getAttribute("data-open")).toBe("false");
      await movie.press(String(missingTerm(door)));
      await movie.run(3);
      expect(tiles()[4]).toBe(String(missingTerm(door)));
      expect(stage().querySelector("[data-testid=ship-door]")!.getAttribute("data-open")).toBe("true");
      await movie.run(90);
    }
  }, 60_000);

  it("keeps the jump while paused and starts clean after a jump back", async () => {
    movie = await startMovie("g1-sh-l4", locale);
    await toJump();
    await movie.press(text(locale, "pause"));
    await jumpOf(locale, 3);
    expect(jumps()).toEqual(["right", "right", "right", "right"]);
    await seekTo(cueStart(locale, "jump"));
    expect(landings()).toBe(say(locale, "landsOn", { numbers: "4, 7, 10, 13" }));
    expect(lamps()[4]).toBe("?");
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    const original = window.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      movie = await startMovie("g1-sh-l4", locale);
      const look = () => new Set(stage().innerHTML.match(/ [\w-]+="[^"]*\d[^"]*"/g));
      const passing: string[] = [];
      const watch = async (stop = () => isTurn(locale), steps = 900) => {
        let before = look();
        let fresh: string[] = [];
        for (let i = 0; i < steps && !stop(); i++) {
          await movie.run(0.1);
          const now = look();
          passing.push(...fresh.filter((value) => !now.has(value)).map((value) => `${movie.subtitle()}:${value}`));
          fresh = [...now].filter((value) => !before.has(value));
          before = now;
        }
      };
      await watch();
      await movie.press("15");
      await watch();
      await jumpOf(locale, 3);
      await watch();
      // A wrong code draws its jumps while the turn stays open.
      await movie.press("14");
      await watch(() => false, 40);
      await movie.press("13");
      await watch();
      expect(passing).toEqual([]);
    } finally {
      window.matchMedia = original;
    }
  }, 30_000);
});
