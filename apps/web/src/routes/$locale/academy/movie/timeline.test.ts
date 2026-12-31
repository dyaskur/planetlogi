import { describe, expect, it } from "vitest";
import { advance, buildTimeline, cueIndexAt, seekLimit, type MovieCue } from "./timeline";
import { TWIN_CRYSTALS_MOVIE } from "./TwinCrystalsMovie";

const say = { en: "Hi", id: "Hai" };
const CUES: MovieCue[] = [
  { id: "a", say, min: 2 },
  { id: "ask", say, min: 3, turn: true },
  { id: "b", say, min: 2 },
];

describe("movie timeline", () => {
  const timeline = buildTimeline(CUES, "id");

  it("lays cues end to end and finds the current one", () => {
    expect(timeline.cues.map((c) => [c.start, c.end])).toEqual([[0, 2], [2, 5], [5, 7]]);
    expect([0, 1.9, 2, 6, 99].map((t) => cueIndexAt(timeline, t))).toEqual([0, 0, 1, 2, 2]);
  });

  it("gives long subtitles enough time to be read", () => {
    const long = "x".repeat(140);
    expect(buildTimeline([{ id: "a", say: { en: long, id: long }, min: 1 }], "en").duration).toBeGreaterThan(10);
  });

  it("waits at the end of a cue while held, then moves on", () => {
    const held = advance(timeline, 4.9, 1, true);
    expect(cueIndexAt(timeline, held)).toBe(1);
    expect(advance(timeline, held, 1, true)).toBe(held);
    expect(cueIndexAt(timeline, advance(timeline, held, 0.1, false))).toBe(2);
    expect(advance(timeline, 6.9, 5, false)).toBe(7);
  });

  it("does not let learners skip a challenge they have not solved", () => {
    expect(seekLimit(timeline, new Set())).toBe(2);
    expect(seekLimit(timeline, new Set(["ask"]))).toBe(7);
  });
});

it.each(["en", "id"] as const)("keeps the twin crystals movie between 90 and 150 seconds (%s)", (locale) => {
  const { duration } = buildTimeline(TWIN_CRYSTALS_MOVIE.cues, locale);
  expect(duration).toBeGreaterThan(90);
  expect(duration).toBeLessThan(150);
});
