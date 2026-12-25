// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { takeSpeechTurn } from "../../../../components/speechTurn";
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
  { locale: "id" as const, board: "Naikkan satu teman", small: "Rombongan 4 dulu", big: "Rombongan 9 dulu", swap: "Tukar rombongan", allowed: "masih ada 9 teman yang harus dihitung", quick: "9 teman langsung duduk!", forward: "Maju", back: "Mundur", check: "Periksa", still: "Benderanya masih di kursi 13", few: "Itu baru cukup untuk 1 teman. Yang menunggu ada 5.", start: "Kursi 13 sudah terisi", fingers: "Berhenti di 5 jari", far: "Itu 6 kursi", eleven: "Delapan tambah tiga jadi sebelas", thirteen: "Tiga belas!", practice: "Lanjut ke latihan" },
  { locale: "en" as const, board: "Board one friend", small: "Group of 4 first", big: "Group of 9 first", swap: "Swap groups", allowed: "we still count 9 friends", quick: "9 friends sit down right away!", forward: "Forward", back: "Back", check: "Check", still: "The flag is still on seat 13", few: "That is only enough for 1 friend. 5 are waiting.", start: "Seat 13 is taken", fingers: "stop at 5 fingers", far: "That is 6 seats", eleven: "Eight plus three makes eleven", thirteen: "Thirteen!", practice: "Go to practice" },
])("space bus movie ($locale)", (copy) => {
  const times = async (count: number, button: string) => {
    for (let i = 0; i < count; i++) await movie.press(button);
  };
  const reached = () => movie.container.querySelector("[role=status]")!.textContent;

  it("teaches counting on, the bigger group first, and steps on the number line", async () => {
    movie = await startMovie("g1-wn-l1", copy.locale);

    // Challenge 1: go on from eight.
    await movie.run(120);
    expect(reached()).toBe("8");
    await times(2, copy.board);
    expect(reached()).toBe("10");
    await movie.press(copy.board);
    await movie.run(1);
    expect(movie.subtitle()).toContain(copy.eleven);

    // Challenge 2: the small group may go first, but the learner can still swap.
    await movie.run(60);
    await movie.press(copy.small);
    expect(movie.subtitle()).toContain(copy.allowed);
    await movie.press(copy.board);
    expect(reached()).toBe("5");
    await movie.press(copy.swap);
    expect(movie.subtitle()).toContain(copy.quick);
    expect(reached()).toBe("9");
    await times(4, copy.board);
    await movie.run(1);
    expect(movie.subtitle()).toContain(copy.thirteen);

    // Challenge 3: 13 + 5. Each kind of mistake gets its own hint.
    await movie.run(60);
    expect(reached()).toBe("13");
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.still);
    await movie.press(copy.forward);
    await movie.press(copy.check);
    expect(movie.subtitle()).toBe(copy.few);
    await times(3, copy.forward);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.start);
    await times(2, copy.forward);
    expect(reached()).toBe("19");
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.fingers);
    await movie.press(copy.back);
    await movie.press(copy.check);

    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });

  it("accepts the long way too, and tells the learner who goes too far", async () => {
    movie = await startMovie("g1-wn-l1", copy.locale);
    await movie.run(120);
    await times(3, copy.board);
    await movie.run(60);
    await movie.press(copy.small);
    await times(9, copy.board);
    await movie.run(1);
    expect(movie.subtitle()).toContain(copy.thirteen);

    await movie.run(60);
    await times(6, copy.forward);
    await movie.press(copy.check);
    expect(movie.subtitle()).toContain(copy.far);
    await movie.press(copy.back);
    await movie.press(copy.check);
    await movie.run(60);
    expect(movie.find(copy.practice)).toBeDefined();
  });
});

describe("space bus touches", () => {
  it("board the friend that is touched, and put the flag on the seat that is touched", async () => {
    vi.stubGlobal("DOMPoint", class {
      constructor(readonly x: number, readonly y: number) {}
      matrixTransform() {
        return this;
      }
    });
    movie = await startMovie("g1-wn-l1", "id");
    const touch = async (target: Element, clientX = 0) => {
      await act(async () => void target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX, buttons: 1 })));
    };
    const friends = () => [...movie.container.querySelectorAll("[data-testid=waiting-friend]")];
    await movie.run(120);
    expect(friends()).toHaveLength(3);
    await touch(friends()[1]!);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("9");
    await touch(friends()[1]!);
    await touch(friends()[0]!);

    await movie.run(60);
    await movie.press("Rombongan 9 dulu");
    for (let i = 0; i < 4; i++) await movie.press("Naikkan satu teman");
    await movie.run(60);
    const seats = movie.container.querySelector<SVGGraphicsElement>("[data-testid=flag-seats]")!;
    seats.getScreenCTM = () => ({ inverse: () => null }) as unknown as DOMMatrix;
    // Seat 12 is taken, so the flag stays on 13. Seat 18 is 69 to the right of the middle of the bus.
    await touch(seats, -135);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("13");
    await touch(seats, 69);
    expect(movie.container.querySelector("[role=status]")!.textContent).toBe("18");
    await movie.press("Periksa");
    await movie.run(1);
    expect(movie.subtitle()).toContain("Ayo kita lihat!");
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
    expect(spoken).toEqual(["Halo, ini Miko! Hari ini roketku akan meluncur!"]);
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
  it("shows Miko in place and without waving", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    movie = await startMovie("g1-wn-l2", "id");
    const miko = () => movie.container.querySelector("[data-testid=miko-visor]")!.parentElement!.parentElement!.parentElement!.outerHTML.replace(/<g data-testid.*?<\/g>/s, "");
    await movie.run(0.2);
    const first = miko();
    await movie.run(0.5);
    expect(miko()).toBe(first);
  });
});
