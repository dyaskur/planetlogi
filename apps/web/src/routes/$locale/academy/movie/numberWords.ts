import type { Locale } from "@planetlogi/i18n";

const WORDS: Record<Locale, string[]> = {
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
  id: ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"],
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A number from 0 to 10 in words. */
export const word = (locale: Locale, n: number) => WORDS[locale][n]!;
export const Word = (locale: Locale, n: number) => capital(word(locale, n));
/** "One, two, three" */
export const listed = (locale: Locale, n: number) => capital(WORDS[locale].slice(1, n + 1).join(", "));
