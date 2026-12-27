import type { Locale } from "@planetlogi/i18n";

export type LocalizedText = { en: string; id: string };

export type NumberLineStepVisual = {
  kind: "number_line";
  min: number;
  max: number;
  start: number;
  hopsShown: number;
  totalHops?: number;
  stepDelta?: number;
  revealEnd: boolean;
  equation: WalkthroughEquation;
};

export type WalkthroughLabel = string | LocalizedText;
export type WalkthroughEquation = string | LocalizedText;

export type BarModelStepVisual = {
  kind: "bar_model";
  firstLabel: WalkthroughLabel;
  firstValue: number;
  secondLabel: WalkthroughLabel;
  extraValue: number;
  showSecondBar: boolean;
  showDifference: boolean;
  revealTotal: boolean;
  equation: WalkthroughEquation;
};

export type RatioUnitsStepVisual = {
  kind: "ratio_units";
  leftLabel: WalkthroughLabel;
  leftUnits: number;
  rightLabel: WalkthroughLabel;
  rightUnits: number;
  totalValue: number;
  showTotalBrace: boolean;
  showUnitValue: boolean;
  highlightRight: boolean;
  equation: WalkthroughEquation;
};

export type WalkthroughVisual =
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
          leftLabel: { en: "Blue", id: "Biru" },
          leftUnits: 2,
          rightLabel: { en: "Gold", id: "Emas" },
          rightUnits: 3,
          totalValue: 25,
          showTotalBrace: true,
          showUnitValue: false,
          highlightRight: false,
          equation: "(2 + 3) unit = 25",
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
          leftLabel: { en: "Blue", id: "Biru" },
          leftUnits: 2,
          rightLabel: { en: "Gold", id: "Emas" },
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
          leftLabel: { en: "Blue", id: "Biru" },
          leftUnits: 2,
          rightLabel: { en: "Gold", id: "Emas" },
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
  "g1-sp-l1": {
    lessonCode: "g1-sp-l1",
    problem: {
      en: "Siti has 12 space stickers and shares 3 stickers with her friend. How many stickers are left?",
      id: "Siti punya 12 stiker antariksa lalu berbagi 3 stiker kepada temannya. Berapa stiker yang tersisa?",
    },
    steps: [
      {
        title: { en: "1. Start at 12", id: "1. Mulai dari 12" },
        caption: {
          en: "Mark 12 on the number line as our starting stickers.",
          id: "Tandai angka 12 pada garis bilangan sebagai jumlah stiker awal.",
        },
        visual: { kind: "number_line", min: 7, max: 14, start: 12, hopsShown: 0, totalHops: 3, stepDelta: -1, revealEnd: false, equation: "12 − 3 = ?" },
      },
      {
        title: { en: "2. Count back 2 steps", id: "2. Hitung mundur 2 langkah" },
        caption: {
          en: "Hop backwards one by one: 11, then 10.",
          id: "Lompat mundur satu per satu: 11, lalu 10.",
        },
        visual: { kind: "number_line", min: 7, max: 14, start: 12, hopsShown: 2, totalHops: 3, stepDelta: -1, revealEnd: false, equation: "12 − 2 = 10" },
      },
      {
        title: { en: "3. Land on 9", id: "3. Berhenti di angka 9" },
        caption: {
          en: "One more step back lands on 9. There are 9 stickers left!",
          id: "Satu langkah mundur lagi berhenti di 9. Sisa 9 stiker!",
        },
        visual: { kind: "number_line", min: 7, max: 14, start: 12, hopsShown: 3, totalHops: 3, stepDelta: -1, revealEnd: true, equation: "12 − 3 = 9" },
      },
    ],
  },
  "g2-a1k-l1": {
    lessonCode: "g2-a1k-l1",
    problem: {
      en: "A cargo pod delivers 140 rocks in the morning and 60 more in the afternoon. How many rocks in total?",
      id: "Kapsul mengirim 140 batu di pagi hari dan 60 lagi di sore hari. Berapa total batu?",
    },
    steps: [
      {
        title: { en: "1. Show morning delivery", id: "1. Gambar pengiriman pagi" },
        caption: { en: "Draw a bar for 140 moon rocks.", id: "Gambar batang untuk 140 batu bulan." },
        visual: { kind: "bar_model", firstLabel: { en: "Morning", id: "Pagi" }, firstValue: 140, secondLabel: { en: "Total", id: "Total" }, extraValue: 60, showSecondBar: false, showDifference: false, revealTotal: false, equation: "140 + 60 = ?" },
      },
      {
        title: { en: "2. Add afternoon rocks", id: "2. Tambahkan pengiriman sore" },
        caption: { en: "Add 60 more rocks next to the morning amount.", id: "Tambahkan 60 batu untuk pengiriman sore hari." },
        visual: { kind: "bar_model", firstLabel: { en: "Morning", id: "Pagi" }, firstValue: 140, secondLabel: { en: "Total", id: "Total" }, extraValue: 60, showSecondBar: true, showDifference: true, revealTotal: false, equation: "140 + 60 = ?" },
      },
      {
        title: { en: "3. Combine both parts", id: "3. Gabungkan kedua bagian" },
        caption: { en: "140 + 60 makes 200 moon rocks!", id: "140 + 60 menjadi 200 batu bulan!" },
        visual: { kind: "bar_model", firstLabel: { en: "Morning", id: "Pagi" }, firstValue: 140, secondLabel: { en: "Total", id: "Total" }, extraValue: 60, showSecondBar: true, showDifference: true, revealTotal: true, equation: "140 + 60 = 200" },
      },
    ],
  },
  "g3-md-l1": {
    lessonCode: "g3-md-l1",
    problem: {
      en: "14 star crystals are packed into boxes of 4. How many full boxes and leftover crystals are there?",
      id: "14 kristal bintang dikemas ke kotak isi 4. Berapa kotak penuh dan kristal sisanya?",
    },
    steps: [
      {
        title: { en: "1. Group by 4", id: "1. Kelompokkan per 4" },
        caption: { en: "Start at 0 and count groups of 4: 4, 8, 12.", id: "Mulai dari 0 dan hitung lompat 4: 4, 8, 12." },
        visual: { kind: "number_line", min: 0, max: 14, start: 0, hopsShown: 3, totalHops: 3, stepDelta: 4, revealEnd: true, equation: "3 × 4 = 12" },
      },
      {
        title: { en: "2. Count the remainder", id: "2. Hitung sisanya" },
        caption: { en: "From 12 to 14 there are 2 crystals left over.", id: "Dari 12 ke 14 masih tersisa 2 kristal." },
        visual: { kind: "number_line", min: 0, max: 14, start: 12, hopsShown: 2, totalHops: 2, stepDelta: 1, revealEnd: true, equation: { en: "14 ÷ 4 = 3 R 2", id: "14 ÷ 4 = 3 sisa 2" } },
      },
    ],
  },
  "g3-fr-l1": {
    lessonCode: "g3-fr-l1",
    problem: {
      en: "Simplify 6/8 using equal parts.",
      id: "Sederhanakan pecahan 6/8 menggunakan bagian yang sama.",
    },
    steps: [
      {
        title: { en: "1. Group numerator and denominator", id: "1. Bagi pembilang dan penyebut" },
        caption: { en: "Both 6 and 8 divide evenly by 2.", id: "Baik 6 maupun 8 habis dibagi 2." },
        visual: { kind: "ratio_units", leftLabel: { en: "Top", id: "Pembilang" }, leftUnits: 3, rightLabel: { en: "Bottom", id: "Penyebut" }, rightUnits: 4, totalValue: 14, showTotalBrace: true, showUnitValue: true, highlightRight: false, equation: "6 ÷ 2 = 3 ; 8 ÷ 2 = 4" },
      },
      {
        title: { en: "2. Simplest form", id: "2. Bentuk paling sederhana" },
        caption: { en: "6/8 simplifies to 3/4!", id: "6/8 disederhanakan menjadi 3/4!" },
        visual: { kind: "ratio_units", leftLabel: { en: "Top", id: "Pembilang" }, leftUnits: 3, rightLabel: { en: "Bottom", id: "Penyebut" }, rightUnits: 4, totalValue: 14, showTotalBrace: false, showUnitValue: true, highlightRight: true, equation: "6/8 = 3/4" },
      },
    ],
  },
  "g4-fm-l1": {
    lessonCode: "g4-fm-l1",
    problem: {
      en: "Two beacons flash every 4 minutes and 6 minutes. When do they flash together again?",
      id: "Dua suar berkedip tiap 4 menit dan 6 menit. Kapan keduanya berkedip bersamaan lagi?",
    },
    steps: [
      {
        title: { en: "1. List multiples of 4", id: "1. Kelipatan 4" },
        caption: { en: "Hop forward in 4s from 0: 4, 8, 12.", id: "Lompat maju 4 dari 0: 4, 8, 12." },
        visual: { kind: "number_line", min: 0, max: 12, start: 0, hopsShown: 3, totalHops: 3, stepDelta: 4, revealEnd: true, equation: "4, 8, 12" },
      },
      {
        title: { en: "2. List multiples of 6", id: "2. Kelipatan 6" },
        caption: { en: "Hop forward in 6s from 0: 6, 12. The first match is 12!", id: "Lompat maju 6 dari 0: 6, 12. Pertemuan pertama adalah 12!" },
        visual: { kind: "number_line", min: 0, max: 12, start: 0, hopsShown: 2, totalHops: 2, stepDelta: 6, revealEnd: true, equation: { en: "LCM(4, 6) = 12", id: "KPK(4, 6) = 12" } },
      },
    ],
  },
  "g4-fr-l1": {
    lessonCode: "g4-fr-l1",
    problem: {
      en: "Convert 11/4 into a mixed number.",
      id: "Ubah 11/4 menjadi bilangan campuran.",
    },
    steps: [
      {
        title: { en: "1. Count full groups of 4", id: "1. Hitung kelompok penuh 4" },
        caption: { en: "Two full groups of 4 use 8 quarters.", id: "Dua kelompok penuh berisi 8 seperempat." },
        visual: { kind: "number_line", min: 0, max: 12, start: 0, hopsShown: 2, totalHops: 2, stepDelta: 4, revealEnd: true, equation: "2 × 4 = 8" },
      },
      {
        title: { en: "2. Add the remainder", id: "2. Tambahkan sisanya" },
        caption: { en: "11 − 8 = 3 quarters left, so 11/4 = 2 3/4!", id: "11 − 8 = 3 sisa, sehingga 11/4 = 2 3/4!" },
        visual: { kind: "number_line", min: 0, max: 12, start: 8, hopsShown: 3, totalHops: 3, stepDelta: 1, revealEnd: true, equation: "11/4 = 2 3/4" },
      },
    ],
  },
  "g5-pct-l1": {
    lessonCode: "g5-pct-l1",
    problem: {
      en: "A telescope costs 200 Astro Coins with a 20% discount. What is the discount and sale price?",
      id: "Sebuah teleskop berharga 200 Koin Astro dengan diskon 20%. Berapa diskon dan harga akhirnya?",
    },
    steps: [
      {
        title: { en: "1. Split 100% into 5 parts", id: "1. Bagi 100% menjadi 5 bagian" },
        caption: { en: "20% is 1 out of 5 equal parts of 200 coins.", id: "20% adalah 1 dari 5 bagian sama besar dari 200 koin." },
        visual: { kind: "ratio_units", leftLabel: { en: "Off", id: "Diskon" }, leftUnits: 1, rightLabel: { en: "Pay", id: "Bayar" }, rightUnits: 4, totalValue: 200, showTotalBrace: true, showUnitValue: true, highlightRight: false, equation: "20% = 200 ÷ 5 = 40" },
      },
      {
        title: { en: "2. Compute the sale price", id: "2. Hitung harga akhir" },
        caption: { en: "Pay the remaining 4 parts: 4 × 40 = 160 Astro Coins!", id: "Bayar 4 bagian tersisa: 4 × 40 = 160 Koin Astro!" },
        visual: { kind: "ratio_units", leftLabel: { en: "Off", id: "Diskon" }, leftUnits: 1, rightLabel: { en: "Pay", id: "Bayar" }, rightUnits: 4, totalValue: 200, showTotalBrace: false, showUnitValue: true, highlightRight: true, equation: "200 − 40 = 160" },
      },
    ],
  },
  "g6-as-l1": {
    lessonCode: "g6-as-l1",
    problem: {
      en: "Solve for x: 2x + 4 = 14.",
      id: "Tentukan nilai x: 2x + 4 = 14.",
    },
    steps: [
      {
        title: { en: "1. Remove 4 from both sides", id: "1. Kurangi 4 dari kedua ruas" },
        caption: { en: "Subtracting 4 leaves 2x = 10.", id: "Mengurangi 4 menyisakan 2x = 10." },
        visual: { kind: "bar_model", firstLabel: "2x", firstValue: 10, secondLabel: "2x + 4", extraValue: 4, showSecondBar: true, showDifference: true, revealTotal: true, equation: "2x = 14 − 4 = 10" },
      },
      {
        title: { en: "2. Divide by 2", id: "2. Bagi dengan 2" },
        caption: { en: "Each x is half of 10, so x = 5!", id: "Nilai satu x adalah setengah dari 10, jadi x = 5!" },
        visual: { kind: "ratio_units", leftLabel: "x", leftUnits: 1, rightLabel: "x", rightUnits: 1, totalValue: 10, showTotalBrace: true, showUnitValue: true, highlightRight: false, equation: "x = 10 ÷ 2 = 5" },
      },
    ],
  },
  "g6-sm-l1": {
    lessonCode: "g6-sm-l1",
    problem: {
      en: "A shuttle travels at 60 km/h for 3 hours. How far does it fly?",
      id: "Pesawat terbang 60 km/jam selama 3 jam. Berapa jarak yang ditempuh?",
    },
    steps: [
      {
        title: { en: "1. Draw 3 equal hours", id: "1. Gambar 3 jam sama besar" },
        caption: { en: "Each hour covers 60 km.", id: "Setiap 1 jam menempuh 60 km." },
        visual: { kind: "ratio_units", leftLabel: { en: "1 h", id: "1 jam" }, leftUnits: 1, rightLabel: { en: "2 h", id: "2 jam" }, rightUnits: 2, totalValue: 180, showTotalBrace: false, showUnitValue: true, highlightRight: false, equation: { en: "1 h = 60 km", id: "1 jam = 60 km" } },
      },
      {
        title: { en: "2. Multiply speed × time", id: "2. Kalikan kecepatan × waktu" },
        caption: { en: "3 × 60 km = 180 km total distance!", id: "3 × 60 km = 180 km jarak total!" },
        visual: { kind: "ratio_units", leftLabel: { en: "1 h", id: "1 jam" }, leftUnits: 1, rightLabel: { en: "2 h", id: "2 jam" }, rightUnits: 2, totalValue: 180, showTotalBrace: true, showUnitValue: true, highlightRight: false, equation: "60 × 3 = 180 km" },
      },
    ],
  },
};

const SPOKEN_SYMBOLS: Record<string, LocalizedText> = {
  "+": { en: "plus", id: "tambah" },
  "−": { en: "minus", id: "kurang" },
  "×": { en: "times", id: "kali" },
  "÷": { en: "divided by", id: "dibagi" },
  "=": { en: "equals", id: "sama dengan" },
};

/** Device voices often skip or misread math symbols, so spell them out. */
export function spokenText(text: string, locale: Locale): string {
  return text.replace(/\s*([+−×÷=])\s*/g, (_, symbol: string) => ` ${pickText(SPOKEN_SYMBOLS[symbol]!, locale)} `);
}

export function pickText(text: LocalizedText, locale: Locale): string {
  return locale === "id" ? text.id : text.en;
}
