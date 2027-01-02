// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { NAME_OF, shapeCorners, TURN_PERIOD, type WindowShape } from "./shuttersArt";
import { fits, missHint, SHUTTER_SETS, STATION_SHUTTERS_MOVIE, TURN_STEP } from "./StationShuttersMovie";
import { buildTimeline } from "./timeline";

const VERSIONS = [STATION_SHUTTERS_MOVIE, ...STATION_SHUTTERS_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => SHUTTER_SETS.map((windows, version) => ({ locale, version, windows })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, vars: Record<string, string | number> = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), String(found));
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `stationShutters.${key}`, vars);
const inLine = (locale: Locale, name: string) => say(locale, `inLine.${name}`);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
const big = () => stage().querySelector("[data-testid=big-window]")!;
const angle = () => Number(big().querySelector("[data-testid=shutter]")!.getAttribute("data-turn"));
const pickedCount = () => stage().querySelectorAll("[data-testid=picked]").length;
const pressedCount = () => stage().querySelectorAll("[aria-pressed=true]").length;
const windowLabel = (locale: Locale, version: number, i: number) =>
  say(locale, "windowLabel", { number: i + 1, look: say(locale, `look.${SHUTTER_SETS[version]!.last[i]!.shape}`) });
const rightOnes = (version: number) => SHUTTER_SETS[version]!.last.flatMap(({ shape }, i) => (NAME_OF[shape] === SHUTTER_SETS[version]!.wanted ? [i] : []));

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string) => buildTimeline(VERSIONS[0]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toTurn = async (locale: Locale, version = 0) => {
  await movie.run(70);
  await movie.press(say(locale, `names.${SHUTTER_SETS[version]!.turned[0]!.name}`));
  await movie.run(60);
};
const turnAndClose = async (locale: Locale, turn: number) => {
  for (let i = 0; i < turn / TURN_STEP; i++) await movie.press(say(locale, "turnRight"));
  await movie.press(say(locale, "close"));
};
const toAlone = async (locale: Locale, version = 0) => {
  await toTurn(locale, version);
  for (const [i, { turn }] of SHUTTER_SETS[version]!.turned.entries()) {
    if (i > 0) await movie.press(say(locale, "next"));
    await turnAndClose(locale, turn);
  }
  await movie.run(70);
};

describe("station shutter windows", () => {
  it.each(SHUTTER_SETS)("ask about a $wanted wall with look-alikes", ({ turned, guesses, wanted, last }) => {
    expect(guesses).toContain(turned[0]!.name);
    // The mistake of the lesson, calling a turned shape a diamond, can always be made.
    expect(guesses).toContain("diamond");
    expect(new Set(turned.map(({ name }) => name))).toEqual(new Set(["square", "triangle", "rectangle"]));
    expect(turned.find(({ name }) => name === "square")!.turn).toBe(45);
    for (const { name, turn } of turned) {
      expect(turn % TURN_STEP).toBe(0);
      expect(fits(name, 0, turn)).toBe(false);
      expect(fits(name, turn, turn)).toBe(true);
    }
    expect(last).toHaveLength(6);
    const right = last.filter(({ shape }) => NAME_OF[shape] === wanted);
    expect(right.length).toBeGreaterThanOrEqual(2);
    expect(right.some(({ turn }) => turn % 90 !== 0)).toBe(true);
    // A square is a rectangle too, so it never stands next to the rectangles as a wrong answer.
    if (wanted === "rectangle") expect(last.some(({ shape }) => shape === "square")).toBe(false);
  });

  it("asks about another shape, in another place, on every play", () => {
    expect(SHUTTER_SETS[0]!.turned[0]!.name).toBe("square");
    expect(new Set(SHUTTER_SETS.map(({ turned }) => turned[0]!.name)).size).toBe(3);
    expect(new Set(SHUTTER_SETS.map(({ turned, guesses }) => guesses.indexOf(turned[0]!.name))).size).toBe(3);
    expect(new Set(SHUTTER_SETS.map(({ wanted }) => wanted)).size).toBe(3);
  });

  it("draws outlines that deserve their names", () => {
    const sides = (shape: WindowShape) => {
      const p = shapeCorners(shape, 100);
      return p.map((a, i) => Math.hypot(p[(i + 1) % p.length]!.x - a.x, p[(i + 1) % p.length]!.y - a.y));
    };
    const squareCorners = (shape: WindowShape) => {
      const p = shapeCorners(shape, 100);
      return p.filter((b, i) => {
        const a = p[(i + p.length - 1) % p.length]!;
        const c = p[(i + 1) % p.length]!;
        return Math.abs((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) < 1e-6;
      }).length;
    };
    const equal = (shape: WindowShape) => Math.max(...sides(shape)) - Math.min(...sides(shape)) < 1e-6;
    expect(sides("triangle")).toHaveLength(3);
    expect(sides("sail")).toHaveLength(3);
    expect([equal("square"), squareCorners("square")]).toEqual([true, 4]);
    for (const shape of ["rectangle", "plank"] as const) expect([equal(shape), squareCorners(shape)]).toEqual([false, 4]);
    expect([equal("rhombus"), squareCorners("rhombus")]).toEqual([true, 0]);
    for (const shape of ["trapezoid", "parallelogram"] as const) expect([sides(shape).length, squareCorners(shape)]).toEqual([4, 0]);
  });

  it("closes a shutter at every turn that looks the same", () => {
    for (const [name, period] of Object.entries(TURN_PERIOD)) {
      const fitting = Array.from({ length: 48 }, (_, i) => (i - 24) * TURN_STEP).filter((turn) => fits(name as keyof typeof TURN_PERIOD, turn, 45));
      expect(fitting.length).toBe(720 / period);
    }
  });

  it.each(PLAYS)("lasts between 90 and 200 seconds ($locale, version $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
  });
});

describe.each(LOCALES)("station shutters movie (%s)", (locale) => {
  it("plays every set from start to finish and hands off to practice", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sh-l2", locale, onFinish);
    for (const [i, version] of [0, 1, 2, 0].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      expect(isTurn(locale)).toBe(true);
      for (const right of rightOnes(version)) await movie.press(windowLabel(locale, version, right));
      await movie.press(say(locale, "check"));
      await movie.run(90);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("does not name the turned window before the child does", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    await movie.run(70);
    expect(isTurn(locale)).toBe(true);
    expect(movie.subtitle().toLowerCase()).not.toMatch(locale === "en" ? /square|diamond/ : /persegi|wajik/);
    expect(stage().textContent).not.toContain(say(locale, "names.square"));
    expect(big().querySelector("[data-testid=shutter]")).toBeNull();
  });

  it("describes the sides and corners of the turned window to a screen reader", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    await movie.run(70);
    const { name } = SHUTTER_SETS[0]!.turned[0]!;
    expect(big().getAttribute("role")).toBe("img");
    expect(big().getAttribute("aria-label")).toBe(say(locale, `look.${name}`));
  });

  it("answers each wrong name with its own hint", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    await movie.run(70);
    const diamond = say(locale, "names.diamond");
    await movie.press(diamond);
    expect(movie.subtitle()).toBe(say(locale, "guess.diamond"));
    expect(movie.find(diamond)!.getAttribute("aria-disabled")).toBe("true");
    await movie.press(say(locale, "names.rectangle"));
    expect(movie.subtitle()).toBe(say(locale, "guess.longShort"));
    // A tried answer does nothing.
    await movie.press(diamond);
    expect(movie.subtitle()).toBe(say(locale, "guess.longShort"));
    await movie.press(say(locale, "names.square"));
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);

    await movie.run(60);
    for (const [i, { turn }] of SHUTTER_SETS[0]!.turned.entries()) {
      if (i > 0) await movie.press(say(locale, "next"));
      await turnAndClose(locale, turn);
    }
    await movie.run(70);
    for (const right of rightOnes(0)) await movie.press(windowLabel(locale, 0, right));
    await movie.press(say(locale, "check"));
    await movie.run(90);
    await movie.press(text(locale, "replay"));
    await movie.run(70);
    for (const name of ["rectangle", "diamond"]) {
      await movie.press(say(locale, `names.${name}`));
      expect(movie.subtitle()).toBe(say(locale, "guess.fourSides", { shape: inLine(locale, name) }));
    }
  }, 30_000);

  it("turns the shutter both ways and only closes it when it fits", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    await toTurn(locale);
    expect(big().getAttribute("data-name")).toBe("square");
    await movie.press(say(locale, "close"));
    expect(movie.subtitle()).toBe(say(locale, "notTurned"));
    await movie.press(say(locale, "turnRight"));
    expect(angle()).toBe(15);
    await movie.press(say(locale, "close"));
    expect(movie.subtitle()).toBe(say(locale, "notYet"));
    expect(big().getAttribute("data-shut")).toBe("false");

    // Turning left works as well, because a square looks the same after a quarter turn.
    for (let i = 0; i < 4; i++) await movie.press(say(locale, "turnLeft"));
    expect(angle()).toBe(-45);
    await movie.press(say(locale, "close"));
    expect(movie.subtitle()).toBe(say(locale, "closed.square"));
    expect(big().getAttribute("data-shut")).toBe("true");
    expect(movie.find(say(locale, "turnLeft"))).toBeUndefined();

    await movie.press(say(locale, "next"));
    expect(movie.subtitle()).toBe(say(locale, "nextLine", { shape: inLine(locale, "triangle") }));
    expect(big().getAttribute("data-name")).toBe("triangle");
    expect(angle()).toBe(0);
    await turnAndClose(locale, 60);
    expect(movie.subtitle()).toBe(say(locale, "closed.triangle"));
  });

  it("explains every look-alike on the last wall", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    for (const version of [0, 1, 2]) {
      if (version > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      const { wanted, last } = SHUTTER_SETS[version]!;
      const shape = inLine(locale, wanted);
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "alone.none", { shape }));
      const right = rightOnes(version);
      await movie.keys(windowLabel(locale, version, right[0]!), "Enter");
      expect(pickedCount()).toBe(1);
      expect(pressedCount()).toBe(1);
      await movie.press(say(locale, "check"));
      expect(movie.subtitle()).toBe(say(locale, "alone.missing", { shape }));
      for (const [i, { shape: outline }] of last.entries()) {
        if (right.includes(i)) continue;
        await movie.press(windowLabel(locale, version, i));
        expect(pressedCount()).toBe(2);
        await movie.press(say(locale, "check"));
        expect(movie.subtitle()).toBe(say(locale, `alone.${missHint(outline, wanted)}`, { shape }));
        expect(isTurn(locale)).toBe(true);
        await movie.press(windowLabel(locale, version, i));
        expect(pickedCount()).toBe(1);
        expect(pressedCount()).toBe(1);
      }
      for (const i of right.slice(1)) await movie.press(windowLabel(locale, version, i));
      await movie.press(say(locale, "check"));
      await movie.run(90);
    }
  }, 60_000);

  it("keeps the work while paused and starts clean after a jump back", async () => {
    movie = await startMovie("g1-sh-l2", locale);
    await toTurn(locale);
    await movie.press(text(locale, "pause"));
    await turnAndClose(locale, 45);
    expect(big().getAttribute("data-shut")).toBe("true");
    await movie.press(say(locale, "next"));
    await turnAndClose(locale, 60);
    await movie.press(say(locale, "next"));
    await turnAndClose(locale, 30);
    // Solved while paused: the last shutter stays shut.
    expect(big().getAttribute("data-shut")).toBe("true");
    expect(angle()).toBe(30);

    await seekTo(cueStart(locale, "turn"));
    expect(big().getAttribute("data-name")).toBe("square");
    expect(big().getAttribute("data-shut")).toBe("false");
    expect(angle()).toBe(0);
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    const original = window.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      movie = await startMovie("g1-sh-l2", locale);
      const look = () => new Set(stage().innerHTML.match(/ [\w-]+="[^"]*\d[^"]*"/g));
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
      await movie.press(say(locale, "names.square"));
      await watch();
      for (const [i, { turn }] of SHUTTER_SETS[0]!.turned.entries()) {
        if (i > 0) await movie.press(say(locale, "next"));
        await turnAndClose(locale, turn);
      }
      await watch();
      for (const right of rightOnes(0)) await movie.press(windowLabel(locale, 0, right));
      await movie.press(say(locale, "check"));
      await watch();
      expect(passing).toEqual([]);
    } finally {
      window.matchMedia = original;
    }
  }, 30_000);
});
