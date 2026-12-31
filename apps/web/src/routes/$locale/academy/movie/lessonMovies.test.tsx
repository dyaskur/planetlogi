// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { takeSpeechTurn } from "../../../../components/speechTurn";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { TWIN_CRYSTALS_MOVIE } from "./TwinCrystalsMovie";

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
  { locale: "id" as const, hand: "Jarum menit", early: "Itu pukul 09:05. Ayo cari pukul 09:10!", quiz: "Setiap lompatan lima menit!", still: "Jamnya masih pukul 09:35.", past: "Dari 09:35 ke situ 30 menit", passed: "Dari 09:35 ke situ 10 menit", back: "jarumnya mundur", practice: "Lanjut ke latihan" },
  { locale: "en" as const, hand: "Minute hand", early: "That is 09:05. Let's find 09:10!", quiz: "Each hop is five minutes!", still: "The clock still shows 09:35.", past: "From 09:35 to there is 30 minutes", passed: "From 09:35 to there is 10 minutes", back: "goes back in time", practice: "Go to practice" },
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
    await movie.keys(copy.hand, "Enter");
    expect(movie.subtitle()).toContain(copy.still);
    // Forward past 12 to 10:05 is too far, not backwards.
    await movie.keys(copy.hand, ...Array<string>(6).fill("ArrowRight"), "Enter");
    expect(movie.subtitle()).toContain(copy.past);
    await movie.keys(copy.hand, ...Array<string>(7).fill("ArrowLeft"), "Enter");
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

