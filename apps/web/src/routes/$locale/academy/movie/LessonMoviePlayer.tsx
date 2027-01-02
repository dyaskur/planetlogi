import { useEffect, useState, type ComponentProps } from "react";
import type { MovieLesson } from "./lessonMovies";
import { MoviePlayer, type LessonMovie } from "./MoviePlayer";
import { loadLessonRecordings } from "./movieRecordings";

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
  locale,
  ...props
}: { lessonCode: MovieLesson } & Omit<ComponentProps<typeof MoviePlayer>, "movie" | "recordings">) {
  const key = `${lessonCode}:${locale}`;
  const [loaded, setLoaded] = useState<{ key: string; map: Readonly<Record<string, string>> } | null>(null);

  useEffect(() => {
    let active = true;
    void loadLessonRecordings(lessonCode, locale)
      .then((map) => {
        if (active && map) setLoaded({ key, map });
      })
      .catch(() => {
        // Fall back gracefully to bundled recordings or device voice.
      });
    return () => {
      active = false;
    };
  }, [key, lessonCode, locale]);

  const recordings = loaded?.key === key ? loaded.map : undefined;
  return <MoviePlayer movie={movieEntry(lessonCode).default} locale={locale} recordings={recordings} {...props} />;
}
