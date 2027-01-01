import { describe, expect, it } from "vitest";
import { handAt, nearestPlace, onDial, formatClock, minutesBetween, shiftTime, turnMinuteHand } from "./clockMath";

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

describe("both hands of a clock", () => {
  it("finds the nearest of 12 numbers or 24 half hours", () => {
    for (let place = 0; place < 24; place += 1) {
      const p = onDial(place * 2.5 + 0.8, 40);
      expect(nearestPlace(p.x, p.y, 24)).toBe(place);
      if (place % 2 === 0) expect(nearestPlace(p.x, p.y, 12)).toBe(place / 2);
    }
    expect(nearestPlace(-1, -80, 12)).toBe(0);
  });

  it("takes the hand under the finger and ignores the empty dial", () => {
    const tips = { short: onDial(32.5, 46), long: onDial(30, 68) };
    expect(handAt(tips.short, tips, 36)).toBe("short");
    expect(handAt(tips.long, tips, 36)).toBe("long");
    expect(handAt(onDial(0, 60), tips, 36)).toBeNull();
    const apart = { short: onDial(15, 46), long: onDial(0, 68) };
    expect(handAt({ x: 3, y: -12 }, apart, 20)).toBe("long");
    expect(handAt({ x: 14, y: 3 }, apart, 20)).toBe("short");
  });
});
