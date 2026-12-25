// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { startMovie } from "./movieTestKit";

let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie.stop());

describe.each([
  { locale: "id" as const, turn: "Giliranmu!", bag: "Masukkan satu batu ke kantong", ten: "Masukkan satu kantong berisi 10 ke roket", one: "Masukkan satu batu ke roket", launch: "Luncurkan!", wrong: "Empat puluh dua butuh empat kantong", few: "Baru ada 30 batu. Roket butuh 35.", bundled: "sepuluh batu jadi satu kantong", practice: "Lanjut ke latihan" },
  { locale: "en" as const, turn: "Your turn!", bag: "Put one rock in the bag", ten: "Put one bag of 10 in the rocket", one: "Put one rock in the rocket", launch: "Launch!", wrong: "Forty-two needs four bags", few: "That is only 30 rocks. The rocket needs 35.", bundled: "ten rocks make one bag", practice: "Go to practice" },
])("star rock movie ($locale)", (copy) => {
  it("plays by itself, waits at each challenge, and ends with the exercises", async () => {
    movie = await startMovie("g1-wn-l2", copy.locale);

    // Challenge 1: it waits as long as needed, then ten rocks fill the bag.
    await movie.run(120);
    expect(movie.container.textContent).toContain(copy.turn);
    for (let i = 0; i < 9; i++) await movie.press(copy.bag);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("9/10");
    await movie.press(copy.bag);
    await movie.run(1);
    expect(movie.container.textContent).not.toContain(copy.turn);

    // Challenge 2: a wrong answer explains the mistake and does not continue.
    await movie.run(60);
    await movie.press("42");
    expect(movie.subtitle()).toContain(copy.wrong);
    await movie.run(20);
    expect(movie.container.textContent).toContain(copy.turn);
    await movie.press("24");

    // Challenge 3: ten loose rocks become a bag, and only 35 launches the rocket.
    await movie.run(60);
    await movie.press(copy.ten);
    await movie.press(copy.ten);
    for (let i = 0; i < 10; i++) await movie.press(copy.one);
    expect(movie.subtitle()).toContain(copy.bundled);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("30");
    await movie.press(copy.launch);
    expect(movie.subtitle()).toBe(copy.few);
    for (let i = 0; i < 5; i++) await movie.press(copy.one);
    await movie.press(copy.launch);

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe.each([
  { locale: "id" as const, hand: "Jarum menit", early: "Itu pukul 09:05. Ayo cari pukul 09:10!", quiz: "Setiap lompatan lima menit!", passed: "Dari 09:35 ke situ 10 menit", back: "jarumnya mundur", practice: "Lanjut ke latihan" },
  { locale: "en" as const, hand: "Minute hand", early: "That is 09:05. Let's find 09:10!", quiz: "Each hop is five minutes!", passed: "From 09:35 to there is 10 minutes", back: "goes back in time", practice: "Go to practice" },
])("clock movie ($locale)", (copy) => {
  it("needs the right times and the right number of minutes", async () => {
    movie = await startMovie("g2-tm-l1", copy.locale);
    await movie.run(120);
    await movie.keys(copy.hand, "ArrowRight", "Enter");
    expect(movie.subtitle()).toBe(copy.early);
    await movie.keys(copy.hand, "ArrowRight", "Enter");

    await movie.run(60);
    await movie.press("5");
    expect(movie.subtitle()).toContain(copy.quiz);
    await movie.press("25");

    await movie.run(60);
    await movie.keys(copy.hand, "ArrowLeft", "Enter");
    expect(movie.subtitle()).toContain(copy.back);
    await movie.keys(copy.hand, "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
    expect(movie.subtitle()).toContain(copy.passed);
    await movie.keys(copy.hand, "ArrowRight", "Enter");

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe.each([
  { locale: "id" as const, corner: "Sudut panel", small: "5 kali 3, baru 15 kotak", area: "Itu luasnya", same: "masih panel yang tadi", turned: "cuma diputar", hint: "Petunjuk", practice: "Lanjut ke latihan" },
  { locale: "en" as const, corner: "Panel corner", small: "5 times 3 is only 15 squares", area: "That is the area", same: "still the same panel", turned: "just turned", hint: "Hint", practice: "Go to practice" },
])("solar panel movie ($locale)", (copy) => {
  it("accepts any panel with 24 squares, then asks for one with another perimeter", async () => {
    movie = await startMovie("g3-ap-l1", copy.locale);
    await movie.run(120);
    await movie.keys(copy.corner, "ArrowRight", "Enter");
    expect(movie.subtitle()).toContain(copy.small);
    // 8 × 3, so the perimeter is 22 instead of the usual 20.
    await movie.keys(copy.corner, "ArrowRight", "ArrowRight", "ArrowRight", "Enter");

    await movie.run(60);
    await movie.press("24");
    expect(movie.subtitle()).toContain(copy.area);
    await movie.press("22");

    await movie.run(60);
    await movie.keys(copy.corner, "Enter");
    expect(movie.subtitle()).toContain(copy.same);
    await movie.keys(copy.corner, "ArrowLeft", "Enter", "Enter");
    expect(movie.subtitle()).toContain(copy.hint);
    await movie.keys(copy.corner, "ArrowLeft", "ArrowDown", "Enter");

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("does not count the same panel turned sideways as a new shape", async () => {
    movie = await startMovie("g3-ap-l1", copy.locale);
    await movie.run(120);
    await movie.keys(copy.corner, "ArrowRight", "ArrowRight", "ArrowDown", "Enter");
    await movie.run(60);
    await movie.press("20");
    await movie.run(60);
    await movie.keys(copy.corner, "ArrowLeft", "ArrowLeft", "ArrowDown", "ArrowDown", "Enter");
    expect(movie.subtitle()).toContain(copy.turned);
  });
});
