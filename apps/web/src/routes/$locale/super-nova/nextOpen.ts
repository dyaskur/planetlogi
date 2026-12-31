import type { Locale } from "@planetlogi/i18n";

/**
 * Weekday and time of the next opening in the student's timezone, not the one of the device.
 * Returns null when the date is missing or invalid.
 */
export function formatNextOpenTime(
  nextOpenAt: string | undefined,
  locale: Locale,
  timeZone: string | undefined
): string | null {
  const date = new Date(nextOpenAt ?? "");
  if (Number.isNaN(date.getTime())) return null;
  const format = (zone: string) =>
    new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: zone,
    }).format(date);
  try {
    return format(timeZone || "Asia/Jakarta");
  } catch {
    return format("Asia/Jakarta"); // unknown zone name
  }
}
