import type { Locale } from "@planetlogi/i18n";
import type { TopicHeatmapCell } from "@planetlogi/api-client";

export interface GradeSkillOption {
  skillCode: string;
  label: string;
}

interface SkillEntry {
  skillCode: string;
  en: string;
  id: string;
}

// Authoritative Grade 1-6 curriculum skill codes aligned directly with
// apps/api/internal/mathengine/templates*.go. Never synthesize identifiers.
export const GRADE_SKILL_OPTIONS: Record<number, readonly SkillEntry[]> = {
  1: [
    { skillCode: "num-add-within-20", en: "Addition within 20", id: "Penjumlahan sampai 20" },
    { skillCode: "num-sub-within-20", en: "Subtraction within 20", id: "Pengurangan sampai 20" },
    { skillCode: "num-place-value-100", en: "Place Value (Tens & Ones)", id: "Nilai Tempat (Puluhan & Satuan)" },
    { skillCode: "hots-look-for-patterns-g1", en: "Star Number Patterns", id: "Pola Bilangan Bintang" },
    { skillCode: "num-ordinal-position", en: "Ordinal Position", id: "Bilangan Urut (Ordinal)" },
  ],
  2: [
    { skillCode: "num-add-1000", en: "Addition within 1,000", id: "Penjumlahan sampai 1.000" },
    { skillCode: "num-sub-1000", en: "Subtraction within 1,000", id: "Pengurangan sampai 1.000" },
    { skillCode: "num-mul-2-3-4-5-10", en: "Multiplication Tables (2-5, 10)", id: "Perkalian 2-5 & 10" },
    { skillCode: "num-div-equal-sharing", en: "Equal Sharing Division", id: "Pembagian Sama Rata" },
    { skillCode: "wp-bar-model-compare", en: "Comparison Bar Models", id: "Model Batang Perbandingan" },
    { skillCode: "frac-intro-compare", en: "Comparing Unit Fractions", id: "Membandingkan Pecahan Satuan" },
    { skillCode: "frac-write", en: "Writing Fractions", id: "Menulis Pecahan" },
    { skillCode: "measure-length-m-cm", en: "Length (m & cm)", id: "Panjang (m & cm)" },
    { skillCode: "measure-elapsed-minutes", en: "Elapsed Minutes", id: "Selisih Waktu (Menit)" },
    { skillCode: "wp-add-sub-two-step", en: "Two-Step Word Problems", id: "Soal Cerita Dua Langkah" },
  ],
  3: [
    { skillCode: "num-mul-6-7-8-9", en: "Multiplication Tables (6-9)", id: "Perkalian 6-9" },
    { skillCode: "num-div-remainder", en: "Division with Remainders", id: "Pembagian dengan Sisa" },
    { skillCode: "geo-area-perimeter-rect", en: "Area & Perimeter of Rectangles", id: "Luas & Keliling Persegi Panjang" },
    { skillCode: "frac-add-like", en: "Adding Related Fractions", id: "Penjumlahan Pecahan" },
    { skillCode: "num-add-4digit", en: "4-Digit Addition & Subtraction", id: "Penjumlahan & Pengurangan 4 Digit" },
    { skillCode: "measure-mass-kg-g", en: "Mass (kg & g)", id: "Massa (kg & g)" },
    { skillCode: "wp-sum-difference", en: "Sum & Difference Problems", id: "Soal Jumlah & Selisih" },
    { skillCode: "num-identify-multiples", en: "Identifying Multiples", id: "Mengenal Kelipatan" },
  ],
  4: [
    { skillCode: "num-factors-multiples", en: "Factors & Multiples (LCM/GCF)", id: "Faktor & Kelipatan (KPK/FPB)" },
    { skillCode: "dec-add-sub", en: "Adding Decimals", id: "Penjumlahan Desimal" },
    { skillCode: "frac-of-set", en: "Fraction of a Set", id: "Pecahan dari Sekumpulan Benda" },
    { skillCode: "hots-work-backwards", en: "Working Backwards Strategy", id: "Strategi Bekerja Mundur" },
    { skillCode: "num-mul-2digit", en: "2-Digit Multiplication", id: "Perkalian 2 Digit" },
    { skillCode: "dec-mul-whole", en: "Multiplying Decimals by 10", id: "Perkalian Desimal dengan 10" },
    { skillCode: "frac-mixed-to-improper", en: "Mixed to Improper Fractions", id: "Pecahan Campuran ke Biasa" },
    { skillCode: "geo-triangle-angles", en: "Angles in a Triangle", id: "Sudut pada Segitiga" },
    { skillCode: "num-div-quotient-remainder", en: "Quotient & Remainder", id: "Hasil Bagi & Sisa" },
  ],
  5: [
    { skillCode: "pct-discount", en: "Percentage & Discounts", id: "Persentase & Diskon" },
    { skillCode: "ratio-two-quantities", en: "Ratio Bar-Model Problems", id: "Soal Rasio Model Batang" },
    { skillCode: "geo-volume-cuboid", en: "Volume of Cuboids", id: "Volume Balok" },
    { skillCode: "data-average", en: "Average (Mean)", id: "Rata-rata (Mean)" },
    { skillCode: "frac-add-unlike", en: "Adding Unlike Fractions", id: "Penjumlahan Pecahan Beda Penyebut" },
    { skillCode: "geo-triangle-area", en: "Area of Triangles", id: "Luas Segitiga" },
    { skillCode: "rate-volume-time", en: "Volume Rate & Time", id: "Debit Volume & Waktu" },
  ],
  6: [
    { skillCode: "alg-linear-eq", en: "Simple Linear Algebra", id: "Aljabar Linear Dasar" },
    { skillCode: "rate-speed-dst", en: "Speed, Distance & Time", id: "Kecepatan, Jarak & Waktu" },
    { skillCode: "geo-circles", en: "Circumference of Circles", id: "Keliling Lingkaran" },
    { skillCode: "hots-make-supposition", en: "Supposition Method", id: "Metode Pengandaian" },
    { skillCode: "frac-divide", en: "Dividing Fractions", id: "Pembagian Pecahan" },
    { skillCode: "geo-circle-area", en: "Area of Circles", id: "Luas Lingkaran" },
    { skillCode: "pct-original-price", en: "Original Price from Discount", id: "Harga Awal dari Diskon" },
    { skillCode: "wp-constant-age-diff", en: "Constant Age Difference", id: "Selisih Usia Tetap" },
  ],
};

export function resolveGradeSkills(
  grade: number,
  locale: Locale,
  cells?: TopicHeatmapCell[]
): GradeSkillOption[] {
  if (cells && cells.length > 0) {
    const seen = new Set<string>();
    const fromCells: GradeSkillOption[] = [];
    for (const cell of cells) {
      if (!cell.skillCode || seen.has(cell.skillCode)) continue;
      seen.add(cell.skillCode);
      fromCells.push({
        skillCode: cell.skillCode,
        label: cell.skillName || cell.skillCode,
      });
    }
    if (fromCells.length > 0) {
      return fromCells;
    }
  }
  const fallback = GRADE_SKILL_OPTIONS[grade] ?? GRADE_SKILL_OPTIONS[1] ?? [];
  return fallback.map((entry) => ({
    skillCode: entry.skillCode,
    label: locale === "id" ? entry.id : entry.en,
  }));
}
