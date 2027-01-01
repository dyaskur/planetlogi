// @vitest-environment jsdom
import { act } from "react";
import { createInstance } from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import LessonMoviePlayer from "./LessonMoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { longerHint, TOY_NUMBERS, TOY_SATELLITES_MOVIE } from "./ToySatellitesMovie";

const LOCALES = ["en", "id"] as const;
const VERSIONS = [TOY_SATELLITES_MOVIE, ...TOY_SATELLITES_MOVIE.replays!];
const PLAYS = LOCALES.flatMap((locale) => TOY_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));
/** Worked out by hand: how much longer one satellite and one rocket is in each set. */
const ANSWERS = [
  { satellites: 3, rockets: 5 },
  { satellites: 2, rockets: 4 },
  { satellites: 4, rockets: 2 },
];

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
const say = (locale: Locale, key: string, vars?: Vars) => text(locale, `toySatellites.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const tried = (name: string) => movie.find(name)!.getAttribute("aria-disabled") === "true";
const row = (name: string) => movie.container.querySelectorAll(`[data-testid=${name}] [data-testid=block]`).length;
const gaps = () => movie.container.querySelectorAll("[data-testid=gap]").length;
const extra = () => movie.container.querySelector("[data-testid=extra] text")?.textContent;

const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string, version = 0) => buildTimeline(VERSIONS[version]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toLay = async (locale: Locale) => {
  await movie.run(60);
  await movie.press(say(locale, "guess.more"));
  await movie.run(60);
  expect(isTurn(locale)).toBe(true);
};
/** Puts one block where it belongs. The first three wait half a block too far to the right. */
const putNext = async (locale: Locale, placed: number) => {
  if (placed < 3) await movie.press(say(locale, "slideLeft"));
  await movie.press(say(locale, "put"));
};
const layAll = async (locale: Locale, length: number, from = 0) => {
  for (let i = from; i < length; i += 1) await putNext(locale, i);
  await movie.press(say(locale, "done"));
};

describe("toy satellite numbers", () => {
  it.each(TOY_NUMBERS.map((numbers, i) => ({ ...numbers, answer: ANSWERS[i]! })))("fit the board and the questions: $zip and $zap", ({ zip, gappy, zap, choices, rockets, rocketChoices, answer }) => {
    for (const length of [zip, zap, ...rockets]) expect(length).toBeLessThanOrEqual(10);
    // Every gap is smaller than a block, or another block would fit in it.
    expect((zip - gappy) / (gappy - 1)).toBeGreaterThan(0.2);
    expect((zip - gappy) / (gappy - 1)).toBeLessThan(0.8);
    expect(Math.abs(zip - zap)).toBe(answer.satellites);
    expect(Math.abs(rockets[0] - rockets[1])).toBe(answer.rockets);
    expect(answer.satellites).not.toBe(answer.rockets);
    expect([...choices].sort()).toEqual([answer.satellites, answer.satellites + 1, zip, zap].sort());
    expect([...rocketChoices].sort()).toEqual([answer.rockets, rockets[0] + rockets[1], ...rockets].sort());
    expect(new Set(choices).size).toBe(4);
    expect(new Set(rocketChoices).size).toBe(4);
  });

  it("start with 8 and 5, let Zap win once, and move the right answer", () => {
    expect([TOY_NUMBERS[0]!.zip, TOY_NUMBERS[0]!.zap]).toEqual([8, 5]);
    expect(TOY_NUMBERS.map(({ zip, zap }) => zap > zip)).toEqual([false, true, false]);
    expect(new Set(TOY_NUMBERS.map(({ choices }, i) => (choices as readonly number[]).indexOf(ANSWERS[i]!.satellites))).size).toBe(3);
    expect(new Set(TOY_NUMBERS.map(({ rocketChoices }, i) => (rocketChoices as readonly number[]).indexOf(ANSWERS[i]!.rockets))).size).toBe(3);
  });

  it.each(PLAYS)("take 90 to 150 seconds and say the right lengths ($locale, $version)", ({ locale, version }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(150);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    const line = (id: string) => cues.find((cue) => cue.id === id)!.say[locale];
    const spoken = {
      en: [["two more. Zip is eight", "Zap is five", "Eight take away five is three", "Zip is three blocks", "Nine take away four is five"], ["one more. Zip is five", "Zap is seven", "Seven take away five is two", "Zap is two blocks", "Ten take away six is four"], ["three more. Zip is ten", "Zap is six", "Ten take away six is four", "Zip is four blocks", "Nine take away seven is two"]],
      id: [["dua balok lagi. Panjang Zip delapan", "Zap lima", "Delapan dikurangi lima sama dengan tiga", "Zip lebih panjang tiga", "Sembilan dikurangi empat sama dengan lima"], ["satu balok lagi. Panjang Zip lima", "Zap tujuh", "Tujuh dikurangi lima sama dengan dua", "Zap lebih panjang dua", "Sepuluh dikurangi enam sama dengan empat"], ["tiga balok lagi. Panjang Zip sepuluh", "Zap enam", "Sepuluh dikurangi enam sama dengan empat", "Zip lebih panjang empat", "Sembilan dikurangi tujuh sama dengan dua"]],
    }[locale][version]!;
    ["push", "laid", "diffYes", "friends", "aloneYes"].forEach((id, i) => expect(line(id)).toContain(spoken[i]));
  });
});

describe("toy satellite hints", () => {
  it("tell which number the learner read", () => {
    expect(longerHint(8, 8, 5)).toBe("longOne");
    expect(longerHint(5, 8, 5)).toBe("shortOne");
    expect(longerHint(13, 8, 5)).toBe("together");
    expect(longerHint(4, 8, 5)).toBe("count");
  });
});

describe.each(LOCALES)("toy satellites movie (%s)", (locale) => {
  it("plays every set with wrong answers, and starts clean on Watch again", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-mm-l2", locale, onFinish);
    for (const [i, { zip, gappy, zap, choices, rockets, rocketChoices }] of [...TOY_NUMBERS, TOY_NUMBERS[0]!].entries()) {
      const answer = ANSWERS[i % ANSWERS.length]!;
      if (i > 0) await movie.press(text(locale, "replay"));

      // Challenge 1: blocks with gaps, and no sign of Zip's real length.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect([row("zip-row"), gaps()]).toEqual([gappy, gappy - 1]);
      for (const wrong of ["same", "fewer"]) {
        const name = say(locale, `guess.${wrong}`);
        expect(tried(name)).toBe(false);
        await movie.press(name);
        expect(movie.subtitle()).toBe(say(locale, `guessHint.${wrong}`));
        expect(tried(name)).toBe(true);
      }
      await movie.press(say(locale, "guess.more"));
      await movie.run(5);
      expect([row("zip-row"), gaps()]).toEqual([zip, 0]);

      // Challenge 2: the mistake from the brief comes first.
      await movie.run(60);
      expect(isTurn(locale)).toBe(true);
      expect(row("zap-row")).toBe(0);
      await putNext(locale, 0);
      await movie.press(say(locale, "put"));
      expect(movie.subtitle()).toBe(say(locale, "lay.gap"));
      expect([row("zap-row"), gaps()]).toEqual([1, 1]);
      await layAll(locale, zap, 1);
      await movie.run(1);
      expect(row("zap-row")).toBe(zap);

      // Challenges 3 and 4: every wrong number has its own hint.
      for (const [options, right, a, b] of [[choices, answer.satellites, zip, zap], [rocketChoices, answer.rockets, ...rockets]] as const) {
        await movie.run(60);
        expect(isTurn(locale)).toBe(true);
        expect(extra()).toBe(options === choices ? "?" : undefined);
        for (const value of options.filter((n) => n !== right)) {
          await movie.press(String(value));
          expect(movie.subtitle()).toBe(say(locale, `longer.${longerHint(value, a, b)}`, { value }));
          expect(tried(String(value))).toBe(true);
        }
        await movie.press(String(right));
        await movie.run(1);
        expect(extra()).toBe(String(right));
      }
      await movie.run(120);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("explains each way to lay a block wrong", async () => {
    movie = await startMovie("g1-mm-l2", locale);
    await toLay(locale);
    const status = () => movie.container.querySelector("[role=status]")!.textContent;
    const expectHint = (key: string) => expect(movie.subtitle()).toBe(say(locale, `lay.${key}`));
    await movie.press(say(locale, "done"));
    expectHint("none");
    await movie.press(say(locale, "put"));
    expectHint("start");
    expect(gaps()).toBe(1);
    expect(status()).toBe(`${say(locale, "soFar", { count: 0 })} ${say(locale, "next.gap")}`);
    await movie.press(say(locale, "slideLeft"));
    expect(gaps()).toBe(0);
    expect(status()).toBe(`${say(locale, "soFar", { count: 0 })} ${say(locale, "next.touches")}`);
    await movie.press(say(locale, "put"));
    expect(movie.subtitle()).toBe(say(locale, "fits", { count: 1 }));
    await movie.press(say(locale, "slideLeft"));
    await movie.press(say(locale, "slideLeft"));
    expect(status()).toBe(`${say(locale, "soFar", { count: 1 })} ${say(locale, "next.onTop")}`);
    await movie.press(say(locale, "put"));
    expectHint("onTop");
    expect(row("zap-row")).toBe(1);
    await movie.press(say(locale, "slideRight"));
    await movie.press(say(locale, "put"));
    await movie.press(say(locale, "done"));
    expectHint("short");
    for (let i = 2; i < 5; i += 1) await putNext(locale, i);
    await movie.press(say(locale, "put"));
    expectHint("past");
    expect(row("zap-row")).toBe(5);
    await movie.press(say(locale, "done"));
    await movie.run(1);
    expect(isTurn(locale)).toBe(false);
  });

  it("keeps the blocks after a pause and clears them after a jump", async () => {
    movie = await startMovie("g1-mm-l2", locale);
    await toLay(locale);
    await putNext(locale, 0);
    await putNext(locale, 1);
    await movie.press(text(locale, "pause"));
    await movie.press(text(locale, "play"));
    await movie.run(1);
    expect(row("zap-row")).toBe(2);
    await seekTo(cueStart(locale, "lay"));
    await movie.run(0.5);
    expect(row("zap-row")).toBe(0);
    await layAll(locale, 5);
    await movie.run(60);
    await movie.press("8");
    await seekTo(cueStart(locale, "diff"));
    await movie.run(0.5);
    expect(tried("8")).toBe(false);
  });

  it("lets a finger slide the block, and pulls it in when it is almost touching", async () => {
    movie = await startMovie("g1-mm-l2", locale);
    await toLay(locale);
    const area = movie.container.querySelector<SVGElement>("[data-testid=lay-area]")!;
    // The narrow stage: one screen pixel is one unit, Zap starts at 126 and a block is 24.6 wide.
    Object.assign(area, { getScreenCTM: () => ({ inverse: () => null }) });
    vi.stubGlobal("DOMPoint", class {
      constructor(public x: number, public y: number) {}
      matrixTransform() {
        return this;
      }
    });
    const pointer = (type: string, place: number) =>
      act(async () => {
        area.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 126 + (place + 0.5) * 24.6, clientY: 300 }));
      });
    const held = () => movie.container.querySelector("[role=status]")!.textContent;
    await pointer("pointermove", 4);
    expect(held()).toContain(say(locale, "next.gap"));
    await pointer("pointerdown", 0.5);
    await pointer("pointermove", 2.6);
    expect(held()).toContain(say(locale, "next.gap"));
    await pointer("pointermove", 0.3);
    await pointer("pointerup", 0.3);
    expect(held()).toContain(say(locale, "next.touches"));
    await movie.press(say(locale, "put"));
    expect(row("zap-row")).toBe(1);
  });

  it("shows the same steps with reduced motion, without blocks in the air", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }));
    movie = await startMovie("g1-mm-l2", locale);
    const heights = new Set<string>();
    for (let i = 0; i < 450; i += 1) {
      await movie.run(0.1);
      movie.container.querySelectorAll("[data-testid=zip-row] [data-testid=block]").forEach((block) => heights.add(block.getAttribute("transform")!.split(" ")[1]!));
    }
    await movie.press(say(locale, "guess.more"));
    for (let i = 0; i < 60; i += 1) {
      await movie.run(0.1);
      movie.container.querySelectorAll("[data-testid=zip-row] [data-testid=block]").forEach((block) => heights.add(block.getAttribute("transform")!.split(" ")[1]!));
    }
    expect([...heights]).toEqual(["140)"]);
    await movie.run(60);
    await layAll(locale, 5);
    await movie.run(60);
    await movie.press("3");
    await movie.run(60);
    await movie.press("5");
    await movie.run(120);
    expect(movie.find(text(locale, "practice"))).toBeTruthy();
  });

  it("gives no length away in the start picture", async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <LessonMoviePlayer lessonCode="g1-mm-l2" locale={locale} title="Movie" />
        </I18nextProvider>
      )
    );
    expect(box.querySelectorAll("[data-testid=block], [data-testid=extra]").length).toBe(0);
    expect(box.querySelector("svg[role=group]")!.textContent).toBe("ZipZap");
    await act(async () => root.unmount());
  });
});
