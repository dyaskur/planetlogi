import type { ComponentProps } from "react";
import type { MovieLesson } from "./lessonMovies";
import { MoviePlayer, type LessonMovie } from "./MoviePlayer";

// Load the scenes only inside the existing lazy player boundary.
const entries = import.meta.glob<{ default: LessonMovie; noTapHint?: readonly string[] }>(
  "./lessons/*/index.ts", { eager: true },
);

export function movieEntry(code: MovieLesson) {
  const entry = entries[`./lessons/${code}/index.ts`];
  if (!entry?.default) throw new Error(`Missing Academy movie: ${code}`);
  return entry;
}

export default function LessonMoviePlayer({
  lessonCode,
  ...props
}: { lessonCode: MovieLesson } & Omit<ComponentProps<typeof MoviePlayer>, "movie">) {
  return <MoviePlayer movie={movieEntry(lessonCode).default} {...props} />;
}
