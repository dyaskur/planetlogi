import type { Locale } from "@planetlogi/i18n";

const ONES_ID = [
  "nol",
  "satu",
  "dua",
  "tiga",
  "empat",
  "lima",
  "enam",
  "tujuh",
  "delapan",
  "sembilan",
];

const ORDINALS_ID: Record<number, string> = {
  1: "pertama",
  2: "kedua",
  3: "ketiga",
  4: "keempat",
  5: "kelima",
  6: "keenam",
  7: "ketujuh",
  8: "kedelapan",
  9: "kesembilan",
  10: "kesepuluh",
};

const ONES_EN = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS_EN = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

const ORDINALS_EN: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  6: "sixth",
  7: "seventh",
  8: "eighth",
  9: "ninth",
  10: "tenth",
  11: "eleventh",
  12: "twelfth",
};

export function numberToWordsId(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 10) return ONES_ID[n]!;
  if (n === 10) return "sepuluh";
  if (n === 11) return "sebelas";
  if (n < 20) return `${ONES_ID[n - 10]!} belas`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return rem === 0 ? `${ONES_ID[tens]!} puluh` : `${ONES_ID[tens]!} puluh ${ONES_ID[rem]!}`;
  }
  if (n < 200) {
    const rem = n - 100;
    return rem === 0 ? "seratus" : `seratus ${numberToWordsId(rem)}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    return rem === 0
      ? `${ONES_ID[hundreds]!} ratus`
      : `${ONES_ID[hundreds]!} ratus ${numberToWordsId(rem)}`;
  }
  if (n < 2000) {
    const rem = n - 1000;
    return rem === 0 ? "seribu" : `seribu ${numberToWordsId(rem)}`;
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    return rem === 0
      ? `${numberToWordsId(thousands)} ribu`
      : `${numberToWordsId(thousands)} ribu ${numberToWordsId(rem)}`;
  }
  return String(n);
}

export function numberToWordsEn(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 20) return ONES_EN[n]!;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const rem = n % 10;
    return rem === 0 ? TENS_EN[tens]! : `${TENS_EN[tens]!}-${ONES_EN[rem]!}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    return rem === 0
      ? `${ONES_EN[hundreds]!} hundred`
      : `${ONES_EN[hundreds]!} hundred ${numberToWordsEn(rem)}`;
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    return rem === 0
      ? `${numberToWordsEn(thousands)} thousand`
      : `${numberToWordsEn(thousands)} thousand ${numberToWordsEn(rem)}`;
  }
  return String(n);
}

