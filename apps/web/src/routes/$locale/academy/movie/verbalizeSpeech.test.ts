import { describe, expect, it } from "vitest";
import { numberToWordsEn, numberToWordsId, verbalizeForSpeech } from "./verbalizeSpeech";

describe("verbalizeForSpeech", () => {
  it("converts numbers to Indonesian and English words", () => {
    expect(numberToWordsId(0)).toBe("nol");
    expect(numberToWordsId(11)).toBe("sebelas");
    expect(numberToWordsId(19)).toBe("sembilan belas");
    expect(numberToWordsId(100)).toBe("seratus");
    expect(numberToWordsId(1000)).toBe("seribu");
    expect(numberToWordsId(360)).toBe("tiga ratus enam puluh");

    expect(numberToWordsEn(0)).toBe("zero");
    expect(numberToWordsEn(25)).toBe("twenty-five");
    expect(numberToWordsEn(1000)).toBe("one thousand");
  });

  it("verbalizes standalone counts in the target language", () => {
    expect(verbalizeForSpeech("7", "id")).toBe("Tujuh");
    expect(verbalizeForSpeech("18", "id")).toBe("Delapan belas");
    expect(verbalizeForSpeech("7", "en")).toBe("Seven");
    expect(verbalizeForSpeech("18", "en")).toBe("Eighteen");
  });

  it("verbalizes clock times cleanly in both languages", () => {
    expect(verbalizeForSpeech("Kita bisa menulisnya 3:30.", "id")).toBe(
      "Kita bisa menulisnya tiga tiga puluh."
    );
    expect(verbalizeForSpeech("Itu pukul 09:05. Ayo cari pukul 09:10!", "id")).toBe(
      "Itu pukul sembilan lewat lima. Ayo cari pukul sembilan sepuluh!"
    );
    expect(verbalizeForSpeech("Jam 11:00 tepat.", "id")).toBe("Jam sebelas tepat.");
    expect(verbalizeForSpeech("We can write it as 3:30.", "en")).toBe(
      "We can write it as three thirty."
    );
    expect(verbalizeForSpeech("That is 09:05. Let's find 09:10!", "en")).toBe(
      "That is nine oh five. Let's find nine ten!"
    );
    expect(verbalizeForSpeech("4:00 is o'clock.", "en")).toBe("Four o'clock is o'clock.");
  });

  it("verbalizes decimals, units, and rupiah thousands", () => {
    expect(verbalizeForSpeech("Rover kita melaju sejauh 2,4 km sampai ke jembatan.", "id")).toBe(
      "Rover kita melaju sejauh dua koma empat kilometer sampai ke jembatan."
    );
    expect(verbalizeForSpeech("3,75 km! Catatan jarak sudah benar.", "id")).toBe(
      "Tiga koma tujuh lima kilometer! Catatan jarak sudah benar."
    );
    expect(verbalizeForSpeech("Our rover travels 2.4 km to the bridge.", "en")).toBe(
      "Our rover travels two point four kilometers to the bridge."
    );
    expect(
      verbalizeForSpeech("Satu koin 1.000 rupiah nilainya lebih besar dari lima koin 100 rupiah!", "id")
    ).toBe(
      "Satu koin seribu rupiah nilainya lebih besar dari lima koin seratus rupiah!"
    );
    expect(
      verbalizeForSpeech("One 1,000-rupiah coin is worth more than five 100-rupiah coins!", "en")
    ).toBe("One thousand-rupiah coin is worth more than five one hundred rupiah coins!");
    expect(verbalizeForSpeech("You got it! 3.2 km plus 1.46 km makes 4.66 km.", "en")).toBe(
      "You got it! Three point two kilometers plus one point four six kilometers makes four point six six kilometers."
    );
  });

  it("verbalizes math operators, fractions, remainders, ordinals, and acronyms", () => {
    expect(verbalizeForSpeech("12 + 5 = 17 cards!", "en")).toBe("12 plus 5 equals 17 cards!");
    expect(verbalizeForSpeech("2 × 6 + 3 baru 15.", "id")).toBe(
      "Dua dikali enam ditambah tiga baru lima belas."
    );
    expect(verbalizeForSpeech("Tekan +1 dari 9!", "id")).toBe("Tekan tambah satu dari sembilan!");
    expect(verbalizeForSpeech("Tap Count on (+1) from 9!", "en")).toBe(
      "Tap Count on (plus one) from 9!"
    );
    expect(verbalizeForSpeech("1/2 + 3/4", "en")).toBe("One half plus three quarters");
    expect(verbalizeForSpeech("3/4", "id")).toBe("Tiga per empat");
    expect(verbalizeForSpeech("2 R 5", "en")).toBe("Two remainder five");
    expect(verbalizeForSpeech("2 sisa 5", "id")).toBe("Dua sisa lima");
    expect(verbalizeForSpeech("Urutan ke-4 dari depan.", "id")).toBe("Urutan keempat dari depan.");
    expect(verbalizeForSpeech("That is 4th in line.", "en")).toBe("That is fourth in line.");
    expect(verbalizeForSpeech("KPK dari 4 dan 6 adalah 12.", "id")).toBe(
      "Ka Pe Ka dari empat dan enam adalah dua belas."
    );
    expect(verbalizeForSpeech("The LCM of 4 and 6 is 12.", "en")).toBe(
      "The L C M of 4 and 6 is 12."
    );
  });

  it("leaves plain prose unchanged", () => {
    const idLine = "Assalamualaikum, ini Ali! Aku di peternakan Nenek.";
    const enLine = "Hi, it's Ali! I am at Grandma's farm.";
    expect(verbalizeForSpeech(idLine, "id")).toBe(idLine);
    expect(verbalizeForSpeech(enLine, "en")).toBe(enLine);
  });
});
