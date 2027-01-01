import type { Locale } from "@planetlogi/i18n";

const WORDS: Record<Locale, string[]> = {
  en: [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
  ],
  id: [
    "nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh",
    "sebelas", "dua belas", "tiga belas", "empat belas", "lima belas", "enam belas", "tujuh belas", "delapan belas", "sembilan belas", "dua puluh",
  ],
};

const ORDINAL_WORDS: Record<Locale, string[]> = {
  en: [
    "", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
  ],
  id: [
    "", "pertama", "kedua", "ketiga", "keempat", "kelima", "keenam", "ketujuh", "kedelapan", "kesembilan", "kesepuluh",
  ],
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A number from 0 to 20 in words. */
export const word = (locale: Locale, n: number) => WORDS[locale][n]!;
export const Word = (locale: Locale, n: number) => capital(word(locale, n));
/** "One, two, three" */
export const listed = (locale: Locale, n: number) => capital(WORDS[locale].slice(1, n + 1).join(", "));
/** Short ordinal badge from 1 to 10: "1st".."10th" (en) or "ke-1".."ke-10" (id). */
export const ordinalBadge = (locale: Locale, n: number) => {
  if (locale === "id") return `ke-${n}`;
  const suffix = n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th";
  return `${n}${suffix}`;
};
/** Ordinal word from 1 to 10: "first".."tenth" (en) or "pertama".."kesepuluh" (id). */
export const ordinalWord = (locale: Locale, n: number) => ORDINAL_WORDS[locale][n]!;
export const OrdinalWord = (locale: Locale, n: number) => capital(ordinalWord(locale, n));
