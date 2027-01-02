// @vitest-environment jsdom
import { act } from "react";
import { resources, type Locale } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { dotRadius, dotX, type Mark } from "./queueArt";
import { drawingHint, inQueue, QUEUE_NUMBERS, SHUTTLE_QUEUE_MOVIE, totalHint } from "./ShuttleQueueMovie";
import { buildTimeline } from "./timeline";

const VERSIONS = [SHUTTLE_QUEUE_MOVIE, ...SHUTTLE_QUEUE_MOVIE.replays!];
const LOCALES = ["en", "id"] as const;
const PLAYS = LOCALES.flatMap((locale) => QUEUE_NUMBERS.map((numbers, version) => ({ locale, version, numbers })));

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

const text = (locale: Locale, key: string, vars: Record<string, string | number> = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), String(found));
};
const say = (locale: Locale, key: string, vars?: Record<string, string | number>) => text(locale, `shuttleQueue.${key}`, vars);
const isTurn = (locale: Locale) => movie.container.textContent!.includes(text(locale, "yourTurn"));
const stage = () => movie.container.querySelector("svg[role=group]")!;
/** The drawing from the end of the queue to the bus, for example "bbmffff". */
const drawing = () => stage().querySelector("[data-testid=drawing]")!.getAttribute("data-marks");
const dotNumbers = () => [...stage().querySelectorAll("[data-testid=dot-number]")].map((n) => n.textContent).join(" ");
const travellers = () => stage().querySelectorAll("[data-testid=traveller]").length;

