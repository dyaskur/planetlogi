// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { MOVIE_LESSONS } from "./lessonMovies";
import { startMovie } from "./movieTestKit";
import type { MovieCue } from "./timeline";

/** The first line of each version of the movie. */
const openings = vi.hoisted((): MovieCue["say"][] => []);
vi.mock("./timeline", async (original) => {
  const real = await original<typeof import("./timeline")>();
  return {
    ...real,
    buildTimeline: (...args: Parameters<typeof real.buildTimeline>) => {
      openings.push(args[0][0]!.say);
      return real.buildTimeline(...args);
    },
  };
});

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
  openings.length = 0;
});

// Most Indonesian families here are Muslim. English is for families of any religion.
it.each(MOVIE_LESSONS)("%s opens with the salam in Indonesian only", async (code) => {
  movie = await startMovie(code, "id");
  expect(openings.length).toBeGreaterThan(0);
  for (const { id, en } of openings) {
    expect(id).toMatch(/^Assalamualaikum[,!] /);
    expect(en).not.toMatch(/salam/i);
  }
});
