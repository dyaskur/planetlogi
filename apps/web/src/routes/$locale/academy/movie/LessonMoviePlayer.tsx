import type { ComponentProps } from "react";
import { BAR_MODEL_MOVIE } from "./BarModelMovie";
import { CLOCK_MOVIE } from "./ClockMovie";
import { CRYSTAL_CARGO_MOVIE } from "./CrystalCargoMovie";
import { FESTIVAL_CROWN_MOVIE } from "./FestivalCrownMovie";
import type { MovieLesson } from "./lessonMovies";
import { MoviePlayer, type LessonMovie } from "./MoviePlayer";
import { PANEL_MOVIE } from "./PanelMovie";
import { ROCKET_LIFT_MOVIE } from "./RocketLiftMovie";
import { STAR_COUNT_MOVIE } from "./StarCountMovie";
import { STAR_ROCK_MOVIE } from "./StarRockMovie";
import { STICKER_MOVIE } from "./StickerMovie";
import { TWIN_CRYSTALS_MOVIE } from "./TwinCrystalsMovie";

const MOVIES: Record<MovieLesson, LessonMovie> = {
  "g1-n10-l1": STAR_COUNT_MOVIE,
  "g1-sp-l1": STICKER_MOVIE,
  "g1-wn-l1": ROCKET_LIFT_MOVIE,
  "g1-wn-l2": STAR_ROCK_MOVIE,
  "g2-bm-l1": BAR_MODEL_MOVIE,
  "g2-tm-l1": CLOCK_MOVIE,
  "g3-ap-l1": PANEL_MOVIE,
  "g3-md-l1": CRYSTAL_CARGO_MOVIE,
  "g4-fm-l1": TWIN_CRYSTALS_MOVIE,
  "g5-rv-l1": FESTIVAL_CROWN_MOVIE,
};

export default function LessonMoviePlayer({
  lessonCode,
  ...props
}: { lessonCode: MovieLesson } & Omit<ComponentProps<typeof MoviePlayer>, "movie">) {
  return <MoviePlayer movie={MOVIES[lessonCode]} {...props} />;
}