const draw = async (locale: Locale, mark: Mark, times = 1, name = "Ali") => {
  for (let i = 0; i < times; i++) await movie.press(say(locale, `add.${mark}`, { name }));
};
const seekTo = async (seconds: number) => {
  const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const cueStart = (locale: Locale, id: string) => buildTimeline(VERSIONS[0]!.cues, locale).cues.find((cue) => cue.id === id)!.start;

const toDraw = async (version = 0) => {
  await movie.run(60);
  await movie.press(String(inQueue(QUEUE_NUMBERS[version]!.first)));
  await movie.run(40);
};
const toAlone = async (locale: Locale, version = 0) => {
  await toDraw(version);
  const { front, behind } = QUEUE_NUMBERS[version]!.first;
  await draw(locale, "front", front);
  await draw(locale, "me");
  await draw(locale, "behind", behind);
  await movie.press(say(locale, "check"));
  await movie.run(80);
};

describe("queue numbers", () => {
  it.each(QUEUE_NUMBERS)("offer the mistake of leaving someone out ($first, $second)", ({ first, guesses, second, choices }) => {
    for (const [queue, options] of [[first, guesses], [second, choices]] as const) {
      expect(options).toContain(inQueue(queue));
      expect(options).toContain(queue.front + queue.behind);
      expect(totalHint(queue.front + queue.behind, queue)).toBe("leftOut");
      expect(queue.front).not.toBe(queue.behind);
      // Same range as the practice questions.
      for (const side of [queue.front, queue.behind]) expect(side).toBeGreaterThanOrEqual(2);
      for (const side of [queue.front, queue.behind]) expect(side).toBeLessThanOrEqual(5);
    }
    expect(inQueue(first)).not.toBe(inQueue(second));
  });

  it("starts with 4 in front and 2 behind, and moves the answer on every play", () => {
    expect(QUEUE_NUMBERS[0]!.first).toEqual({ front: 4, behind: 2 });
    expect(new Set(QUEUE_NUMBERS.map(({ first }) => inQueue(first))).size).toBe(3);
    expect(new Set(QUEUE_NUMBERS.map(({ second }) => inQueue(second))).size).toBe(3);
    expect(new Set(QUEUE_NUMBERS.map(({ second, choices }) => choices.indexOf(inQueue(second)))).size).toBe(3);
  });

  it("finds what is wrong with a drawing", () => {
    const queue = { front: 4, behind: 2 };
    const marks = (behind: number, me: number, front: number): Mark[] => [...Array<Mark>(behind).fill("behind"), ...Array<Mark>(me).fill("me"), ...Array<Mark>(front).fill("front")];
    expect(drawingHint([], queue)).toBe("empty");
    expect(drawingHint(marks(4, 1, 2), queue)).toBe("swapped");
    expect(drawingHint(marks(2, 1, 3), queue)).toBe("front");
    expect(drawingHint(marks(3, 1, 4), queue)).toBe("behind");
    expect(drawingHint(marks(2, 0, 4), queue)).toBe("leftOut");
    expect(drawingHint(marks(2, 1, 4), queue)).toBeNull();
  });

  it("keeps the dots apart and on the board, for the fullest drawing too", () => {
    for (let total = 1; total <= 13; total++) {
      const places = Array.from({ length: total }, (_, i) => dotX(i, total));
      expect(Math.min(...places)).toBeGreaterThan(-174);
      expect(Math.max(...places)).toBeLessThan(135);
      for (let i = 1; i < total; i++) expect(places[i]! - places[i - 1]!).toBeGreaterThanOrEqual(2 * dotRadius(total) + 2); // 2 for the outline
    }
  });

  it.each(PLAYS)("lasts between 90 and 200 seconds and keeps the total secret ($locale, version $version)", ({ locale, version, numbers }) => {
    const { cues, duration } = buildTimeline(VERSIONS[version]!.cues, locale);
    expect(duration).toBeGreaterThan(90);
    expect(duration).toBeLessThan(200);
    for (const cue of cues) expect(cue.say[locale]).not.toMatch(/undefined|NaN/);
    const words = { en: ["", "", "", "", "", "", "six", "seven", "eight", "nine", "ten"], id: ["", "", "", "", "", "", "enam", "tujuh", "delapan", "sembilan", "sepuluh"] }[locale];
    for (const [until, queue] of [["count", numbers.first], ["aloneSolved", numbers.second]] as const) {
      const from = until === "count" ? 0 : cues.findIndex(({ id }) => id === "rina");
      const before = cues.slice(from, cues.findIndex(({ id }) => id === until));
      for (const cue of before) expect(cue.say[locale]).not.toMatch(new RegExp(`\\b${words[inQueue(queue)]}\\b`, "i"));
    }
  });
});

describe.each(LOCALES)("shuttle queue movie (%s)", (locale) => {
  it("plays every set from start to finish and hands off to practice", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g1-sh-l3", locale, onFinish);
    for (const [i, version] of [0, 1, 2, 0].entries()) {
      if (i > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      expect(isTurn(locale)).toBe(true);
      await movie.press(String(inQueue(QUEUE_NUMBERS[version]!.second)));
      await movie.run(90);
      expect(movie.find(text(locale, "practice"))).toBeTruthy();
    }
    await movie.press(text(locale, "practice"));
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  }, 60_000);

  it("hides the people until the drawing is right", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await movie.run(60);
    expect(travellers()).toBe(0);
    expect(stage().querySelectorAll("[data-testid=sign]")).toHaveLength(2);
    await movie.press("7");
    await movie.run(40);
    expect(travellers()).toBe(0);
    expect(drawing()).toBe("");
    await draw(locale, "front", 4);
    await draw(locale, "me");
    await draw(locale, "behind", 2);
    await movie.press(say(locale, "check"));
    await movie.run(4);
    expect(dotNumbers()).toBe("1 2 3");
    await movie.run(5.5);
    expect(dotNumbers()).toBe("1 2 3 4 5 6 7");
    // Ali stands between the shelters, so the shelters hold the other six.
    expect(travellers()).toBe(6);
  });

  it("gives each wrong guess its own hint", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await movie.run(60);
    await movie.press("6");
    expect(movie.subtitle()).toBe(say(locale, "guess.leftOut", { value: 6 }));
    expect(movie.find("6")!.getAttribute("aria-disabled")).toBe("true");
    await movie.press("8");
    expect(movie.subtitle()).toBe(say(locale, "guess.tooMany", { value: 8 }));
    await movie.press("6");
    expect(movie.subtitle()).toBe(say(locale, "guess.tooMany", { value: 8 }));
    await movie.press("7");
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("has a hint for a guess that is far too low in the second set", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await toAlone(locale);
    await movie.press(String(inQueue(QUEUE_NUMBERS[0]!.second)));
    await movie.run(90);
    await movie.press(text(locale, "replay"));
    await movie.run(60);
    await movie.press("4");
    expect(movie.subtitle()).toBe(say(locale, "guess.tooFew", { value: 4 }));
  }, 30_000);

  it("checks the drawing and says who is missing", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await toDraw();
    const check = say(locale, "check");
    await movie.press(check);
    expect(movie.subtitle()).toBe(say(locale, "draw.empty"));
    await draw(locale, "front", 2);
    await draw(locale, "behind", 4);
    await movie.press(check);
    expect(movie.subtitle()).toBe(say(locale, "draw.swapped"));
    for (let i = 0; i < 3; i++) await movie.press(say(locale, "undo"));
    expect(drawing()).toBe("bff");
    await movie.press(check);
    expect(movie.subtitle()).toBe(say(locale, "draw.front", { want: 4, got: 2 }));
    await draw(locale, "front", 2);
    await movie.press(check);
    expect(movie.subtitle()).toBe(say(locale, "draw.behind", { want: 2, got: 1 }));
    await draw(locale, "behind");
    await movie.press(check);
    expect(movie.subtitle()).toBe(say(locale, "draw.leftOut"));
    expect(isTurn(locale)).toBe(true);
    await draw(locale, "me");
    // Ali is only one person.
    await draw(locale, "me");
    expect(drawing()).toBe("bbmffff");
    await movie.press(check);
    await movie.run(0.3);
    expect(isTurn(locale)).toBe(false);
  });

  it("tells a screen reader what is on the board, without the answer", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    const status = () => movie.container.querySelector("[role=status].sr-only")?.textContent;
    await toDraw();
    expect(status()).toBe(say(locale, "board.without", { behind: 0, front: 0 }));
    await draw(locale, "front", 2);
    await draw(locale, "me");
    expect(status()).toBe(say(locale, "board.with", { behind: 0, name: "Ali", front: 2 }));
    await movie.press(say(locale, "undo"));
    expect(status()).toBe(say(locale, "board.without", { behind: 0, front: 2 }));
    await draw(locale, "front", 2);
    await draw(locale, "me");
    await draw(locale, "behind", 2);
    await movie.press(say(locale, "check"));
    await movie.run(80);
    await draw(locale, "behind", 1, "Rina");
    await draw(locale, "me", 1, "Rina");
    expect(status()).toBe(say(locale, "board.with", { behind: 1, name: "Rina", front: 0 }));
  });

  it("stops at six dots on a side", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await toDraw();
    await draw(locale, "front", 8);
    expect(drawing()).toBe("ffffff");
    expect(movie.find(say(locale, "add.front"))!.getAttribute("aria-disabled")).toBe("true");
  });

  it("lets the child draw Rina's queue, and explains wrong totals in every set", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    for (const version of [0, 1, 2]) {
      if (version > 0) await movie.press(text(locale, "replay"));
      await toAlone(locale, version);
      const { second, choices } = QUEUE_NUMBERS[version]!;
      expect(drawing()).toBe("");
      await draw(locale, "behind", 2, "Rina");
      await draw(locale, "me", 1, "Rina");
      expect(drawing()).toBe("bbm");
      await movie.press(say(locale, "undo"));
      expect(drawing()).toBe("bb");
      for (const value of choices.filter((n) => n !== inQueue(second))) {
        await movie.press(String(value));
        expect(movie.subtitle()).toBe(say(locale, `alone.${totalHint(value, second)}`, { value }));
      }
      await movie.press(String(inQueue(second)));
      await movie.run(1.5);
      expect(drawing()).toBe("b".repeat(second.behind) + "m" + "f".repeat(second.front));
      expect(travellers()).toBe(second.front + second.behind);
      await movie.run(90);
    }
  }, 60_000);

  it("keeps the drawing while paused and starts clean after a jump back", async () => {
    movie = await startMovie("g1-sh-l3", locale);
    await toDraw();
    await movie.press(text(locale, "pause"));
    await draw(locale, "front", 4);
    await draw(locale, "me");
    await draw(locale, "behind", 2);
    await movie.press(say(locale, "check"));
    expect(drawing()).toBe("bbmffff");
    await seekTo(cueStart(locale, "draw"));
    expect(drawing()).toBe("");
  });

  it("changes the picture only in single steps when motion is reduced", async () => {
    const original = window.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      movie = await startMovie("g1-sh-l3", locale);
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
      await movie.press("7");
      await watch();
      await draw(locale, "front", 4);
      await draw(locale, "me");
      await draw(locale, "behind", 2);
      await movie.press(say(locale, "check"));
      await watch();
      await movie.press("9");
      await watch();
      expect(passing).toEqual([]);
    } finally {
      window.matchMedia = original;
    }
  }, 30_000);
});
