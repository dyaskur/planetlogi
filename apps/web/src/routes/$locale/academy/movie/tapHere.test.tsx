// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { MOVIE_LESSONS } from "./lessonMovies";
import { startMovie, text } from "./movieTestKit";

let movie: Awaited<ReturnType<typeof startMovie>> | undefined;
afterEach(async () => {
  await movie?.stop();
  movie = undefined;
});

// The rocket lift has its own hand on the button to press.
it.each(MOVIE_LESSONS.filter((code) => code !== "g1-wn-l1"))("%s says where to tap in its first challenge, unless the picture takes the taps", async (code) => {
  movie = await startMovie(code, "id");
  // The seek bar stops at the first open challenge.
  await movie.seek(9999);
  await movie.run(0.5);
  expect(movie.container.textContent).toContain(text("id", "yourTurn"));
  const picture = movie.container.querySelector("svg[role=group]")!;
  const shown = [text("id", "tapHere"), text("id", "tapButtons")].some((hint) => movie!.container.textContent!.includes(hint));
  expect(shown).toBe(!picture.querySelector("[role=button],[role=slider],.cursor-grab,[data-testid=sweep-area]"));
});
