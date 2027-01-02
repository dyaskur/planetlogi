// @vitest-environment jsdom
import { act } from "react";
import { createInstance } from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clockText, AIRPORT_CLOCK_MOVIE, AIRPORT_NUMBERS, nextHour, readHint, setHint } from "./AirportClockMovie";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

const LOCALES = ["en", "id"] as const;
const VERSIONS = [AIRPORT_CLOCK_MOVIE, ...AIRPORT_CLOCK_MOVIE.replays!];
const PLAYS = LOCALES.flatMap((locale) => AIRPORT_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(async () => {
  await movie?.stop();
});

type Vars = Record<string, string | number>;
const text = (locale: Locale, key: string, vars: Vars = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  expect(typeof found).toBe("string");
  return Object.entries(vars).reduce((out, [name, value]) => out.replaceAll(`{{${name}}}`, String(value)), String(found));
};
const say = (locale: Locale, key: string, vars?: Vars) => text(locale, `airportClock.${key}`, vars);
/** Written by hand, because half past names another hour in Indonesian. */
const HALF: Record<Locale, Record<number, string>> = {
  en: { 2: "half past 2", 3: "half past 3", 6: "half past 6", 7: "half past 7", 8: "half past 8", 9: "half past 9" },
  id: { 2: "setengah 3", 3: "setengah 4", 6: "setengah 7", 7: "setengah 8", 8: "setengah 9", 9: "setengah 10" },
};
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const hand = (which: "short" | "long") => movie.container.querySelector(`[data-testid=${which}-hand]`);
const place = (which: "short" | "long") => Number(hand(which)!.getAttribute("data-place"));
const tried = (name: string) => movie.find(name)!.getAttribute("aria-disabled") === "true";

const turnHand = async (locale: Locale, which: "short" | "long", times: number) => {
  const name = say(locale, times < 0 ? "back" : "forward", { hand: say(locale, which) });
  for (let i = 0; i < Math.abs(times); i += 1) await movie.press(name);
};
const startClock = (locale: Locale) => movie.press(say(locale, "start"));
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;
const between = (locale: Locale, hour: number) => say(locale, "place.between", { hour, next: nextHour(hour) });

const toSet = async (locale: Locale, version = 0) => {
  await movie.run(60);
  await movie.press(between(locale, AIRPORT_NUMBERS[version]!.example));
  await movie.run(60);
  expect(isTurn(locale)).toBe(true);
};
/** From where the loose hands start to the right time. */
const setRight = async (locale: Locale, version = 0) => {
  const { loose, leaves } = AIRPORT_NUMBERS[version]!;
  await turnHand(locale, "long", 6);
  await turnHand(locale, "short", leaves * 2 + 1 - loose * 2);
};

describe("airport clock numbers", () => {
  it.each(AIRPORT_NUMBERS)("fit the story: $example, $leaves", ({ example, leaves, loose, town, choices }) => {
    expect(new Set([example, leaves, town.hour]).size).toBe(3);
    // The loose hands never start at the answer, or on the hour the learner looks for.
    expect([leaves, nextHour(leaves)]).not.toContain(loose);
    const labels = choices.map(clockText);
    expect(new Set(labels).size).toBe(4);
    expect(labels).toContain(clockText(town));
    // The time that reads the long hand as the hour, and the one that misses or adds the half hour.
    expect(labels).toContain(town.half ? "6:00" : "12:00");
    expect(labels).toContain(clockText({ hour: town.hour, half: !town.half }));
    expect(labels).toContain(clockText({ hour: nextHour(town.hour), half: town.half }));
  });

  it("ask half past 6 first, move the right answer, and include an o'clock time", () => {
    expect(AIRPORT_NUMBERS[0]!.leaves).toBe(6);
    expect(new Set(AIRPORT_NUMBERS.map(({ town, choices }) => choices.findIndex((c) => clockText(c) === clockText(town)))).size).toBe(AIRPORT_NUMBERS.length);
    expect(AIRPORT_NUMBERS.map(({ town }) => clockText(town))).toEqual(["9:30", "4:00", "11:30"]);
  });

  it.each(PLAYS)("take 90 to 150 seconds and say the right times ($locale, $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    const line = (id: string) => cues.find((cue) => cue.id === id)!.say[locale];
    const spoken = {
      en: [["half past six", "3:30", "half past nine"], ["half past eight", "1:30", "four o'clock"], ["half past two", "10:30", "half past eleven"]],
      id: [["setengah tujuh", "3:30", "setengah sepuluh"], ["setengah sembilan", "1:30", "empat tepat"], ["setengah tiga", "10:30", "setengah dua belas"]],
    }[locale][version]!;
    expect(line("stopped")).toContain(spoken[0]);
    expect(line("set")).toContain(spoken[0]);
    expect(line("works")).toContain(spoken[0]);
    expect(line("write")).toContain(spoken[1]);
    expect(line("readYes")).toContain(spoken[2]);
    expect(line("read")).not.toContain(spoken[2]);
  });
});

