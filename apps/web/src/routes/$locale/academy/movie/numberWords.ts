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

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A number from 0 to 20 in words. */
export const word = (locale: Locale, n: number) => WORDS[locale][n]!;
export const Word = (locale: Locale, n: number) => capital(word(locale, n));
/** "One, two, three" */
export const listed = (locale: Locale, n: number) => capital(WORDS[locale].slice(1, n + 1).join(", "));
