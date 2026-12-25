import type { Locale } from "@planetlogi/i18n";

export type LocalizedText = { en: string; id: string };

export type NumberLineStepVisual = {
  kind: "number_line";
  min: number;
  max: number;
  start: number;
  hopsShown: number;
  revealEnd: boolean;
  equation: string;
};

export type BarModelStepVisual = {
  kind: "bar_model";
  firstLabel: string;
  firstValue: number;
  secondLabel: string;
  extraValue: number;
  showSecondBar: boolean;
  showDifference: boolean;
  revealTotal: boolean;
  equation: string;
};

export type RatioUnitsStepVisual = {
  kind: "ratio_units";
  leftLabel: string;
  leftUnits: number;
  rightLabel: string;
  rightUnits: number;
  totalValue: number;
  showTotalBrace: boolean;
  showUnitValue: boolean;
  highlightRight: boolean;
  equation: string;
};

/** Times are minutes since 12:00 on a 12-hour dial, in 5-minute steps. */
export type ClockStepVisual = {
  kind: "clock";
  mode: "explore" | "challenge" | "reveal";
  startAt: number;
  /** Time the learner must show in "challenge" mode. */
  target?: number;
  /** Shades the minutes that passed since this time. */
  elapsedFrom?: number;
  equation?: LocalizedText;
};

export type PlaceValueStepVisual = {
  kind: "place_value";
  /** "bundle" asks the learner to trade 10 loose ones for a ten. */
  mode: "explore" | "challenge" | "bundle" | "reveal";
  tens: number;
  ones: number;
  target?: number;
  equation?: LocalizedText;
};

export type RectangleStepVisual = {
  kind: "rectangle";
  mode: "explore" | "challenge" | "area" | "perimeter";
  length: number;
  width: number;
  target?: { length: number; width: number };
  equation?: LocalizedText;
};

export type WalkthroughVisual =
  | PlaceValueStepVisual
  | RectangleStepVisual
  | ClockStepVisual
  | NumberLineStepVisual
  | BarModelStepVisual
  | RatioUnitsStepVisual;

export type WalkthroughStep = {
  title: LocalizedText;
  caption: LocalizedText;
  visual: WalkthroughVisual;
  /** Optional pre-generated neural TTS MP3 URLs per locale (falls back to Web Speech API). */
  audioUrl?: Partial<LocalizedText>;
};

export type ConceptWalkthrough = {
  lessonCode: string;
  problem: LocalizedText;
  steps: WalkthroughStep[];
};

