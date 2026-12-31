import { describe, expect, it } from "vitest";
import { normalizeLocale } from "./config";
import {
  formatCurrency,
  formatDecimal,
  formatMonthYear,
  formatNumber,
  formatShortDate,
  formatClockTime,
  formatDayMonth,
  formatDateRange,
  parseStudentDecimal,
} from "./format";

describe("@planetlogi/i18n", () => {
  it("normalizes locale strings with en fallback", () => {
    expect(normalizeLocale("id-ID")).toBe("id");
    expect(normalizeLocale("id_ID")).toBe("id");
    expect(normalizeLocale("en-GB")).toBe("en");
    expect(normalizeLocale("idk")).toBe("en");
    expect(normalizeLocale("fr-FR")).toBe("en");
    expect(normalizeLocale(undefined)).toBe("en");
  });

  it("formats numbers and decimals per locale", () => {
    expect(formatNumber(1250, "en")).toBe("1,250");
    expect(formatNumber(1250, "id")).toBe("1.250");
    expect(formatDecimal(3.5, "en")).toBe("3.5");
    expect(formatDecimal(3.5, "id")).toBe("3,5");
  });

  it("formats currency per locale", () => {
    expect(formatCurrency(15000, "id")).toContain("15.000");
    expect(formatCurrency(12.5, "en")).toBe("$12.50");
  });

  it("formats short dates and month-year labels per locale", () => {
    expect(formatShortDate("2026-12-28", "en")).toBe("Dec 28, 2026");
    expect(formatShortDate("2026-12-28", "id")).toBe("28 Des 2026");
    expect(formatMonthYear("2026-12", "en")).toBe("December 2026");
    expect(formatMonthYear("2026-12", "id")).toBe("Desember 2026");
  });

  it("formats days and date ranges per locale", () => {
    expect(formatDayMonth("2026-12-25", "en")).toBe("Dec 25");
    expect(formatDayMonth("2026-12-25", "id")).toBe("25 Des");
    expect(formatDateRange("2026-12-28", "2027-01-03", "id")).toBe("28 Des 2026 – 3 Jan 2027");
    expect(formatDateRange("2026-12-28", "2027-01-03", "en")).toBe("Dec 28, 2026 – Jan 3, 2027");
    expect(formatDateRange("2026-12-21", "2026-12-27", "id")).toBe("21 Des – 27 Des 2026");
  });

  it("formats clock times per locale", () => {
    expect(formatClockTime("08:00", "en")).toBe("08:00");
    expect(formatClockTime("08:00", "id")).toBe("08.00");
  });

  it("accepts both dot and comma decimals from student keyboards", () => {
    expect(parseStudentDecimal("3.5")).toBe(3.5);
    expect(parseStudentDecimal("3,5")).toBe(3.5);
    expect(parseStudentDecimal("0.125")).toBe(0.125);
    expect(parseStudentDecimal(" 42 ")).toBe(42);
    expect(parseStudentDecimal("3 5")).toBeNull();
    expect(parseStudentDecimal("1,250")).toBeNull();
    expect(parseStudentDecimal("1.250")).toBeNull();
    expect(parseStudentDecimal("1,250", { locale: "en", mode: "integer" })).toBe(1250);
    expect(parseStudentDecimal("1.250", { locale: "id", mode: "integer" })).toBe(1250);
    expect(parseStudentDecimal("1,234.5")).toBeNull();
    expect(parseStudentDecimal("abc")).toBeNull();
  });
});
