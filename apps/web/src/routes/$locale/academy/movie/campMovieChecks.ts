import { resources, type Locale } from "@planetlogi/i18n";
import { expect } from "vitest";
import type { MovieLesson } from "./lessonMovies";
import type { LessonMovie } from "./MoviePlayer";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

type Play<K> = readonly [
  wrong: number,
  hint: K,
  right: number,
  early: K,
  help: K,
  moves: readonly K[],
  miss: number,
  why: K,
  total: number,
];
export async function checkCampMovie<K extends string>(
  code: MovieLesson,
  lesson: LessonMovie,
  locale: Locale,
  labels: Record<K, string>,
  plays: readonly Play<K>[],
) {
  const copy = resources[locale].academy.movie;
  expect(plays.length).toBe(1 + (lesson.replays?.length ?? 0));
  const movie = await startMovie(code, locale);
  try {
    for (const [i, [wrong, hint, right, early, help, moves, miss, why, total]] of plays.entries()) {
      const version = [lesson, ...lesson.replays!][i]!;
      const { duration } = buildTimeline(version.cues, locale);
      expect(duration).toBeGreaterThanOrEqual(90);
      expect(duration).toBeLessThanOrEqual(150);
      if (i) await movie.press(copy.replay);
      await movie.run(160);
      await movie.press(String(wrong));
      expect(movie.subtitle()).toBe(labels[hint]);
      await movie.press(String(right));
      await movie.run(160);
      await movie.press(labels[early]);
      expect(movie.subtitle()).toBe(labels[help]);
      for (const move of moves) await movie.press(labels[move]);
      await movie.run(160);
      await movie.press(String(miss));
      expect(movie.subtitle()).toBe(labels[why]);
      await movie.press(String(total));
      await movie.run(160);
      expect(movie.find(copy.practice)).toBeDefined();
    }
  } finally {
    await movie.stop();
  }
}
