// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FESTIVAL_CROWN_MOVIE } from "./FestivalCrownMovie";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

it.each(["en", "id"] as const)("lasts between 90 and 150 seconds (%s)", (locale) => {
  const { duration } = buildTimeline(FESTIVAL_CROWN_MOVIE.cues, locale);
  expect(duration).toBeGreaterThan(90);
  expect(duration).toBeLessThan(150);
});

describe.each([
  {
    locale: "en" as const, turn: "Your turn!", guess: (n: number) => `${n} gems in one unit`, share: "One in every unit", test: "Test the crown", light: "Light the lanterns", del: "Delete",
    not24: "two units of 24 use up every gem", not16: "nothing is left for gold", still: (n: number) => `still ${n} gems on the tray`, now: (count: number, left: number) => `${count} in every unit, and ${left} left`,
    trayEmpty: "The tray is empty!", tray: (n: number) => `Tray with ${n} gems. Put one in every unit.`, status: (count: number, left: number) => `In each unit: ${count} • Left: ${left}`,
    empty: "Type a number first", half: "28 is half of 56", redOnly: "56 divided by 4", steps: "One step at a time", oneUnit: "8 is what one unit holds", unitCount: "7 is how many units", green: "24 is for the green ones",
    all: "56 is all the lanterns", tooMany: "99 is too many", other: "30 doesn't fit yet", method: "Find one unit", drink: "Syrup", practice: "Go to practice", replay: "Watch again", pause: "Pause", play: "Play",
  },
  {
    locale: "id" as const, turn: "Giliranmu!", guess: (n: number) => `${n} permata di satu unit`, share: "Satu ke setiap unit", test: "Uji mahkota", light: "Nyalakan lampion", del: "Hapus",
    not24: "2 unit saja sudah menghabiskan semua permata", not16: "Emas tidak kebagian", still: (n: number) => `Masih ada ${n} permata di nampan`, now: (count: number, left: number) => `Setiap unit berisi ${count}, dan sisa di nampan ${left}`,
    trayEmpty: "Nampannya sudah kosong!", tray: (n: number) => `Nampan berisi ${n} permata. Masukkan satu ke setiap unit.`, status: (count: number, left: number) => `Isi tiap unit: ${count} • Sisa: ${left}`,
    empty: "Ketik angkanya dulu", half: "28 itu setengah dari 56", redOnly: "56 dibagi 4", steps: "Satu per satu", oneUnit: "8 itu isi satu unit", unitCount: "7 itu banyaknya unit", green: "24 itu untuk yang hijau",
    all: "56 itu semua lampion", tooMany: "99 terlalu banyak", other: "30 belum cocok", method: "Cari isi 1 unit", drink: "Sirop", practice: "Lanjut ke latihan", replay: "Tonton lagi", pause: "Jeda", play: "Putar",
  },
])("festival crown movie ($locale)", (copy) => {
  const stage = () => movie.container.querySelector("svg[role=group]")!;
  const status = () => stage().querySelector("[role=status]")!.textContent;
  const units = () => [...stage().querySelectorAll("[data-unit]")].map((unit) => unit.textContent);
  const gems = (kind: string, inside = "[data-crown-lit]") => stage().querySelectorAll(`${inside} [data-gem=${kind}]`).length;
  const lanterns = (kind: string) => stage().querySelectorAll(`[data-lantern=${kind}]`).length;
  const open = () => movie.container.textContent!.includes(copy.turn);
  const start = (id: string) => buildTimeline(FESTIVAL_CROWN_MOVIE.cues, copy.locale).cues.find((cue) => cue.id === id)!.start;
  const seekTo = async (seconds: number) => {
    const seek = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(seek, String(seconds));
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const tryLanterns = async (value: string) => {
    for (const digit of value) await movie.press(digit);
    await movie.press(copy.light);
  };
  const passGuess = async () => {
    await movie.run(100);
    await movie.press(copy.guess(6));
    await movie.run(20);
  };
  const passSharing = async () => {
    for (let i = 0; i < 6; i++) await movie.press(copy.share);
    await movie.press(copy.test);
    await movie.run(60);
  };

  it("hints at wrong answers, lights the crown and the lanterns, and starts clean again", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g5-rv-l1", copy.locale, onFinish);

    // Challenge 1: the bars show no amounts before the learner guesses.
    await movie.run(100);
    expect(open()).toBe(true);
    expect(units()).toEqual(Array(8).fill("?"));
    // A wrong guess fills the units until all 48 gems are used up.
    await movie.press(copy.guess(24));
    expect(movie.subtitle()).toContain(copy.not24);
    expect(units()).toEqual(["24", "24", "0", "0", "0", "0", "0", "0"]);
    await movie.press(copy.guess(16));
    expect(movie.subtitle()).toContain(copy.not16);
    expect(units()).toEqual(["16", "16", "16", "0", "0", "0", "0", "0"]);
    await movie.run(20);
    expect(open()).toBe(true);
    await movie.press(copy.guess(6));

    // Challenge 2: the crown can only be tested when the tray is empty.
    await movie.run(20);
    expect(status()).toBe(copy.status(0, 48));
    await movie.press(copy.share);
    await movie.press(copy.tray(40));
    expect(status()).toBe(copy.status(2, 32));
    await movie.press(copy.test);
    expect(movie.subtitle()).toContain(copy.still(32));
    // After a hint, the subtitle follows every round.
    await movie.press(copy.share);
    expect(movie.subtitle()).toContain(copy.now(3, 24));
    for (let i = 0; i < 3; i++) await movie.press(copy.share);
    await movie.press(copy.share);
    expect(movie.subtitle()).toContain(copy.trayEmpty);
    expect(status()).toBe(copy.status(6, 0));
    await movie.run(20);
    expect(open()).toBe(true);
    await movie.press(copy.test);
    await movie.run(1);
    expect(open()).toBe(false);

    // Challenge 3: each kind of mistake gets its own hint. Every third one goes through the steps.
    await movie.run(60);
    expect(units()).toEqual([]);
    const tries = [["", copy.empty], ["28", copy.half], ["14", copy.redOnly], ["28", copy.steps], ["8", copy.oneUnit], ["7", copy.unitCount], ["56", copy.all], ["24", copy.green], ["99", copy.tooMany], ["30", copy.steps], ["30", copy.other]] as const;
    for (const [value, hint] of tries) {
      await tryLanterns(value);
      expect(movie.subtitle()).toContain(hint);
      expect(movie.subtitle()).not.toContain("32");
    }
    // After a miss the bars help, still without the answer.
    expect(units()).toEqual(Array(7).fill("?"));
    expect(lanterns("dark")).toBe(56);
    await movie.run(20);
    expect(open()).toBe(true);
    await movie.keys(copy.light, "3", "4", "Backspace");
    await movie.press("5");
    await movie.press(copy.del);
    expect(status()!.trim()).toBe("3");
    await movie.press("2");
    await movie.press(copy.light);
    await movie.run(80);

    // Watching again starts every challenge from the beginning.
    await movie.press(copy.replay);
    await movie.run(100);
    expect(movie.find(copy.guess(24))!.getAttribute("aria-disabled")).toBe("false");
    expect(units()).toEqual(Array(8).fill("?"));
    await movie.press(copy.guess(6));
    await movie.run(20);
    expect(status()).toBe(copy.status(0, 48));
    await passSharing();
    expect(units()).toEqual([]);
    expect(status()!.trim()).toBe("?");
    await tryLanterns("32");
    await movie.run(80);
    await movie.press(copy.practice);
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  });

  it("shows amounts that match the story", async () => {
    movie = await startMovie("g5-rv-l1", copy.locale);
    await passGuess();
    await passSharing();
    await tryLanterns("32");

    // 24 and 24: four whole repeats and one without its last gold gem. Nine blue gems are left over.
    await seekTo(start("broken") + 2);
    expect([gems("blue"), gems("gold")]).toEqual([15, 24]);
    expect(stage().querySelectorAll("[data-gem=blue]").length).toBe(15 + 9 + 3);
    expect(stage().querySelector("[data-crown-lit]")!.getAttribute("data-crown-lit")).toBe("false");

    await seekTo(start("glow") + 5);
    expect([gems("blue"), gems("gold")]).toEqual([18, 30]);
    expect(stage().querySelector("[data-crown-lit]")!.getAttribute("data-crown-lit")).toBe("true");

    // The lanterns light up after the calculation. Two more hang on the sign and in front of the bar.
    await seekTo(start("solved") + 2);
    expect(lanterns("dark")).toBe(56);
    await seekTo(start("solved") + 7.8);
    expect(units()).toEqual(Array(7).fill("8"));
    expect([lanterns("red") - 2, lanterns("green") - 1, lanterns("dark")]).toEqual([32, 24, 0]);

    await seekTo(start("name") + 5);
    expect(stage().textContent).toContain(copy.method);
    await seekTo(start("real") + 6);
    expect(stage().textContent).toContain(copy.drink);
    expect(units()).toHaveLength(5);
  });

  it("keeps the shared gems after a pause and takes them back after a seek", async () => {
    movie = await startMovie("g5-rv-l1", copy.locale);
    await passGuess();
    for (let i = 0; i < 3; i++) await movie.press(copy.share);
    await movie.press(copy.pause);
    await movie.press(copy.play);
    expect(status()).toBe(copy.status(3, 24));
    await seekTo(start("share"));
    await movie.run(1);
    expect(status()).toBe(copy.status(0, 48));
    expect(open()).toBe(true);
  });

  it("shows the same amounts with reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g5-rv-l1", copy.locale);
    await passGuess();
    await movie.press(copy.share);
    expect(status()).toBe(copy.status(1, 40));
    expect(stage().querySelectorAll("[data-unit] [data-gem=blue]")).toHaveLength(3);
    expect(stage().querySelectorAll("[data-unit] [data-gem=gold]")).toHaveLength(5);
  });
});