export const CONCEPT_WALKTHROUGHS: Record<string, ConceptWalkthrough> = {
  "g1-wn-l1": {
    lessonCode: "g1-wn-l1",
    problem: {
      en: "Raka has 5 blue stars and finds 4 more gold stars. How many stars does Raka have in total?",
      id: "Raka punya 5 bintang biru lalu menemukan 4 bintang emas lagi. Berapa jumlah bintang Raka seluruhnya?",
    },
    steps: [
      {
        title: { en: "1. Start at 5", id: "1. Mulai dari 5" },
        caption: {
          en: "Place a marker on 5 on the number line. That is the stars Raka already has.",
          id: "Taruh penanda di angka 5 pada garis bilangan. Itu jumlah bintang yang sudah dimiliki Raka.",
        },
        visual: {
          kind: "number_line",
          min: 3,
          max: 11,
          start: 5,
          hopsShown: 0,
          revealEnd: false,
          equation: "5 + 4 = ?",
        },
      },
      {
        title: { en: "2. Jump forward 4 times", id: "2. Lompat maju 4 kali" },
        caption: {
          en: "Count on one hop at a time: 6, 7, 8, and one more hop!",
          id: "Hitung maju satu per satu: 6, 7, 8, lalu satu lompatan lagi!",
        },
        visual: {
          kind: "number_line",
          min: 3,
          max: 11,
          start: 5,
          hopsShown: 3,
          revealEnd: false,
          equation: "5 → 6 → 7 → 8 → ?",
        },
      },
      {
        title: { en: "3. Land on the answer", id: "3. Mendarat di jawabannya" },
        caption: {
          en: "The 4th hop lands right on 9! So 5 + 4 = 9 stars.",
          id: "Lompatan ke-4 mendarat tepat di angka 9! Jadi 5 + 4 = 9 bintang.",
        },
        visual: {
          kind: "number_line",
          min: 3,
          max: 11,
          start: 5,
          hopsShown: 4,
          revealEnd: true,
          equation: "5 + 4 = 9",
        },
      },
    ],
  },
  "g1-wn-l2": {
    lessonCode: "g1-wn-l2",
    problem: {
      en: "Miko has 34 star rocks. A bag holds exactly 10 rocks. How many full bags and how many loose rocks are there?",
      id: "Miko punya 34 batu bintang. Satu kantong berisi tepat 10 batu. Ada berapa kantong penuh dan berapa batu lepas?",
    },
    steps: [
      {
        title: { en: "1. Meet tens and ones", id: "1. Kenali puluhan dan satuan" },
        caption: {
          en: "One tall stack is 10 rocks, so it is 1 ten. One small square is 1 rock. Add some and watch the number change.",
          id: "Satu tumpukan tinggi berisi 10 batu, jadi nilainya 1 puluhan. Satu kotak kecil adalah 1 batu. Tambahkan dan lihat bilangannya berubah.",
        },
        visual: { kind: "place_value", mode: "explore", tens: 1, ones: 2 },
      },
      {
        title: { en: "2. Build 34", id: "2. Buat bilangan 34" },
        caption: {
          en: "Use tens and ones to build 34, then check your work.",
          id: "Pakai puluhan dan satuan untuk membuat 34, lalu periksa hasilmu.",
        },
        visual: { kind: "place_value", mode: "challenge", tens: 0, ones: 0, target: 34 },
      },
      {
        title: { en: "3. Bundle 10 ones", id: "3. Ikat 10 satuan" },
        caption: {
          en: "Here are 2 tens and 14 ones. That is also 34. Bundle the 10 green rocks into 1 ten.",
          id: "Ini 2 puluhan dan 14 satuan. Jumlahnya juga 34. Ikat 10 batu hijau menjadi 1 puluhan.",
        },
        visual: { kind: "place_value", mode: "bundle", tens: 2, ones: 14, target: 34 },
      },
      {
        title: { en: "4. Read the number", id: "4. Baca bilangannya" },
        caption: {
          en: "3 tens make 30, and 4 ones make 4. Miko has 3 full bags and 4 loose rocks.",
          id: "3 puluhan sama dengan 30, dan 4 satuan sama dengan 4. Miko punya 3 kantong penuh dan 4 batu lepas.",
        },
        visual: {
          kind: "place_value",
          mode: "reveal",
          tens: 3,
          ones: 4,
          equation: { en: "30 + 4 = 34", id: "30 + 4 = 34" },
        },
      },
    ],
  },
  "g2-bm-l1": {
    lessonCode: "g2-bm-l1",
    problem: {
      en: "Rina has 14 cosmic cards. Budi has 6 more cards than Rina. How many cards does Budi have?",
      id: "Rina punya 14 kartu kosmik. Budi punya 6 kartu lebih banyak dari Rina. Berapa kartu milik Budi?",
    },
    steps: [
      {
        title: { en: "1. Draw Rina's bar", id: "1. Gambar batang Rina" },
        caption: {
          en: "Start with what we know for sure: Rina's bar represents 14 cards.",
          id: "Mulai dari yang sudah pasti: batang Rina bernilai 14 kartu.",
        },
        visual: {
          kind: "bar_model",
          firstLabel: "Rina",
          firstValue: 14,
          secondLabel: "Budi",
          extraValue: 6,
          showSecondBar: false,
          showDifference: false,
          revealTotal: false,
          equation: "Rina = 14",
        },
      },
      {
        title: { en: "2. Extend Budi's bar", id: "2. Perpanjang batang Budi" },
        caption: {
          en: "Budi has the same 14 cards as Rina, plus an extra piece of 6 cards.",
          id: "Budi punya 14 kartu yang sama seperti Rina, ditambah bagian lebih sepanjang 6 kartu.",
        },
        visual: {
          kind: "bar_model",
          firstLabel: "Rina",
          firstValue: 14,
          secondLabel: "Budi",
          extraValue: 6,
          showSecondBar: true,
          showDifference: true,
          revealTotal: false,
          equation: "Budi = 14 + 6 = ?",
        },
      },
      {
        title: { en: "3. Combine both parts", id: "3. Jumlahkan kedua bagian" },
        caption: {
          en: "Put the two pieces of Budi's bar together: 14 + 6 = 20 cards!",
          id: "Gabungkan dua bagian batang Budi: 14 + 6 = 20 kartu!",
        },
        visual: {
          kind: "bar_model",
          firstLabel: "Rina",
          firstValue: 14,
          secondLabel: "Budi",
          extraValue: 6,
          showSecondBar: true,
          showDifference: true,
          revealTotal: true,
          equation: "14 + 6 = 20",
        },
      },
    ],
  },
  "g2-tm-l1": {
    lessonCode: "g2-tm-l1",
    problem: {
      en: "A rocket countdown starts at 09:10. The rocket launches at 09:35. How many minutes does the countdown take?",
      id: "Hitung mundur roket dimulai pukul 09:10. Roket meluncur pukul 09:35. Berapa menit lama hitung mundurnya?",
    },
    steps: [
      {
        title: { en: "1. Turn the long hand", id: "1. Putar jarum panjang" },
        caption: {
          en: "Drag the long hand and watch the time change. Moving it from one number to the next adds 5 minutes. The short hand slowly follows.",
          id: "Geser jarum panjang dan lihat waktunya berubah. Pindah dari satu angka ke angka berikutnya berarti tambah 5 menit. Jarum pendek ikut bergerak pelan.",
        },
        visual: { kind: "clock", mode: "explore", startAt: 540 },
      },
      {
        title: { en: "2. Show when the countdown starts", id: "2. Tunjukkan waktu mulai" },
        caption: {
          en: "The countdown starts at 09:10. Turn the long hand to 10 minutes, then check your clock.",
          id: "Hitung mundur dimulai pukul 09:10. Putar jarum panjang ke 10 menit, lalu periksa jammu.",
        },
        visual: { kind: "clock", mode: "challenge", startAt: 540, target: 550 },
      },
      {
        title: { en: "3. Move to the launch time", id: "3. Putar ke waktu meluncur" },
        caption: {
          en: "The rocket launches at 09:35. Turn the long hand forward and count by fives as you pass each number.",
          id: "Roket meluncur pukul 09:35. Putar jarum panjang maju sambil menghitung lima-lima setiap melewati satu angka.",
        },
        visual: { kind: "clock", mode: "challenge", startAt: 550, target: 575, elapsedFrom: 550 },
      },
      {
        title: { en: "4. Count the minutes", id: "4. Hitung menitnya" },
        caption: {
          en: "The long hand passed 5 numbers: 5, 10, 15, 20, 25. The countdown takes 25 minutes.",
          id: "Jarum panjang melewati 5 angka: 5, 10, 15, 20, 25. Jadi hitung mundurnya berlangsung 25 menit.",
        },
        visual: {
          kind: "clock",
          mode: "reveal",
          startAt: 575,
          elapsedFrom: 550,
          equation: { en: "09:10 → 09:35 = 25 minutes", id: "09:10 → 09:35 = 25 menit" },
        },
      },
    ],
  },
  "g3-ap-l1": {
    lessonCode: "g3-ap-l1",
    problem: {
      en: "A small solar panel is 6 cm long and 4 cm wide. What are its area and its perimeter?",
      id: "Sebuah panel surya kecil panjangnya 6 cm dan lebarnya 4 cm. Berapa luas dan kelilingnya?",
    },
    steps: [
      {
        title: { en: "1. Stretch the panel", id: "1. Tarik panelnya" },
        caption: {
          en: "Drag the purple corner. Area counts the squares inside. Perimeter is the distance around the edge.",
          id: "Tarik sudut ungu. Luas menghitung kotak di dalam. Keliling adalah jarak mengitari tepinya.",
        },
        visual: { kind: "rectangle", mode: "explore", length: 3, width: 2 },
      },
      {
        title: { en: "2. Build the solar panel", id: "2. Buat panel suryanya" },
        caption: {
          en: "Make a panel 6 cm long and 4 cm wide. Each square is 1 cm long and 1 cm wide.",
          id: "Buat panel dengan panjang 6 cm dan lebar 4 cm. Setiap kotak panjangnya 1 cm dan lebarnya 1 cm.",
        },
        visual: { kind: "rectangle", mode: "challenge", length: 2, width: 2, target: { length: 6, width: 4 } },
      },
      {
        title: { en: "3. Count the area", id: "3. Hitung luasnya" },
        caption: {
          en: "There are 4 rows with 6 squares in each row. The area is 24 square centimetres.",
          id: "Ada 4 baris, setiap baris berisi 6 kotak. Luasnya 24 sentimeter persegi.",
        },
        visual: {
          kind: "rectangle",
          mode: "area",
          length: 6,
          width: 4,
          equation: { en: "6 × 4 = 24 cm²", id: "6 × 4 = 24 cm²" },
        },
      },
      {
        title: { en: "4. Go around the edge", id: "4. Kelilingi tepinya" },
        caption: {
          en: "Add all four sides: 6, 4, 6 and 4. The perimeter is 20 centimetres.",
          id: "Jumlahkan keempat sisinya: 6, 4, 6, dan 4. Kelilingnya 20 sentimeter.",
        },
        visual: {
          kind: "rectangle",
          mode: "perimeter",
          length: 6,
          width: 4,
          equation: { en: "6 + 4 + 6 + 4 = 20 cm", id: "6 + 4 + 6 + 4 = 20 cm" },
        },
      },
    ],
  },
  "g5-rv-l1": {
    lessonCode: "g5-rv-l1",
    problem: {
      en: "Blue and gold stars are in the ratio 2 : 3. There are 25 stars in total. How many gold stars are there?",
      id: "Rasio bintang biru dan emas adalah 2 : 3. Totalnya ada 25 bintang. Berapa banyak bintang emas?",
    },
    steps: [
      {
        title: { en: "1. Draw equal units", id: "1. Gambar unit sama besar" },
        caption: {
          en: "Show 2 units for blue stars and 3 units for gold stars. Together there are 5 equal units for 25 stars.",
          id: "Gambar 2 unit untuk bintang biru dan 3 unit untuk bintang emas. Total ada 5 unit sama besar untuk 25 bintang.",
        },
        visual: {
          kind: "ratio_units",
          leftLabel: "Blue",
          leftUnits: 2,
          rightLabel: "Gold",
          rightUnits: 3,
          totalValue: 25,
          showTotalBrace: true,
          showUnitValue: false,
          highlightRight: false,
          equation: "2 + 3 = 5 unit = 25",
        },
      },
      {
        title: { en: "2. Find 1 unit", id: "2. Cari nilai 1 unit" },
        caption: {
          en: "Share the 25 stars equally across the 5 units: 25 ÷ 5 = 5 stars per unit.",
          id: "Bagi rata 25 bintang ke 5 unit: 25 ÷ 5 = 5 bintang per unit.",
        },
        visual: {
          kind: "ratio_units",
          leftLabel: "Blue",
          leftUnits: 2,
          rightLabel: "Gold",
          rightUnits: 3,
          totalValue: 25,
          showTotalBrace: true,
          showUnitValue: true,
          highlightRight: false,
          equation: "1 unit = 25 ÷ 5 = 5",
        },
      },
      {
        title: { en: "3. Multiply for gold stars", id: "3. Kalikan untuk bintang emas" },
        caption: {
          en: "Gold stars have 3 units: 3 × 5 = 15 gold stars!",
          id: "Bintang emas punya 3 unit: 3 × 5 = 15 bintang emas!",
        },
        visual: {
          kind: "ratio_units",
          leftLabel: "Blue",
          leftUnits: 2,
          rightLabel: "Gold",
          rightUnits: 3,
          totalValue: 25,
          showTotalBrace: false,
          showUnitValue: true,
          highlightRight: true,
          equation: "3 × 5 = 15",
        },
      },
    ],
  },
};

export function pickText(text: LocalizedText, locale: Locale): string {
  return locale === "id" ? text.id : text.en;
}
