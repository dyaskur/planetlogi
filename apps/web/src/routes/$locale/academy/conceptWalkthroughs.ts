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
          leftLabel: "Blue",
          leftUnits: 2,
          rightLabel: "Gold",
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