describe("airport clock hints", () => {
  it("name what is wrong with the two hands", () => {
    expect(setHint(12, 0, 6)).toBe("oclock");
    expect(setHint(13, 0, 6)).toBe("longOnTwelve");
    expect(setHint(13, 7, 6)).toBe("longElsewhere");
    expect(setHint(12, 6, 6)).toBe("shortOnHour");
    expect(setHint(14, 6, 6)).toBe("shortOnNext");
    expect(setHint(15, 6, 6)).toBe("hourLate");
    expect(setHint(8, 6, 6)).toBe("shortElsewhere");
  });

  it("name what is wrong with a reading", () => {
    const half = { hour: 11, half: true };
    const sharp = { hour: 4, half: false };
    expect(readHint({ hour: 6, half: false }, half)).toBe("longIsMinutes");
    expect(readHint({ hour: 11, half: false }, half)).toBe("notOclock");
    expect(readHint({ hour: 12, half: true }, half)).toBe("notThereYet");
    expect(readHint({ hour: 12, half: false }, sharp)).toBe("longIsMinutes");
    expect(readHint({ hour: 4, half: true }, sharp)).toBe("notHalf");
    expect(readHint({ hour: 5, half: false }, sharp)).toBe("otherHour");
  });
});

describe.each(LOCALES)("airport clock movie (%s)", (locale) => {
  it("plays every set with wrong answers, and starts clean on Watch again", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-mm-l1", locale, onFinish);
    for (const [i, { example, leaves, loose, town, choices }] of [...AIRPORT_NUMBERS, AIRPORT_NUMBERS[0]!].entries()) {
      const version = i % AIRPORT_NUMBERS.length;
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: the short hand is out of sight until the learner finds it.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(hand("short")).toBeNull();
      expect(place("long")).toBe(6);
      const spots = { hour: example, next: nextHour(example) };
      for (const wrong of ["before", "after"]) {
        const name = say(locale, `place.${wrong}`, spots);
        expect(tried(name)).toBe(false);
        await movie.press(name);
        expect(movie.subtitle()).toBe(say(locale, `guess.${wrong}`, spots));
        expect(tried(name)).toBe(true);
        expect(hand("short")).toBeNull();
      }
      await movie.press(between(locale, example));
      await movie.run(3);
      expect(place("short")).toBe(example + 0.5);

      // Challenge 2: first the mistake from the brief, with the short hand right on the hour.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect([place("short"), place("long")]).toEqual([loose, 0]);
      await turnHand(locale, "long", -6);
      await turnHand(locale, "short", (leaves - loose) * 2);
      await startClock(locale);
      expect(movie.subtitle()).toBe(say(locale, "set.shortOnHour", { hour: leaves, next: nextHour(leaves) }));
      await turnHand(locale, "short", 1);
      await startClock(locale);
      await movie.run(1);
      expect([place("short"), place("long")]).toEqual([leaves + 0.5, 6]);

      // Challenge 3: read the other clock. The right time is only on its button.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(movie.container.querySelector("svg[role=group]")!.textContent).not.toMatch(/\d:\d\d/);
      expect([place("short"), place("long")]).toEqual([town.hour + (town.half ? 0.5 : 0), town.half ? 6 : 12]);
      for (const choice of choices.filter((c) => clockText(c) !== clockText(town))) {
        await movie.press(clockText(choice));
        expect(movie.subtitle()).toBe(say(locale, `read.${readHint(choice, town)}`, { value: clockText(choice), hour: choice.hour, long: town.half ? 6 : 12 }));
        expect(tried(clockText(choice))).toBe(true);
      }
      await movie.press(clockText(town));
      await movie.run(1);
      expect(movie.subtitle()).toBe(VERSIONS[version]!.cues.find((cue) => cue.id === "readYes")!.say[locale]);
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("has its own hint for every wrong clock, then shows where the short hand belongs", async () => {
    movie = await startMovie("g1-mm-l1", locale);
    await toSet(locale);
    const vars = { hour: 6, next: 7, target: HALF[locale][6]!, late: HALF[locale][7]!, long: 5 };
    const expectHint = async (key: string) => {
      await startClock(locale);
      expect(movie.subtitle()).toBe(say(locale, `set.${key}`, vars));
      expect(movie.subtitle()).not.toContain("{{");
    };
    const zone = () => movie.container.querySelector("[data-testid=help-zone]");
    await expectHint("longOnTwelve");
    await turnHand(locale, "short", 4);
    await expectHint("oclock");
    await turnHand(locale, "long", 5);
    await expectHint("longElsewhere");
    await turnHand(locale, "long", 1);
    await expectHint("shortOnHour");
    expect(zone()).toBeNull();
    await turnHand(locale, "short", 2);
    await expectHint("shortOnNext");
    expect(zone()).not.toBeNull();
    await turnHand(locale, "short", 1);
    await expectHint("hourLate");
    await turnHand(locale, "short", -5);
    await expectHint("shortElsewhere");
    await turnHand(locale, "short", 3);
    await startClock(locale);
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
    expect(zone()).toBeNull();
  });

  it("keeps the hands after a pause and puts them back after a jump", async () => {
    movie = await startMovie("g1-mm-l1", locale);
    await toSet(locale);
    await turnHand(locale, "long", 2);
    await movie.press(text(locale, "pause"));
    expect(place("long")).toBe(2);
    await movie.press(text(locale, "play"));
    await movie.run(1);
    expect(place("long")).toBe(2);
    await seekTo(cueStart(locale, "set"));
    await movie.run(0.5);
    expect([place("short"), place("long")]).toEqual([4, 0]);
    await setRight(locale);
    await startClock(locale);
    await movie.run(60);
    expect(isTurn(locale)).toBe(true);
    await movie.press("6:00");
    await seekTo(cueStart(locale, "read"));
    await movie.run(0.5);
    expect(tried("6:00")).toBe(false);
  });

  it("drags either hand, and leaves both alone when the finger starts on the empty dial", async () => {
    movie = await startMovie("g1-mm-l1", locale);
    await toSet(locale);
    const dial = movie.container.querySelector<SVGElement>("[data-testid=loose-dial]")!;
    // One screen pixel is one unit of the dial here, with (0, 0) in its centre.
    Object.assign(dial, { getScreenCTM: () => ({ inverse: () => null }) });
    vi.stubGlobal("DOMPoint", class {
      constructor(public x: number, public y: number) {}
      matrixTransform() {
        return this;
      }
    });
    const pointer = (type: string, number: number, radius: number) =>
      act(async () => {
        const angle = (number * Math.PI) / 6;
        dial.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: Math.sin(angle) * radius, clientY: -Math.cos(angle) * radius }));
      });
    const drag = async (from: number, to: number, radius: number) => {
      await pointer("pointerdown", from, radius);
      for (let k = 1; k <= 6; k += 1) await pointer("pointermove", from + ((to - from) * k) / 6, radius);
      await pointer("pointerup", to, radius);
    };
    await drag(8.5, 10, 70);
    expect([place("short"), place("long")]).toEqual([4, 0]);
    await drag(0, 6.1, 68);
    expect([place("short"), place("long")]).toEqual([4, 6]);
    await drag(4, 6.45, 45);
    expect([place("short"), place("long")]).toEqual([6.5, 6]);
    await pointer("pointermove", 2, 45);
    expect(place("short")).toBe(6.5);
    await startClock(locale);
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
  });

  it("tells a screen reader where both hands are, without giving the hidden one away", async () => {
    movie = await startMovie("g1-mm-l1", locale);
    await movie.run(60);
    const clock = () => movie.container.querySelector("svg [role=img]")!.getAttribute("aria-label");
    const on = (hour: number) => say(locale, "at.on", { hour });
    expect(clock()).toBe(say(locale, "hiddenHands", { long: on(6) }));
    await movie.press(between(locale, 3));
    await movie.run(60);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "hands", { short: on(4), long: on(12) }));
    await turnHand(locale, "short", 1);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe(say(locale, "hands", { short: say(locale, "at.between", { hour: 4, next: 5 }), long: on(12) }));
  });

  it("shows the same steps with reduced motion, without movement", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }));
    movie = await startMovie("g1-mm-l1", locale);
    await movie.run(60);
    expect(hand("short")).toBeNull();
    await movie.press(between(locale, 3));
    const places = new Set<number>();
    for (let i = 0; i < 300; i += 1) {
      await movie.run(0.1);
      if (hand("short")) places.add(place("short"));
    }
    expect([...places]).toEqual([3.5, 4]);
    await setRight(locale);
    await startClock(locale);
    await movie.run(60);
    await movie.press("9:30");
    await movie.run(120);
    expect(movie.find(text(locale, "practice"))).toBeTruthy();
  });

  it("gives no answer away in the start picture", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <LessonMoviePlayer lessonCode="g1-mm-l1" locale={locale} title="Movie" />
        </I18nextProvider>
      )
    );
    expect(box.querySelector("[data-testid=short-hand]")!.getAttribute("data-place")).toBe("3");
    expect(box.querySelector("[data-testid=long-hand]")!.getAttribute("data-place")).toBe("0");
    expect(box.querySelector("svg[role=group]")!.textContent).not.toMatch(/\d:\d\d/);
    await act(async () => root.unmount());
  });
});
