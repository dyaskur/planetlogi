import { describe, expect, it } from "vitest";
import { formatNextOpenTime } from "./nextOpen";

describe("formatNextOpenTime", () => {
  // Wednesday 23:00 UTC is Thursday 06:00 in Jakarta.
  const opening = "2026-12-30T23:00:00Z";

  it("uses the student's timezone, whatever the device uses", () => {
    expect(formatNextOpenTime(opening, "id", "Asia/Jakarta")).toMatch(/^Kam,? 06\.00$/);
    expect(formatNextOpenTime(opening, "en", "Asia/Jakarta")).toMatch(/^Thu,? 06:00\sAM$/);
    expect(formatNextOpenTime(opening, "id", "Asia/Jayapura")).toMatch(/^Kam,? 08\.00$/);
  });

  it("falls back to Jakarta for a missing or unknown timezone", () => {
    expect(formatNextOpenTime(opening, "id", undefined)).toMatch(/^Kam,? 06\.00$/);
    expect(formatNextOpenTime(opening, "id", "Mars/Base")).toMatch(/^Kam,? 06\.00$/);
  });

  it("returns null without a valid date", () => {
    expect(formatNextOpenTime(undefined, "id", "Asia/Jakarta")).toBeNull();
    expect(formatNextOpenTime("soon", "id", "Asia/Jakarta")).toBeNull();
  });
});
