// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { takeSpeechTurn } from "../../../../components/speechTurn";
import { resetTtsAudioForTest } from "../../../../components/ttsAudio";
import { MovieAudio } from "./movieAudio";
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
  const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  /** With `works`, a line goes on until it is cancelled. Otherwise the device drops every line. */
  const stubSpeech = (works: boolean) => {
    resetTtsAudioForTest();
    const spoken: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    const synth = {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: (line: { text: string }) => {
        spoken.push(line.text);
        synth.speaking = works;
      },
      cancel: () => {
        synth.speaking = false;
      },
    };
    vi.stubGlobal("speechSynthesis", synth);
    return spoken;
  };

  it("starts inside the tap, because iPhones and iPads ignore speech that starts later", async () => {
    const spoken = stubSpeech(true);
    movie = await startMovie("g2-tm-l1", "id");
    // No frame has run yet.
    expect(spoken).toEqual(["Assalamualaikum, ini Ali! Hari ini roketku akan meluncur!"]);
    await movie.run(1);
    expect(spoken).toHaveLength(1);

    // The same goes for turning the sound back on.
    await movie.press("Matikan suara");
    await wait(150);
    await movie.press("Nyalakan suara");
    expect(spoken).toHaveLength(2);

    // Off and on again very fast: the line comes after the short pause.
    await movie.press("Matikan suara");
    await movie.press("Nyalakan suara");
    await wait(150);
    expect(spoken).toHaveLength(3);
  });

  it("goes on when the learner answers while Ali is still talking", async () => {
    resetTtsAudioForTest();
    // Like Chrome and Opera: a line that starts right after cancel() is never heard and never ends.
    const heard: string[] = [];
    let cancelledAt = -Infinity;
    let current: { text: string; onend: (() => void) | null } | null = null;
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      onend: (() => void) | null = null;
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", {
      get speaking() {
        return current !== null;
      },
      pending: false,
      getVoices: () => [],
      speak: (line: { text: string; onend: (() => void) | null }) => {
        current = line;
        if (performance.now() - cancelledAt >= 40) heard.push(line.text);
      },
      cancel: () => {
        current = null;
        cancelledAt = performance.now();
      },
    });
    movie = await startMovie("g1-n10-l3", "id");
    await movie.seek(999);
    await movie.run(0.5);
    await wait(150);
    expect(heard).toHaveLength(2);
    expect(window.speechSynthesis.speaking).toBe(true);

    await movie.press("6");
    await movie.run(0.5);
    await wait(150);
    expect(heard.at(-1)).toBe("Tebakan hebat! Ayo melompat dan bersihkan kabutnya untuk membuktikan.");
    const line = current as { onend: (() => void) | null } | null;
    current = null;
    line?.onend?.();
    await movie.run(12);
    // Ali has read the next challenge, and the learner can go on.
    expect(heard).toHaveLength(4);
    expect(movie.container.textContent).toContain("Giliranmu!");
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

