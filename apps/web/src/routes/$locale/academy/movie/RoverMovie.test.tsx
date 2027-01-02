// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";
import { ROVER_MOVIE } from "./RoverMovie";
import { buildTimeline } from "./timeline";

const versions = [ROVER_MOVIE, ...ROVER_MOVIE.replays!];
const trips = [
  { first: 240, second: 135, home: 320, last: 146 },
  { first: 350, second: 124, home: 230, last: 154 },
];
let movie: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => movie?.stop());

describe.each(["en", "id"] as const)("rover distance log (%s)", (locale) => {
  const copy = resources[locale].academy.movie;
  const km = (n: number) => (n / 100).toFixed(2).replace(".", locale === "id" ? "," : ".") + " km";

  it("keeps both scripts in the teaching time budget and reveals totals after the challenges", () => {
    expect(versions).toHaveLength(trips.length);
    versions.forEach(({ cues }, index) => {
      const { first, second, home, last } = trips[index]!;
      const { duration } = buildTimeline(cues, locale);
      expect(duration).toBeGreaterThanOrEqual(90);
      expect(duration).toBeLessThanOrEqual(150);
      const lines = cues.map(cue => cue.say[locale]);
      expect(lines.findIndex(line => line.includes(km(first + second)))).toBeGreaterThan(cues.findIndex(c => c.id === "build"));
      expect(lines.findIndex(line => line.includes(km(home + last)))).toBeGreaterThan(cues.findIndex(c => c.id === "solo"));
    });
  });

  it("checks each misconception, builds the log and changes both routes on replay", async () => {
    const finish = vi.fn();
    movie = await startMovie("g4-dec-l1", locale, finish);
    const hint = async (answer: string, expected: string) => {
      await movie.press(answer);
      expect(movie.subtitle()).toBe(expected);
    };
    for (const [i, { first, second, home, last }] of trips.entries()) {
      if (i) await movie.press(copy.replay);
      await movie.run(160);
      await hint(km(second), copy.rover.skipped);
      await hint(km(first / 10 + second), copy.rover.shifted);
      await movie.press(km(first + second));
      await movie.run(160);
      const [one, ten] = String(first);
      const firstRow = () => movie.container.querySelector('text[y="146"]')!.parentElement!;
      expect(firstRow().getAttribute("transform")).toBe("translate(76 0)");
      await hint(one!, copy.rover.whole);
      await hint("0", copy.rover.erased);
      expect(firstRow().getAttribute("transform")).toBe("translate(76 0)");
      await hint(ten!, copy.rover.fill);
      await movie.run(1);
      expect(firstRow().getAttribute("transform")).toBe("translate(0 0)");
      expect(firstRow().textContent).toBe(one! + (locale === "id" ? "," : ".") + ten! + "?");
      await hint(ten!, copy.rover.repeated);
      await hint(String(second % 10), copy.rover.copied);
      await movie.press("0");
      await movie.run(160);
      await hint(km(last), copy.rover.skipped);
      await hint(km(home / 10 + last), copy.rover.shifted);
      await movie.press(km(home + last));
      await movie.run(160);
      expect(movie.find(copy.practice)).toBeDefined();
      expect(finish).not.toHaveBeenCalled();
    }
    await movie.press(copy.practice);
    await vi.waitFor(async () => {
      await movie.run(0.1);
      expect(finish).toHaveBeenCalledOnce();
    });
  });
});
