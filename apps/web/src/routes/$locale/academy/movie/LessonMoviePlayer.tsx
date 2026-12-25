import type { ComponentProps } from "react";
import { CLOCK_MOVIE } from "./ClockMovie";
import type { MovieLesson } from "./lessonMovies";
import { MoviePlayer, type LessonMovie } from "./MoviePlayer";
import { PANEL_MOVIE } from "./PanelMovie";
import { STAR_ROCK_MOVIE } from "./StarRockMovie";
import { STEPPING_STONE_MOVIE } from "./SteppingStoneMovie";

const MOVIES: Record<MovieLesson, LessonMovie> = {
  "g1-wn-l1": STEPPING_STONE_MOVIE,
  "g1-wn-l2": STAR_ROCK_MOVIE,
  "g2-tm-l1": CLOCK_MOVIE,
  "g3-ap-l1": PANEL_MOVIE,
};

export default function LessonMoviePlayer({
  lessonCode,
  ...props
}: { lessonCode: MovieLesson } & Omit<ComponentProps<typeof MoviePlayer>, "movie">) {
  return <MoviePlayer movie={MOVIES[lessonCode]} {...props} />;
}
