// Listing lessons must not load the scenes on the Academy landing page.
export type MovieLesson = `g${1 | 2 | 3 | 4 | 5 | 6}-${string}-l${number}`;
export const MOVIE_LESSONS = Object.keys(import.meta.glob("./lessons/*/index.ts"))
  .map((path) => path.split("/")[2] as MovieLesson)
  .sort();

export const isMovieLesson = (code: string): code is MovieLesson =>
  (MOVIE_LESSONS as readonly string[]).includes(code);