function capitalize(text: string): string {
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function numberWords(n: number, locale: Locale): string {
  return locale === "id" ? numberToWordsId(n) : numberToWordsEn(n);
}

function digitsSpoken(digits: string, locale: Locale): string {
  return digits
    .split("")
    .map((d) => numberWords(Number(d), locale))
    .join(" ");
}

function verbalizeTime(hoursRaw: string, minsRaw: string, locale: Locale): string {
  const h = Number(hoursRaw);
  const m = Number(minsRaw);
  if (locale === "id") {
    const hWord = numberToWordsId(h);
    if (m === 0) return `${hWord} tepat`;
    if (m < 10) return `${hWord} lewat ${numberToWordsId(m)}`;
    return `${hWord} ${numberToWordsId(m)}`;
  }
  const hWord = numberToWordsEn(h);
  if (m === 0) return `${hWord} o'clock`;
  if (m < 10) return `${hWord} oh ${numberToWordsEn(m)}`;
  return `${hWord} ${numberToWordsEn(m)}`;
}

function verbalizeFractionEn(num: string, den: string): string {
  if (num === "1" && den === "2") return "one half";
  if (num === "1" && den === "4") return "one quarter";
  if (num === "3" && den === "4") return "three quarters";
  if (num === "1" && den === "3") return "one third";
  return `${numberToWordsEn(Number(num))} over ${numberToWordsEn(Number(den))}`;
}

function unitWord(unit: string, value: number, locale: Locale): string {
  if (locale === "id") {
    if (unit === "km") return "kilometer";
    if (unit === "cm") return "sentimeter";
    return unit;
  }
  if (unit === "km") return value === 1 ? "kilometer" : "kilometers";
  if (unit === "cm") return value === 1 ? "centimeter" : "centimeters";
  return unit;
}

/**
 * Converts on-screen narration text into unambiguous speech text for neural TTS.
 * Keeps on-screen text untouched; only changes tokens a voice engine can misread
 * (clock times, decimals/units, currency thousands, math operators, fractions,
 * remainders, ordinals, acronyms, standalone counts, and Indonesian digits).
 */
export function verbalizeForSpeech(screenText: string, locale: Locale): string {
  const trimmed = screenText.trim();
  if (!trimmed) return "";

  // Standalone integer counts (e.g., "7", "14", "0") must be spoken in the target language.
  if (/^\d+$/.test(trimmed)) {
    return capitalize(numberWords(Number(trimmed), locale));
  }

  const startedWithDigit = /^\d/.test(trimmed);
  let out = trimmed;

  // 1. Clock times (e.g. 09:05, 09:35, 3:30, 11:00)
  out = out.replace(
    /\b(\d{1,2}):(\d{2})\b(\s+(?:tepat|o'clock)\b)?/gi,
    (_, h: string, m: string, existingSuffix?: string) => {
      const spoken = verbalizeTime(h, m, locale);
      if (existingSuffix && Number(m) === 0) return spoken;
      return existingSuffix ? `${spoken}${existingSuffix}` : spoken;
    }
  );

  // 2. Currency and thousands separators (must run before decimal rules)
  if (locale === "id") {
    out = out.replace(/\bRp\s*(\d{1,3}(?:\.\d{3})+)\b/g, (_, digits: string) => {
      const value = Number(digits.replaceAll(".", ""));
      return `${numberToWordsId(value)} rupiah`;
    });
    out = out.replace(/\b(\d{1,3}(?:\.\d{3})+)\b/g, (_, digits: string) =>
      numberToWordsId(Number(digits.replaceAll(".", "")))
    );
  } else {
    out = out.replace(/\b(One)\s+1,000-rupiah\b/g, "One thousand-rupiah");
    out = out.replace(/\b(\d{1,3}(?:,\d{3})+)-rupiah\b/gi, (_, digits: string) => {
      const value = Number(digits.replaceAll(",", ""));
      return `${numberToWordsEn(value)} rupiah`;
    });
    out = out.replace(/\b(\d+)-rupiah\b/gi, (_, digits: string) => {
      const value = Number(digits);
      return `${numberToWordsEn(value)} rupiah`;
    });
    out = out.replace(/\b(\d{1,3}(?:,\d{3})+)\b/g, (_, digits: string) =>
      numberToWordsEn(Number(digits.replaceAll(",", "")))
    );
  }

  // 3. Decimals with optional km/cm unit (e.g. 2,4 km / 2.4 km)
  if (locale === "id") {
    out = out.replace(/\b(\d+),(\d+)(?:\s+(km|cm)\b)?/g, (_, whole: string, frac: string, unit?: string) => {
      const base = `${numberToWordsId(Number(whole))} koma ${digitsSpoken(frac, "id")}`;
      return unit ? `${base} ${unitWord(unit, 2, "id")}` : base;
    });
  } else {
    out = out.replace(/\b(\d+)\.(\d+)(?:\s+(km|cm)\b)?/g, (_, whole: string, frac: string, unit?: string) => {
      const base = `${numberToWordsEn(Number(whole))} point ${digitsSpoken(frac, "en")}`;
      return unit ? `${base} ${unitWord(unit, 2, "en")}` : base;
    });
  }

  // 4. Whole-number units (e.g. 5 km, 14 cm)
  out = out.replace(/\b(\d+)\s+(km|cm)\b/g, (_, raw: string, unit: string) => {
    const n = Number(raw);
    const num = locale === "id" ? numberToWordsId(n) : raw;
    return `${num} ${unitWord(unit, n, locale)}`;
  });

  // 5. Division remainders (2 R 5 / 2 sisa 5)
  if (locale === "en") {
    out = out.replace(/\b(\d+)\s+R\s+(\d+)\b/g, (_, q: string, r: string) =>
      `${numberToWordsEn(Number(q))} remainder ${numberToWordsEn(Number(r))}`
    );
  } else {
    out = out.replace(/\b(\d+)\s+sisa\s+(\d+)\b/g, (_, q: string, r: string) =>
      `${numberToWordsId(Number(q))} sisa ${numberToWordsId(Number(r))}`
    );
  }

  // 6. Fractions (matching Go VerbalizeMath)
  out = out.replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (_, num: string, den: string) =>
    locale === "id"
      ? `${numberToWordsId(Number(num))} per ${numberToWordsId(Number(den))}`
      : verbalizeFractionEn(num, den)
  );

  // 7. Ordinals (ke-4 / 4th)
  if (locale === "id") {
    out = out.replace(/\bke-(\d+)\b/gi, (_, raw: string) => {
      const n = Number(raw);
      return ORDINALS_ID[n] ?? `ke ${numberToWordsId(n)}`;
    });
  } else {
    out = out.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_, raw: string) => {
      const n = Number(raw);
      return ORDINALS_EN[n] ?? `${raw}th`;
    });
  }

  // 8. Signed button / step markers: (+1), (−1), +1, −1
  out = out.replace(/\(\+(\d+)\)/g, (_, raw: string) =>
    locale === "id" ? `(tambah ${numberToWordsId(Number(raw))})` : `(plus ${numberToWordsEn(Number(raw))})`
  );
  out = out.replace(/\([−-](\d+)\)/g, (_, raw: string) =>
    locale === "id" ? `(kurang ${numberToWordsId(Number(raw))})` : `(minus ${numberToWordsEn(Number(raw))})`
  );
  out = out.replace(/(^|[\s(])\+(\d+)\b/g, (_, lead: string, raw: string) =>
    locale === "id" ? `${lead}tambah ${numberToWordsId(Number(raw))}` : `${lead}plus ${numberToWordsEn(Number(raw))}`
  );
  out = out.replace(/(^|[\s(])−(\d+)\b/g, (_, lead: string, raw: string) =>
    locale === "id" ? `${lead}kurang ${numberToWordsId(Number(raw))}` : `${lead}minus ${numberToWordsEn(Number(raw))}`
  );

  // 9. Binary math operators (matching Go VerbalizeMath)
  const opWords: Record<string, string> =
    locale === "id"
      ? { "+": "ditambah", "-": "dikurangi", "−": "dikurangi", "×": "dikali", "*": "dikali", "÷": "dibagi", "=": "sama dengan" }
      : { "+": "plus", "-": "minus", "−": "minus", "×": "times", "*": "times", "÷": "divided by", "=": "equals" };

  if (locale === "id") {
    out = out.replace(/\s*=\s*\?/g, " sama dengan berapa");
  } else {
    out = out.replace(/\s*=\s*\?/g, " equals what");
  }

  const binaryOpRe = /(\d)(\s*[+−×*÷=]\s*|\s+-\s+)(\d)/;
  while (binaryOpRe.test(out)) {
    out = out.replace(binaryOpRe, (_, left: string, op: string, right: string) => {
      const word = opWords[op.trim()] ?? op.trim();
      return `${left} ${word} ${right}`;
    });
  }

  out = out
    .replaceAll(" + ", ` ${opWords["+"]} `)
    .replaceAll(" − ", ` ${opWords["−"]} `)
    .replaceAll(" × ", ` ${opWords["×"]} `)
    .replaceAll(" ÷ ", ` ${opWords["÷"]} `)
    .replaceAll(" = ", ` ${opWords["="]} `);

  // 10. Acronyms that neural voices can misread as words or in the wrong language
  if (locale === "id") {
    out = out.replace(/\bKPK\b/g, "Ka Pe Ka");
  } else {
    out = out.replace(/\bLCM\b/g, "L C M");
  }

  // 11. Remaining bare integers in Indonesian sentences so ElevenLabs never slips into English digits
  if (locale === "id") {
    out = out.replace(/\b(\d+)\b/g, (_, raw: string) => numberToWordsId(Number(raw)));
  }

  // Clean accidental double spaces and restore sentence-start capitalization when digits started a sentence.
  out = out.replace(/\s{2,}/g, " ").trim();
  if (startedWithDigit) {
    out = capitalize(out);
  }
  out = out.replace(/([.!?]\s+)([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  return out;
}