describe.each([
  { locale: "id" as const, give: "Berikan 1", putBack: "Kembalikan", check: "Periksa", back: "Mundur", forward: "Maju", none: "Belum ada stiker di kotak kado", few: "Baru 2 stiker", tooMany: "Itu 5 stiker", added: "tiga belas tambah lima", counted: "Jangan hitung tiga belas", notMoved: "masih di lima belas", wentFwd: "itu maju", startHop: "Jangan hitung lima belas", fewHops: "baru 2 lompatan mundur", manyHops: "mundur 7 langkah", hint: "Petunjuk: dari 15", practice: "Lanjut ke latihan" },
  { locale: "en" as const, give: "Give 1", putBack: "Put back", check: "Check", back: "Hop back", forward: "Forward", none: "No stickers are in the gift box", few: "You gave 2 stickers", tooMany: "That is 5 stickers", added: "thirteen plus five", counted: "Don't count thirteen", notMoved: "still on fifteen", wentFwd: "hopped forward", startHop: "Don't count fifteen", fewHops: "only 2 hops back", manyHops: "hopped back 7 steps", hint: "Hint: from 15", practice: "Go to practice" },
])("sticker movie ($locale)", (copy) => {
  it("guides subtraction with sticker peeling, quiz, and backward hops", async () => {
    movie = await startMovie("g1-sp-l1", copy.locale);

    // Challenge 1: give 4 stickers from 14, testing every hint.
    await movie.run(120);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.none);
    await movie.press(copy.give);
    await movie.press(copy.give);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.few);
    await movie.press(copy.give);
    await movie.press(copy.give);
    await movie.press(copy.give);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.tooMany);
    await movie.press(copy.putBack);
    await movie.press(copy.check);

    // Challenge 2: 13 - 5 = 8, catching add-instead and off-by-one.
    await movie.run(60);
    await movie.press("18");
    expect(movie.subtitle()).toContain(copy.added);
    await movie.press("9");
    expect(movie.subtitle()).toContain(copy.counted);
    await movie.press("8");

    // Challenge 3: hop back 6 from 15 = 9, testing every mistake hint.
    await movie.run(60);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.notMoved);
    await movie.press(copy.forward);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.wentFwd);
    // 3rd miss shows strategy hint.
    await movie.press(copy.back);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.hint);

    // Verify specific hints on a fresh replay? No, verify right landing solves.
    for (let i = 0; i < 6; i++) await movie.press(copy.back);
    await movie.press(copy.check);

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("gives distinct hints for too few, too many, and off-by-one hops", async () => {
    movie = await startMovie("g1-sp-l1", copy.locale);
    await movie.run(120);
    for (let i = 0; i < 4; i++) await movie.press(copy.give);
    await movie.press(copy.check);
    await movie.run(60);
    await movie.press("8");
    await movie.run(60);

    // 2 hops back -> too few.
    await movie.press(copy.back);
    await movie.press(copy.back);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.fewHops);

    // 5 hops back -> off-by-one (counted starting stone).
    await movie.press(copy.back);
    await movie.press(copy.back);
    await movie.press(copy.back);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.startHop);

    // 7 hops back -> too many.
    await movie.press(copy.back);
    await movie.press(copy.back);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.hint);
  });

  it("supports keyboard track control and clicking stones directly", async () => {
    movie = await startMovie("g1-sp-l1", copy.locale);
    await movie.run(120);
    for (let i = 0; i < 4; i++) await movie.press(copy.give);
    await movie.press(copy.check);
    await movie.run(60);
    await movie.press("8");
    await movie.run(60);

    // 7 hops via slider arrow keys -> too many on 1st miss.
    const track = movie.container.querySelector("[data-testid=sticker-track]")!.getAttribute("aria-label")!;
    await movie.keys(track, ...Array<string>(7).fill("ArrowLeft"), "Enter");
    expect(movie.subtitle()).toContain(copy.manyHops);
    await movie.keys(track, "ArrowRight", "Enter");

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe.each([
  { locale: "id" as const, notOnly: "BUKAN cuma 2", why: "membungkus 12", shorter: "Lebih pendek", longer: "Lebih panjang", wrongShort: "artinya lebih sedikit", opAdd: "14 tambah 6", opSub: "14 kurang 6", wrongSub: "jadi 8—malah lebih sedikit", subFinal: "25 kurang 8", onlyRina: "bagian yang sama dengan Rina", mental: "jadi 30, tambah 3", practice: "Lanjut ke latihan" },
  { locale: "en" as const, notOnly: "NOT mean Budi only has 2", why: "wraps all 12", shorter: "Shorter", longer: "Longer", wrongShort: "means fewer cards", opAdd: "14 plus 6", opSub: "14 minus 6", wrongSub: "is 8—even fewer than Rina", subFinal: "25 minus 8", onlyRina: "part that matches Rina", mental: "is 30, plus 3 more", practice: "Go to practice" },
])("bar model movie ($locale)", (copy) => {
  it("uses 1-tap choices with concrete Grade 2 mistake hints across all three challenges", async () => {
    movie = await startMovie("g2-bm-l1", copy.locale);

    // Challenge 1: 1-tap Shorter (wrong + disabled) then Longer (solves immediately).
    await movie.run(140);
    await movie.press(copy.shorter);
    expect(movie.find(copy.shorter)!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.wrongShort);
    await movie.press(copy.longer);

    // Challenge 2: 1-tap Add (14 + 6) vs Subtract (14 − 6).
    await movie.run(80);
    await movie.press(copy.opSub);
    expect(movie.find(copy.opSub)!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.wrongSub);
    await movie.press(copy.opAdd);

    // Challenge 3: guided setup + 1-tap total quiz (25 + 8 = 33).
    await movie.run(80);
    await movie.press("17");
    expect(movie.find("17")!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.subFinal);
    await movie.press("25");
    expect(movie.find("25")!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.onlyRina);
    await movie.press("33");

    await movie.run(1);
    expect(movie.subtitle()).toContain(copy.mental);
    await movie.run(80);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("busts the '2 more = only 2' misconception and explains why bars wrap cards", async () => {
    movie = await startMovie("g2-bm-l1", copy.locale);
    await movie.run(16);
    expect(movie.subtitle()).toContain(copy.notOnly);
    await movie.run(8);
    expect(movie.subtitle()).toContain(copy.why);
    await movie.run(120);
    await movie.press(copy.longer);
    await movie.run(80);
    await movie.press(copy.opAdd);
    await movie.run(80);
    await movie.press("33");
    await movie.run(80);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe.each([
  { locale: "id" as const, pack: "Kemas 1 kotak (+5)", unpack: "Buka (−5)", done: "Selesai", moreBoxes: "Tambah kotak penuh", moreLeft: "Tambah kristal sisa", lessLeft: "Kurangi kristal sisa", ship: "Kirim!", none: "Belum ada kotak yang dikemas", canMore: "cukup untuk 1 kotak isi 5 lagi", notEnough: "Tinggal 2 kristal", remBig: "lebih besar dari empat", isBoxes: "banyak kotak penuhnya", remNotSmall: "masih cukup untuk kotak isi 6", swapped: "tertukar", tooFew: "baru 6", tooMany: "jadi 24", hint: "Petunjuk: 3 kotak isi 6", practice: "Lanjut ke latihan" },
  { locale: "en" as const, pack: "Pack 1 box (+5)", unpack: "Unpack (−5)", done: "Done", moreBoxes: "Add full box", moreLeft: "Add leftover crystal", lessLeft: "Remove leftover crystal", ship: "Ship!", none: "No boxes are packed yet", canMore: "fills another box of 5", notEnough: "Only 2 crystals left", remBig: "bigger than four", isBoxes: "number of full boxes", remNotSmall: "can fill another box of 6", swapped: "swapped", tooFew: "is only 6", tooMany: "is 24, too many", hint: "Hint: 3 boxes of 6", practice: "Go to practice" },
])("crystal cargo movie ($locale)", (copy) => {
  it("packs boxes with remainders, quizzes remainder, and validates shipping form", async () => {
    movie = await startMovie("g3-md-l1", copy.locale);

    // Challenge 1: pack 17 into boxes of 5, testing every hint.
    await movie.run(120);
    await movie.press(copy.done);
    expect(movie.subtitle()).toContain(copy.none);
    await movie.press(copy.pack);
    await movie.press(copy.done);
    expect(movie.subtitle()).toContain(copy.canMore);
    await movie.press(copy.pack);
    await movie.press(copy.pack);
    await movie.press(copy.pack);
    expect(movie.subtitle()).toContain(copy.notEnough);
    await movie.press(copy.done);

    // Challenge 2: remainder of 22 ÷ 4.
    await movie.run(60);
    await movie.press("6");
    expect(movie.subtitle()).toContain(copy.remBig);
    await movie.press("5");
    expect(movie.subtitle()).toContain(copy.isBoxes);
    await movie.press("2");

    // Challenge 3: 19 ÷ 6 = 3 R 1 — test swapped, too few, and hint.
    await movie.run(60);
    await movie.press(copy.moreBoxes);
    await movie.press(copy.moreLeft);
    await movie.press(copy.moreLeft);
    await movie.press(copy.moreLeft);
    await movie.press(copy.ship);
    expect(movie.subtitle()).toContain(copy.swapped);
    await movie.press(copy.lessLeft);
    await movie.press(copy.lessLeft);
    await movie.press(copy.lessLeft);
    await movie.press(copy.ship);
    expect(movie.subtitle()).toContain(copy.tooFew);
    await movie.press(copy.moreBoxes);
    await movie.press(copy.ship);
    expect(movie.subtitle()).toContain(copy.hint);
    await movie.press(copy.moreBoxes);
    await movie.press(copy.moreLeft);
    await movie.press(copy.ship);

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("catches unreduced remainders and excess totals before shipping", async () => {
    movie = await startMovie("g3-md-l1", copy.locale);
    await movie.run(120);
    await movie.press(copy.pack);
    await movie.press(copy.pack);
    await movie.press(copy.pack);
    await movie.press(copy.done);
    await movie.run(60);
    await movie.press("2");
    await movie.run(60);

    // 2 boxes and 7 left = 19, but remainder >= 6.
    await movie.press(copy.moreBoxes);
    await movie.press(copy.moreBoxes);
    for (let i = 0; i < 7; i++) await movie.press(copy.moreLeft);
    await movie.press(copy.ship);
    expect(movie.subtitle()).toContain(copy.remNotSmall);

    // 4 boxes and 0 left = 24, too many.
    await movie.press(copy.moreBoxes);
    await movie.press(copy.moreBoxes);
    for (let i = 0; i < 7; i++) await movie.press(copy.lessLeft);
    await movie.press(copy.ship);
    expect(movie.subtitle()).toContain(copy.tooMany);
  });
});

describe("solar panel buttons", () => {
  it("solve the challenge without dragging or a keyboard", async () => {
    movie = await startMovie("g3-ap-l1", "id");
    expect(movie.find("Tambah panjang")).toBeUndefined();
    await movie.run(120);
    await movie.press("Periksa");
    expect(movie.subtitle()).toContain("4 kali 3, baru 12 kotak");
    await movie.press("Tambah panjang");
    await movie.press("Tambah panjang");
    await movie.press("Tambah lebar");
    await movie.press("Periksa");
    await movie.run(1);
    expect(movie.subtitle()).toContain("Pas, dua puluh empat kotak!");
    expect(movie.find("Tambah panjang")).toBeUndefined();
  });
});

describe.each([
  { locale: "id" as const, up: "Naik", down: "Turun", open: "Buka!", launch: "Luncurkan!", why: "baterai roketku habis", take: "Tekan Buka untuk mengambil baterainya", from: "Mulai dari lantai", floor: "Lantai", still: "Ali masih di lantai 7", few: "Baru naik 1 lantai dari 7. Kita butuh 5.", start: "Lantai 7 itu tempat mulai", far: "Turun 2 lantai", count: "hitung panah", which: "Mulai dari lantai mana", slow: "Dari 5, naiknya 13 lantai", quick: "Dari 13, cukup naik 5 lantai", next: "Sekarang naik, lalu tekan Buka", change: "tekan Ganti, lalu mulai dari 13", again: "Ganti lantai mulai", practice: "Lanjut ke latihan" },
  { locale: "en" as const, up: "Up", down: "Down", open: "Open!", launch: "Launch!", why: "batteries are empty", take: "Press Open to get the battery", from: "Start from floor", floor: "Floor", still: "Ali is still on floor 7", few: "You only went up 1 floor from 7. We need 5.", start: "Floor 7 is where we start", far: "Go down 2 floors", count: "count the arrows", which: "Which start gets us there quicker", slow: "From 5, it's 13 floors up", quick: "From 13, it's only 5 floors up", next: "Now go up, then press Open", change: "tap Change and start from 13", again: "Change the start floor", practice: "Go to practice" },
])("rocket lift movie ($locale)", (copy) => {
  const press = async (button: string, times: number) => {
    for (let i = 0; i < times; i++) await movie.press(button);
  };
  const floor = () => movie.container.querySelector("[role=status]")!.textContent;
  const resting = (button: string) => movie.find(button)!.getAttribute("aria-disabled");

  it("teaches going up a number line, then starting from the bigger number", async () => {
    movie = await startMovie("g1-wn-l1", copy.locale);
    // The buttons are there from the start, but they rest until it is the learner's turn.
    expect(resting(copy.up)).toBe("true");
    await press(copy.up, 1);
    // The story first says why Ali needs the lift.
    await movie.run(7);
    expect(movie.subtitle()).toContain(copy.why);

    // Challenge 1: 4 + 3. The lift stops by itself, and the learner opens the door.
    await movie.run(120);
    expect(floor()).toBe(`${copy.floor} 4`);
    expect(resting(copy.up)).toBe("false");
    expect(resting(copy.open)).toBe("true");
    await press(copy.up, 5);
    await movie.run(1);
    expect(floor()).toBe(`${copy.floor} 7`);
    expect(movie.subtitle()).toContain(copy.take);
    expect(resting(copy.up)).toBe("true");
    await movie.press(copy.open);

    // Challenge 2: 7 + 5. Each kind of mistake gets its own hint.
    await movie.run(60);
    await movie.press(copy.open);
    expect(movie.subtitle()).toContain(copy.still);
    await press(copy.up, 1);
    await movie.press(copy.open);
    expect(movie.subtitle()).toBe(copy.few);
    await press(copy.up, 3);
    await movie.press(copy.open);
    expect(movie.subtitle()).toContain(copy.start);
    await press(copy.up, 3);
    await movie.press(copy.open);
    expect(movie.subtitle()).toContain(copy.far);
    await press(copy.down, 5);
    await movie.press(copy.open);
    expect(movie.subtitle()).toContain(copy.count);
    await press(copy.up, 3);
    await movie.run(1);
    expect(floor()).toBe(`${copy.floor} 12`);
    await movie.press(copy.open);

    // Challenge 3: 5 + 13. Starting from 5 is allowed, but 13 is quicker.
    await movie.run(60);
    // Until a start is chosen there is nothing else to press.
    expect(movie.subtitle()).toContain(copy.which);
    expect(movie.find(copy.up)).toBeUndefined();
    expect(movie.find(copy.open)).toBeUndefined();
    await movie.press(`${copy.from} 5`);
    expect(movie.subtitle()).toContain(copy.slow);
    // The choice stays in view while the lift travels, and a second tap changes nothing.
    await movie.press(`${copy.from} 13`);
    await movie.run(2);
    expect(floor()).toBe(`${copy.floor} 5`);
    expect(movie.find(`${copy.from} 5`)).toBeUndefined();
    await movie.run(8);
    expect(movie.subtitle()).toContain(copy.next);
    await press(copy.up, 2);
    await press(copy.open, 3);
    expect(movie.subtitle()).toContain(copy.change);
    await movie.press(copy.again);
    expect(movie.subtitle()).toContain(copy.which);
    expect(movie.find(copy.up)).toBeUndefined();
    await movie.press(`${copy.from} 13`);
    expect(movie.subtitle()).toContain(copy.quick);
    await movie.run(2);
    expect(floor()).toBe(`${copy.floor} 13`);
    await press(copy.up, 5);
    await movie.press(copy.open);

    // The last press launches the rocket.
    await movie.run(60);
    await movie.press(copy.launch);
    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("accepts the long way, and says how far to go back down", async () => {
    movie = await startMovie("g1-wn-l1", copy.locale);
    await movie.run(120);
    await press(copy.up, 3);
    await movie.press(copy.open);
    await movie.run(60);
    await press(copy.up, 7);
    await movie.press(copy.open);
    expect(movie.subtitle()).toContain(copy.far);
    await press(copy.down, 2);
    await movie.press(copy.open);

    await movie.run(60);
    await movie.press(`${copy.from} 5`);
    await movie.run(2);
    await press(copy.up, 13);
    await movie.run(1);
    expect(floor()).toBe(`${copy.floor} 18`);
    await movie.press(copy.open);
    await movie.run(60);
    expect(movie.find(copy.launch)).toBeDefined();
  });
});

describe("the lift shaft", () => {
  it("goes up when the learner taps above the lift", async () => {
    movie = await startMovie("g1-wn-l1", "id");
    await movie.run(120);
    const shaft = movie.container.querySelector("[data-testid=lift-shaft]")!;
    await act(async () => void shaft.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 0 })));
    await movie.run(1);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("Lantai 5");
  });
});

describe("choosing where the lift starts", () => {
  it("moves the keyboard on to the lift, and takes a tap on the floor itself", async () => {
    movie = await startMovie("g1-wn-l1", "id");
    await movie.run(120);
    for (let i = 0; i < 3; i++) await movie.press("Naik");
    // The door itself works like the Open button.
    const door = movie.container.querySelector("[data-testid=lift-door]")!;
    await act(async () => void door.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await movie.run(60);
    for (let i = 0; i < 5; i++) await movie.press("Naik");
    await movie.press("Buka!");
    await movie.run(60);
    // jsdom hides an open dialog, and hidden buttons take no focus.
    movie.container.querySelector("dialog")!.style.display = "block";
    await movie.press("Mulai dari lantai 13");
    await movie.run(2);
    expect(document.activeElement).toBe(movie.find("Naik"));

    await movie.press("Ganti lantai mulai");
    const floor5 = movie.container.querySelector("[data-testid=start-5]")!;
    await act(async () => void floor5.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await movie.run(2);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("Lantai 5");
  });
});

describe("a movie paused by leaving the tab", () => {
  it("goes on when the learner solves the open challenge", async () => {
    movie = await startMovie("g1-wn-l2", "id");
    await movie.run(120);
    for (let i = 0; i < 9; i++) await movie.press("Masukkan satu batu ke kantong");

    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hidden.mockRestore();
    expect(movie.find("Putar")).toBeDefined();

    // The nine rocks are still in the bag, so one more fills it.
    await movie.press("Masukkan satu batu ke kantong");
    expect(movie.find("Jeda")).toBeDefined();
    await movie.run(1);
    expect(movie.subtitle()).toBe("Hebat! Kantong kedua sudah penuh!");
  });
});

describe("narration", () => {
  const stubSpeech = (speaking: boolean) => {
    const spoken: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", {
      speaking,
      pending: false,
      getVoices: () => [],
      speak: (line: { text: string }) => spoken.push(line.text),
      cancel: () => {},
    });
    return spoken;
  };

  it("starts inside the tap, because iPhones and iPads ignore speech that starts later", async () => {
    const spoken = stubSpeech(true);
    movie = await startMovie("g2-tm-l1", "id");
    // No frame has run yet.
    expect(spoken).toEqual(["Halo, ini Ali! Hari ini roketku akan meluncur!"]);
    await movie.run(1);
    expect(spoken).toHaveLength(1);

    // The same goes for turning the sound back on.
    await movie.press("Matikan suara");
    await movie.press("Nyalakan suara");
    expect(spoken).toHaveLength(2);
  });

  it("does not hold the movie back when the device drops the lines", async () => {
    stubSpeech(false);
    movie = await startMovie("g2-tm-l1", "id");
    await movie.run(60);
    expect(movie.container.textContent).toContain("Giliranmu!");
  });

  it("pauses the movie when another reader on the page starts to speak", async () => {
    stubSpeech(true);
    movie = await startMovie("g2-tm-l1", "id");
    await movie.run(1);
    expect(movie.find("Jeda")).toBeDefined();
    await act(async () => takeSpeechTurn(() => {}));
    expect(movie.find("Putar")).toBeDefined();
  });
});

describe("jumping to a challenge", () => {
  it("keeps what the learner does right after the jump", async () => {
    movie = await startMovie("g2-tm-l1", "id");
    await movie.run(1);
    const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, bar.max);
      bar.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // One hop is 09:05, before the narration starts.
    await movie.keys("Jarum menit", "ArrowRight");
    await movie.run(1);
    await movie.keys("Jarum menit", "Enter");
    expect(movie.subtitle()).toBe("Itu pukul 09:05. Ayo cari pukul 09:10!");
  });
});

describe("star rocks", () => {
  it("are picked by a swipe, not by a mouse that only passes over them", async () => {
    vi.stubGlobal("DOMPoint", class {
      constructor(readonly x: number, readonly y: number) {}
      matrixTransform() {
        return this;
      }
    });
    movie = await startMovie("g1-wn-l2", "id");
    await movie.run(120);
    const area = movie.container.querySelector<SVGGraphicsElement>("[data-testid=sweep-area]")!;
    area.getScreenCTM = () => ({ inverse: () => null }) as unknown as DOMMatrix;
    const sweep = async (buttons: number) => {
      for (let x = 0; x < 400; x += 10) {
        for (const y of [318, 357, 396]) {
          await act(async () => void area.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y, buttons })));
        }
      }
    };
    const count = () => movie.container.querySelector("[role=status]")!.textContent;
    await sweep(0);
    expect(count()).toBe("0/10");
    await sweep(1);
    await movie.run(1);
    expect(movie.subtitle()).toBe("Hebat! Kantong kedua sudah penuh!");
  });
});

describe("reduced motion", () => {
  it("shows Ali in place and without waving", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-wn-l2", "id");
    const ali = () => movie.container.querySelector("[data-testid=ali-visor]")!.parentElement!.parentElement!.parentElement!.outerHTML.replace(/<g data-testid.*?<\/g>/s, "");
    await movie.run(0.2);
    const first = ali();
    await movie.run(0.5);
    expect(ali()).toBe(first);
  });
});

describe.each([
  {
    locale: "en" as const,
    turn: "Your turn!",
    intro: "Planet Crystalia",
    sec: (n: number) => `${n} seconds`,
    redStep: "▲Red +6",
    blueStep: "◆Blue +9",
    reset: "Reset both crystal tracks to 0",
    openDoor: "Open Door!",
    hint15: "Is 15 on the red track",
    hint54: "earlier time",
    notMoved: "still at 0",
    mismatch: "Red is at 6s and blue is at 9s",
    passed: "Red jumped past 18",
    matchStatus: "Red 18s • Blue 18s — Match!",
    door2OnlyBlue: "Only the blue diamond flashes at 10",
    door2Added: "14 is 4 plus 10",
    door2Earlier: "earlier match",
    lcmName: "lowest common multiple",
    practice: "Go to practice",
  },
  {
    locale: "id" as const,
    turn: "Giliranmu!",
    intro: "Planet Kristalia",
    sec: (n: number) => `${n} detik`,
    redStep: "▲Merah +6",
    blueStep: "◆Biru +9",
    reset: "Atur ulang kedua jalur kristal ke 0",
    openDoor: "Buka Pintu!",
    hint15: "Apakah 15 ada di jalur merah",
    hint54: "lebih awal",
    notMoved: "masih di 0",
    mismatch: "Merah di 6 dtk dan biru di 9 dtk",
    passed: "Merah melewati 18",
    matchStatus: "Merah 18 dtk • Biru 18 dtk — Sama!",
    door2OnlyBlue: "Hanya berlian biru yang berkedip di 10",
    door2Added: "14 itu 4 tambah 10",
    door2Earlier: "lebih awal",
    lcmName: "kelipatan persekutuan terkecil",
    practice: "Lanjut ke latihan",
  },
])("twin crystals movie ($locale)", (copy) => {
  it("stays within 90 to 150 seconds of narration and animation", () => {
    const timeline = buildTimeline(TWIN_CRYSTALS_MOVIE.cues, copy.locale);
    expect(timeline.duration).toBeGreaterThanOrEqual(90);
    expect(timeline.duration).toBeLessThanOrEqual(150);
  });

  it("plays through prediction, hands-on tracks, door 2, hints, and LCM/KPK finale", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    expect(movie.subtitle()).toContain(copy.intro);

    // Challenge 1: prediction (15, 18, 54). Do not show 18 on the SVG before answering.
    await movie.run(80);
    expect(movie.container.textContent).toContain(copy.turn);
    expect(movie.container.querySelector("svg")!.textContent).not.toContain("18");

    await movie.press(copy.sec(15));
    expect(movie.find(copy.sec(15))!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.hint15);
    await movie.press(copy.sec(54));
    expect(movie.find(copy.sec(54))!.getAttribute("aria-disabled")).toBe("true");
    expect(movie.subtitle()).toContain(copy.hint54);
    await movie.press(copy.sec(18));

    // Challenge 2: hands-on tracks (6, 12, 18 and 9, 18).
    await movie.run(30);
    expect(movie.container.textContent).toContain(copy.turn);
    await movie.press(copy.openDoor);
    expect(movie.subtitle()).toContain(copy.notMoved);

    await movie.press(copy.redStep);
    await movie.press(copy.blueStep);
    await movie.press(copy.openDoor);
    expect(movie.subtitle()).toContain(copy.mismatch);

    // Overshoot red to 24, get hint, reset, then match at 18.
    await movie.press(copy.redStep);
    await movie.press(copy.redStep);
    await movie.press(copy.redStep);
    await movie.press(copy.openDoor);
    expect(movie.subtitle()).toContain(copy.passed);
    await movie.press(copy.reset);

    await movie.press(copy.redStep);
    await movie.press(copy.redStep);
    await movie.press(copy.redStep);
    await movie.press(copy.blueStep);
    await movie.press(copy.blueStep);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe(copy.matchStatus);
    await movie.press(copy.openDoor);

    // Challenge 3: Door 2 alone (4s & 10s -> 20s).
    await movie.run(45);
    expect(movie.container.textContent).toContain(copy.turn);
    expect(movie.container.querySelector("svg")!.textContent).not.toContain("20");

    await movie.press(copy.sec(10));
    expect(movie.subtitle()).toContain(copy.door2OnlyBlue);
    await movie.press(copy.sec(14));
    expect(movie.subtitle()).toContain(copy.door2Added);
    await movie.press(copy.sec(40));
    expect(movie.subtitle()).toContain(copy.door2Earlier);
    await movie.press(copy.sec(20));

    // Finale: light fills cave, names LCM / KPK, and ends with practice button.
    await movie.run(20);
    expect(movie.subtitle().toLowerCase()).toContain(copy.lcmName);
    await movie.run(30);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe("twin crystals keyboard tracks and replay", () => {
  it("supports keyboard stepping on SVG track nodes and resets cleanly on replay", async () => {
    movie = await startMovie("g4-fm-l1", "en");
    await movie.run(80);
    await movie.press("18 seconds");
    await movie.run(30);

    // Step along both SVG tracks using keyboard Enter.
    for (let i = 0; i < 3; i++) {
      const redNode = movie.container.querySelector("[data-testid=step-red-node]")!.getAttribute("aria-label")!;
      await movie.keys(redNode, "Enter");
    }
    for (let i = 0; i < 2; i++) {
      const blueNode = movie.container.querySelector("[data-testid=step-blue-node]")!.getAttribute("aria-label")!;
      await movie.keys(blueNode, "Enter");
    }
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("Red 18s • Blue 18s — Match!");
    await movie.press("Open Door!");

    // Seek back to start and confirm Challenge 1 starts clean with 15 enabled again.
    const bar = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, "0");
      bar.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await movie.run(80);
    expect(movie.find("15 seconds")!.getAttribute("aria-disabled")).toBe("false");
  });
});
