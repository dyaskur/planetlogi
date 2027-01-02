// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { movieEntry } from "./LessonMoviePlayer";
import { MOVIE_LESSONS } from "./lessonMovies";
import { startMovie, text } from "./movieTestKit";
import type { Timeline } from "./timeline";

/** The timeline of each version of the movie. The movie itself comes first. */
const built = vi.hoisted((): Timeline[] => []);
vi.mock("./timeline", async (original) => {
  const real = await original<typeof import("./timeline")>();
  return {
    ...real,
    buildTimeline: (...args: Parameters<typeof real.buildTimeline>) => {
      const timeline = real.buildTimeline(...args);
      built.push(timeline);
      return timeline;
    },
    // The seek bar may jump to every challenge.
    seekLimit: (timeline: Timeline) => timeline.duration,
  };
});

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
  built.length = 0;
});

it.each(MOVIE_LESSONS)("%s says where to tap in every challenge that is answered with buttons", async (code) => {
  movie = await startMovie(code, "id");
  const { container, seek, run } = movie;
  const hints = [text("id", "tapHere"), text("id", "tapButtons")];
  const countHints = () => [...container.querySelectorAll("p")].filter((p) => hints.includes(p.textContent!)).length;
  expect(countHints()).toBe(0);

  const challenges = built[0]!.cues.filter((cue) => cue.turn);
  const without: string[] = [];
  for (const { id, start } of challenges) {
    await seek(Math.ceil(start * 10) / 10 + 0.1);
    await run(0.3);
    expect(container.textContent, id).toContain(text("id", "yourTurn"));
    const count = countHints();
    expect(count, id).toBeLessThanOrEqual(1);
    if (count === 0) without.push(id);
  }
  expect(challenges.length).toBeGreaterThan(0);
  expect(without).toEqual(movieEntry(code).noTapHint ?? []);
});