describe("nature sounds", () => {
  it("play only while the movie plays with sound on", async () => {
    let playing = 0;
    const start = vi.spyOn(MovieAudio.prototype, "startAmbience").mockImplementation(() => {
      playing++;
      return () => void playing--;
    });
    movie = await startMovie("g1-n10-l1", "en");
    expect(start).toHaveBeenCalledWith("birds");
    expect(playing).toBe(1);
    for (const [off, on] of [["Pause", "Play"], ["Turn sound off", "Turn sound on"]] as const) {
      await movie.press(off);
      expect(playing).toBe(0);
      await movie.press(on);
      expect(playing).toBe(1);
    }
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    hidden.mockRestore();
    expect(playing).toBe(0);
    await movie.press("Play");
    expect(playing).toBe(1);

    // The movie waits for the learner at the first challenge, and the birds go on singing.
    await movie.run(60);
    expect(playing).toBe(1);
    await movie.stop();
    expect(playing).toBe(0);

    start.mockClear();
    movie = await startMovie("g1-wn-l2", "en");
    expect(start).not.toHaveBeenCalled();
    start.mockRestore();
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
    locale: "en" as const, turn: "Your turn!", s15: "15 seconds", s18: "18 seconds", s54: "54 seconds", red: "Red", blue: "Blue",
    forward: "jump forward", back: "jump back", redTrack: "Red track, jumps of 6", blueTrack: "Blue track, jumps of 9", open: "Open the door", del: "Delete",
    not15: "Is 15 on the red track?", earlier: "Is there an earlier time?", tooFar: "Red is at 24, but blue is only at 0", stepBack: "Red jumped past blue",
    empty: "Type a number first", zero: "Zero is when they started", added: "14 is 4 plus 10", tens: "Try each purple flash", notPurple: "but does purple?", notGreen: "but does green?",
    neither: "Neither crystal flashes at 15", tooSoon: "purple hasn't flashed again yet", lcm: "LCM of 4 and 10 = 20", practice: "Go to practice", replay: "Watch again", pause: "Pause", seek: "Jump to another part",
    crystal: "tiny crystal", timer: "timer", bike: "bike light", nowAt: "Red is at", close: "Close the movie",
  },
  {
    locale: "id" as const, turn: "Giliranmu!", s15: "15 detik", s18: "18 detik", s54: "54 detik", red: "Merah", blue: "Biru",
    forward: "lompat maju", back: "lompat mundur", redTrack: "Jalur Merah, lompat 6", blueTrack: "Jalur Biru, lompat 9", open: "Buka pintu", del: "Hapus",
    not15: "Apakah 15 ada di jalur merah?", earlier: "Adakah waktu yang lebih awal?", tooFar: "Merah di 24, tapi biru baru di 0", stepBack: "Merah melompati biru",
    empty: "Ketik angkanya dulu", zero: "Nol itu saat keduanya mulai", added: "14 itu 4 tambah 10", tens: "Coba setiap kali ungu menyala", notPurple: "tapi apakah ungu juga?", notGreen: "tapi apakah hijau juga?",
    crystal: "kristal kecil", timer: "pengatur waktu", bike: "lampu sepeda", nowAt: "Merah sekarang di", close: "Tutup film",
    neither: "Tidak ada kristal yang menyala di 15", tooSoon: "ungu belum menyala lagi", lcm: "KPK dari 4 dan 10 = 20", practice: "Lanjut ke latihan", replay: "Tonton lagi", pause: "Jeda", seek: "Pindah ke bagian lain",
  },
])("twin crystals movie ($locale)", (copy) => {
  const stage = () => movie.container.querySelector("svg[role=group]")!.textContent!;
  const track = (name: string) => movie.find(name)?.getAttribute("aria-valuenow");
  const tryDoor = async (value: string) => {
    for (const digit of value) await movie.press(digit);
    await movie.press(copy.open);
  };

  it("hints at wrong answers, opens both doors, names the LCM and starts clean again", async () => {
    const onFinish = vi.fn();
    movie = await startMovie("g4-fm-l1", copy.locale, onFinish);

    // Challenge 1: the picture never shows 18 before the answer, also not with the hints.
    await movie.run(120);
    expect(movie.container.textContent).toContain(copy.turn);
    expect(stage()).not.toContain("18");
    await movie.press(copy.s15);
    expect(movie.subtitle()).toContain(copy.not15);
    expect(stage()).toContain("15");
    await movie.press(copy.s54);
    expect(movie.subtitle()).toContain(copy.earlier);
    expect(stage()).not.toContain("18");
    await movie.run(20);
    expect(movie.container.textContent).toContain(copy.turn);
    await movie.press(copy.s18);

    // Challenge 2: the lights move one jump at a time and must end on the same number.
    await movie.run(60);
    expect(track(copy.redTrack)).toBe("0");
    for (let i = 0; i < 4; i++) await movie.press(`${copy.red}: ${copy.forward} 6`);
    expect(track(copy.redTrack)).toBe("24");
    expect(movie.subtitle()).toContain(copy.tooFar);
    await movie.press(`${copy.red}: ${copy.back} 6`);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    await movie.run(20);
    expect(movie.container.textContent).toContain(copy.turn);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    await movie.run(1);
    expect(movie.container.textContent).not.toContain(copy.turn);

    // Challenge 3: each kind of mistake gets its own hint. Every third one shows how to search.
    await movie.run(60);
    const tries = [["", copy.empty], ["0", copy.zero], ["14", copy.added], ["15", copy.tens], ["40", copy.earlier], ["12", copy.notPurple], ["7", copy.tens], ["30", copy.notGreen], ["15", copy.neither], ["80", copy.earlier], ["2", copy.tooSoon]] as const;
    for (const [value, hint] of tries) {
      await tryDoor(value);
      expect(movie.subtitle()).toContain(hint);
    }
    await movie.run(20);
    expect(movie.container.textContent).toContain(copy.turn);
    await movie.press("2");
    await movie.press("1");
    await movie.press(copy.del);
    await movie.press("0");
    await movie.press(copy.open);
    await movie.run(80);
    expect(stage()).toContain(copy.lcm);

    // Watching again starts every challenge from the beginning, with 4 and 6, then 6 and 8.
    await movie.press(copy.replay);
    await movie.run(120);
    expect(movie.find(copy.s18)).toBeUndefined();
    await movie.press(copy.s18.replace("18", "12"));
    await movie.run(60);
    const [redTrack, blueTrack] = [copy.redTrack.replace("6", "4"), copy.blueTrack.replace("9", "6")];
    expect(track(redTrack)).toBe("0");
    expect(track(blueTrack)).toBe("0");
    await movie.keys(blueTrack, "ArrowRight", "ArrowRight");
    await movie.keys(redTrack, "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowRight", "ArrowRight");
    await movie.run(60);
    // The digits of a keyboard work as well.
    await movie.keys(copy.open, "2", "3", "Backspace", "4");
    await movie.press(copy.open);
    await movie.run(80);
    await movie.press(copy.practice);
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(onFinish).toHaveBeenCalledOnce();
    });
  });

  it("keeps the lights after a pause and resets them after a seek", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await movie.run(120);
    await movie.press(copy.s18);
    await movie.run(60);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    const pause = copy.locale === "en" ? ["Pause", "Play"] : ["Jeda", "Putar"];
    await movie.press(pause[0]!);
    await movie.press(pause[1]!);
    expect(track(copy.blueTrack)).toBe("18");
    for (let i = 0; i < 2; i++) await movie.press(`${copy.red}: ${copy.forward} 6`);
    await movie.press(`${copy.blue}: ${copy.back} 9`);
    await movie.press(`${copy.blue}: ${copy.back} 9`);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);

    const seek = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(seek, "9999");
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(seek.getAttribute("aria-label")).toBe(copy.seek);
    await movie.run(2);
    expect(movie.container.textContent).toContain(copy.turn);
    expect(track(copy.redTrack)).toBe("0");
    expect(track(copy.blueTrack)).toBe("0");
  });

  const lit = (kind: "door-shape" | "wall-crystal", names = ["red", "blue"]) =>
    names.filter((name) => movie.container.querySelector(`[data-${kind}=${name}]`)?.getAttribute("data-lit") === "true").join("+");
  const cueStart = (id: string) => buildTimeline(TWIN_CRYSTALS_MOVIE.cues, copy.locale).cues.find((cue) => cue.id === id)!.start;
  const seekTo = async (seconds: number) => {
    const seek = movie.container.querySelector<HTMLInputElement>("input[type=range]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(seek, String(seconds));
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const solveUpToSecondDoor = async () => {
    await movie.run(120);
    await movie.press(copy.s18);
    await movie.run(60);
    for (let i = 0; i < 3; i++) await movie.press(`${copy.red}: ${copy.forward} 6`);
    for (let i = 0; i < 2; i++) await movie.press(`${copy.blue}: ${copy.forward} 9`);
    await movie.run(60);
  };

  it("lights each shape on the first door together with its crystal", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    const seen: string[] = [];
    for (let i = 0; i < 600 && !movie.container.textContent!.includes(copy.turn); i++) {
      await movie.run(0.1);
      expect(lit("door-shape")).toBe(lit("wall-crystal"));
      if (seen[seen.length - 1] !== lit("door-shape")) seen.push(lit("door-shape"));
    }
    // Together at zero, one by one while Ali tells the speeds, then red at 6 and blue at 9.
    expect(seen.filter(Boolean)).toEqual(["red+blue", "red", "blue", "red", "blue"]);
  });

  it("lights both shapes on the second door only at 20, also after a seek", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    const pair = ["green", "purple"];
    await solveUpToSecondDoor();
    await tryDoor("20");
    const seen: string[] = [];
    for (let i = 0; i < 75; i++) {
      await movie.run(0.1);
      expect(lit("door-shape", pair)).toBe(lit("wall-crystal", pair));
      if (seen[seen.length - 1] !== lit("door-shape", pair)) seen.push(lit("door-shape", pair));
    }
    // 4, 8, 10, 12, 16 and 20.
    expect(seen.filter(Boolean)).toEqual(["green", "green", "purple", "green", "green", "green+purple"]);

    for (const [second, name] of [[8, "green"], [10, "purple"], [12, "green"], [20, "green+purple"]] as const) {
      await seekTo(cueStart("solved") + 1 + second / 4 + 0.1);
      expect(lit("door-shape", pair)).toBe(name);
      expect(lit("wall-crystal", pair)).toBe(name);
    }
  });

  it.each([false, true])("explains real lights at the end, with a light that blinks unless motion is reduced (%s)", async (reduced) => {
    if (reduced) vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g4-fm-l1", copy.locale);
    await solveUpToSecondDoor();
    await tryDoor("20");
    for (let i = 0; i < 400 && !movie.subtitle().includes(copy.bike); i++) await movie.run(0.2);
    expect(stage()).toContain(copy.crystal);
    expect(stage()).toContain(copy.timer);
    const circuit = () => movie.container.querySelector("[data-led]")!;
    await movie.run(0.8);
    expect(Number(circuit().getAttribute("data-timer"))).toBe(1);
    const glow: number[] = [];
    for (let i = 0; i < 16; i++) {
      await movie.run(0.1);
      glow.push(Number(circuit().getAttribute("data-led")));
    }
    expect(Math.max(...glow)).toBeGreaterThan(0.95);
    if (reduced) expect(Math.min(...glow)).toBe(1);
    else expect(Math.min(...glow)).toBeLessThan(0.05);
  });

  it("clears old tries from the tracks when the learner goes back before the second door", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await solveUpToSecondDoor();
    await tryDoor("14");
    expect(stage()).toContain("12");
    await seekTo(cueStart("second") + 3);
    expect(stage()).not.toContain("12");
  });

  it("types only while the movie is open, and keeps what was typed", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await solveUpToSecondDoor();
    const display = () => movie.container.querySelector("[role=status]")!.textContent!.trim();
    const key = (target: EventTarget, name: string) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
    await key(document.body, "1");
    expect(display()).toBe("1");

    const field = document.body.appendChild(document.createElement("input"));
    await key(field, "4");
    expect(display()).toBe("1");
    field.remove();

    await movie.press(copy.close);
    await key(document.body, "4");
    expect(display()).toBe("1");
  });

  it("opens the second door with Enter, but leaves Enter to a button the learner moved to", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await solveUpToSecondDoor();
    const display = () => movie.container.querySelector("[role=status]")?.textContent!.trim();
    /** Presses a key where the focus is. Like a browser, Enter clicks a focused button unless the page stops it. */
    const key = (name: string, init: KeyboardEventInit = {}) =>
      act(async () => {
        const target = document.activeElement!;
        const goesOn = target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
        if (goesOn && name === "Enter" && target instanceof HTMLButtonElement) target.click();
      });
    const focus = async (name: string) => {
      await act(async () => movie.find(name)!.focus());
      expect(document.activeElement).toBe(movie.find(name));
    };
    const tap = async (name: string) => {
      await focus(name);
      await act(async () => {
        movie.find(name)!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      });
    };

    // jsdom has no modal dialogs, and nothing in a closed one can have the focus.
    const dialog = movie.container.querySelector("dialog")!;
    dialog.close = () => dialog.removeAttribute("open");
    dialog.setAttribute("open", "");

    // The focus is on the play button, as it is when the movie opens.
    await focus(copy.pause);
    await key("1");
    await key("4");
    await key("Enter");
    expect(movie.subtitle()).toContain(copy.added);
    expect(movie.find(copy.pause)).toBeTruthy();

    // A tapped number keeps the focus. Enter must not type it again.
    await tap("1");
    await tap("5");
    await key("Enter");
    expect(movie.subtitle()).toContain(copy.neither);

    // With Tab, Enter still presses the button that has the focus.
    await focus("2");
    await key("Enter");
    await key("Enter");
    expect(display()).toBe("22");
    await key("Backspace");
    expect(display()).toBe("2");
    await focus(copy.del);
    await key("Enter");
    expect(display()).toBe("?");

    // Typing counts only until the focus moves, also when it comes back to the same button.
    await focus(copy.pause);
    await key("2");
    await focus("1");
    await focus(copy.pause);
    await key("Enter");
    expect(display()).toBe("2");
    expect(movie.find(copy.pause)).toBeFalsy();
    await key("Enter");
    expect(movie.find(copy.pause)).toBeTruthy();
    await key("Backspace");

    // Holding Enter down does not try again and again.
    await key("2");
    await key("0");
    await key("Enter", { repeat: true });
    expect(display()).toBe("20");
    expect(movie.container.textContent).toContain(copy.turn);
    await key("Enter");
    expect(movie.container.textContent).not.toContain(copy.turn);

    // The number keys are gone now. An Enter that is still held must not reach the pause button, but a new one does.
    await key("Enter", { repeat: true });
    await key("Enter", { repeat: true });
    expect(movie.find(copy.pause)).toBeTruthy();
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true })));
    await key("Enter");
    expect(movie.find(copy.pause)).toBeFalsy();
  });

  it("keeps the subtitle in step with every jump after a track hint", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await movie.run(120);
    await movie.press(copy.s18);
    await movie.run(60);
    for (let i = 0; i < 4; i++) await movie.press(`${copy.red}: ${copy.forward} 6`);
    expect(movie.subtitle()).toContain(copy.tooFar);
    for (const position of ["18", "12", "6"]) {
      await movie.press(`${copy.red}: ${copy.back} 6`);
      expect(track(copy.redTrack)).toBe(position);
      expect(movie.subtitle()).toContain(`${copy.nowAt} ${position}`);
    }
  });

  it("explains how to go back when red passes the shared number", async () => {
    movie = await startMovie("g4-fm-l1", copy.locale);
    await movie.run(120);
    await movie.press(copy.s18);
    await movie.run(60);
    for (let i = 0; i < 4; i++) await movie.press(`${copy.red}: ${copy.forward} 6`);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    await movie.press(`${copy.blue}: ${copy.forward} 9`);
    expect(movie.subtitle()).toContain(copy.stepBack);
    await movie.press(`${copy.red}: ${copy.back} 6`);
    await movie.run(1);
    expect(movie.container.textContent).not.toContain(copy.turn);
  });
});
