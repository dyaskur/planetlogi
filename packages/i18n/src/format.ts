import type { Locale } from "./config";

const INTL_LOCALE_MAP: Record<Locale, string> = {
  en: "en-US",
  id: "id-ID",
};

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALE_MAP[locale]).format(value);
}

export function formatDecimal(value: number, locale: Locale, maxFractionDigits = 2): string {
  return new Intl.NumberFormat(INTL_LOCALE_MAP[locale], {
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

export function formatCurrency(amount: number, locale: Locale): string {
  if (locale === "id") {
    return new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(amount);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats an ISO date ("YYYY-MM-DD") or Date instance as a short localized date
 * such as "Dec 28, 2026" (en) or "28 Des 2026" (id) in UTC so calendar dates do
 * not shift across timezones.
 */
export function formatShortDate(value: string | Date, locale: Locale): string {
  const date =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
      ? new Date(`${value.trim()}T00:00:00Z`)
      : typeof value === "string"
        ? new Date(value)
        : value;
  if (Number.isNaN(date.getTime())) {
    return typeof value === "string" ? value : "";
  }
  return new Intl.DateTimeFormat(INTL_LOCALE_MAP[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Formats a "HH:MM" clock time: "08:00" (en) or "08.00" (id). */
export function formatClockTime(value: string, locale: Locale): string {
  return locale === "id" ? value.replace(":", ".") : value;
}

/** Formats an ISO date ("YYYY-MM-DD") without the year, such as "Dec 25" (en) or "25 Des" (id). */
export function formatDayMonth(value: string, locale: Locale): string {
  const date = new Date(`${value.trim()}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(INTL_LOCALE_MAP[locale], {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Formats two ISO dates as one range. The year is written once when both dates share it:
 * "21 Des – 27 Des 2026", but "28 Des 2026 – 3 Jan 2027".
 */
export function formatDateRange(start: string, end: string, locale: Locale): string {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const first = sameYear ? formatDayMonth(start, locale) : formatShortDate(start, locale);
  return `${first} – ${formatShortDate(end, locale)}`;
}

/**
 * Formats a "YYYY-MM" month key as a localized month and year label
 * such as "December 2026" (en) or "Desember 2026" (id).
 */
export function formatMonthYear(monthKey: string, locale: Locale): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return monthKey;
  return new Intl.DateTimeFormat(INTL_LOCALE_MAP[locale], {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, 1)));
}

export interface StudentNumberParseOptions {
  mode?: "decimal" | "integer";
  locale?: Locale;
}

/**
 * Parses student numeric input tolerantly across English (3.5) and Indonesian (3,5)
 * conventions while distinguishing or rejecting ambiguous thousand-grouped integers
 * such as "1,250" (en) and "1.250" (id).
 */
export function parseStudentDecimal(
  raw: string,
  options?: StudentNumberParseOptions
): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  const mode = options?.mode ?? "decimal";
  const locale = options?.locale;

  if (mode === "integer") {
    let intStr = cleaned;
    if (locale === "en" && /^-?[1-9]\d{0,2}(,\d{3})+$/.test(cleaned)) {
      intStr = cleaned.replace(/,/g, "");
    } else if (locale === "id" && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
      intStr = cleaned.replace(/\./g, "");
    }
    if (!/^-?\d+$/.test(intStr)) {
      return null;
    }
    const parsedInt = Number(intStr);
    return Number.isSafeInteger(parsedInt) ? parsedInt : null;
  }

  const hasDot = cleaned.includes(".");
  const hasComma = cleaned.includes(",");
  if (hasDot && hasComma) {
    return null;
  }

  if (locale === "en" && hasComma && /^-?[1-9]\d{0,2}(,\d{3})+$/.test(cleaned)) {
    const grouped = Number(cleaned.replace(/,/g, ""));
    return Number.isFinite(grouped) ? grouped : null;
  }
  if (locale === "id" && hasDot && /^-?[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
    const grouped = Number(cleaned.replace(/\./g, ""));
    return Number.isFinite(grouped) ? grouped : null;
  }

  // Without explicit locale context, reject ambiguous thousand-grouped forms like "1,250" or "1.250"
  if (!locale && /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(cleaned)) {
    return null;
  }

  const normalized = hasComma ? cleaned.replace(",", ".") : cleaned;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}
