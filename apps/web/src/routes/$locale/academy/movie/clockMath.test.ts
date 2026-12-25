import { describe, expect, it } from "vitest";
import { formatClock, minutesBetween, shiftTime, turnMinuteHand } from "./clockMath";

describe("clockMath", () => {
  it("formats a 12-hour dial", () => {
    expect(formatClock(0)).toBe("12:00");
    expect(formatClock(575)).toBe("09:35");
  });

  it("moves the hour when the minute hand crosses 12 in either direction", () => {
    expect(turnMinuteHand(595, 0, -10)).toBe(600);
    expect(turnMinuteHand(540, -5, -8.66)).toBe(535);
    expect(shiftTime(0, -5)).toBe(715);
  });

  it("tells later from earlier across the hour", () => {
    expect(minutesBetween(575, 605)).toBe(30);
    expect(minutesBetween(575, 535)).toBe(-40);
    expect(minutesBetween(575, 0)).toBe(145);
    expect(minutesBetween(575, 575)).toBe(0);
  });

  it("snaps to the nearest 5 minutes and ignores the exact centre", () => {
    expect(turnMinuteHand(540, 10, 1)).toBe(555);
    expect(turnMinuteHand(540, 0, 0)).toBe(540);
  });
});
