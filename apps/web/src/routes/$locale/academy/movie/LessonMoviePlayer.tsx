import { CAMP_CHART_MOVIE } from "./CampChartMovie";
import { SHELL_TRADE_MOVIE } from "./ShellTradeMovie";
import { FRUIT_BASKETS_MOVIE } from "./FruitBasketsMovie";
import { STICKER_PAIRS_MOVIE } from "./StickerPairsMovie";
import { STAR_TRAILS_MOVIE } from "./StarTrailsMovie";
import { CREW_STICKERS_MOVIE } from "./CrewStickersMovie";
import { RAIN_TALLIES_MOVIE } from "./RainTalliesMovie";
import type { ComponentProps } from "react";
import { AIRPORT_CLOCK_MOVIE } from "./AirportClockMovie";
import { BAR_MODEL_MOVIE } from "./BarModelMovie";
import { BIRD_COUNT_MOVIE } from "./BirdCountMovie";
import { CAMP_STICKERS_MOVIE } from "./CampStickersMovie";
import { CLOCK_MOVIE } from "./ClockMovie";
import { CODE_LOCKERS_MOVIE } from "./CodeLockersMovie";
import { CRYSTAL_CARGO_MOVIE } from "./CrystalCargoMovie";
import { CRYSTAL_CART_MOVIE } from "./CrystalCartMovie";
import { EGG_TRAY_MOVIE } from "./EggTrayMovie";
import { ENERGY_TRAY_MOVIE } from "./EnergyTrayMovie";
import { FERRY_LINE_MOVIE } from "./FerryLineMovie";
import { FESTIVAL_CROWN_MOVIE } from "./FestivalCrownMovie";
import { FIREFLIES_MOVIE } from "./FirefliesMovie";
import { FOGGY_STARS_MOVIE } from "./FoggyStarsMovie";
import { GEM_CRATES_MOVIE } from "./GemCratesMovie";
import type { MovieLesson } from "./lessonMovies";
import { MOON_BISCUITS_MOVIE } from "./MoonBiscuitsMovie";
import { MoviePlayer, type LessonMovie } from "./MoviePlayer";
import { NUMBER_STATION_MOVIE } from "./NumberStationMovie";
import { ORBIT_CAFE_MOVIE } from "./OrbitCafeMovie";
import { PANEL_MOVIE } from "./PanelMovie";
import { ROCKET_LIFT_MOVIE } from "./RocketLiftMovie";
import { ROVER_HATCH_MOVIE } from "./RoverHatchMovie";
import { ROVER_MOVIE } from "./RoverMovie";
import { SHUTTLE_QUEUE_MOVIE } from "./ShuttleQueueMovie";
import { SIGNAL_BEACONS_MOVIE } from "./SignalBeaconsMovie";
import { SOLAR_PANELS_MOVIE } from "./SolarPanelsMovie";
import { STAR_ROCK_MOVIE } from "./StarRockMovie";
import { STATION_SHUTTERS_MOVIE } from "./StationShuttersMovie";
import { STEPPING_STONES_MOVIE } from "./SteppingStonesMovie";
import { STICKER_MOVIE } from "./StickerMovie";
import { TOY_SATELLITES_MOVIE } from "./ToySatellitesMovie";
import { TRAIL_MARKERS_MOVIE } from "./TrailMarkersMovie";
import { TWIN_CRYSTALS_MOVIE } from "./TwinCrystalsMovie";
import { ZERO_PODS_MOVIE } from "./ZeroPodsMovie";

const MOVIES: Record<MovieLesson, LessonMovie> = {
  "g1-mm-l1": AIRPORT_CLOCK_MOVIE,
  "g1-mm-l2": TOY_SATELLITES_MOVIE,
  "g1-mm-l3": ORBIT_CAFE_MOVIE,
  "g1-n10-l1": BIRD_COUNT_MOVIE,
  "g1-n10-l2": ZERO_PODS_MOVIE,
  "g1-n10-l3": STEPPING_STONES_MOVIE,
  "g1-n10-l4": FERRY_LINE_MOVIE,
  "g1-n10-l5": CODE_LOCKERS_MOVIE,
  "g1-n10-l6": EGG_TRAY_MOVIE,
  "g1-n10-l7": FIREFLIES_MOVIE,
  "g1-sh-l1": ROVER_HATCH_MOVIE,
  "g1-sh-l2": STATION_SHUTTERS_MOVIE,
  "g1-sh-l3": SHUTTLE_QUEUE_MOVIE,
  "g1-sh-l4": SIGNAL_BEACONS_MOVIE,
  "g1-sp-l1": STICKER_MOVIE,
  "g1-sp-l2": MOON_BISCUITS_MOVIE,
  "g1-sp-l3": FOGGY_STARS_MOVIE,
  "g1-sp-l4": CAMP_STICKERS_MOVIE,
  "g1-sp-l5": NUMBER_STATION_MOVIE,
  "g1-tg-l1": CAMP_CHART_MOVIE,
  "g1-tg-l2": SHELL_TRADE_MOVIE,
  "g1-tg-l3": FRUIT_BASKETS_MOVIE,
  "g1-tg-l4": STICKER_PAIRS_MOVIE,
  "g1-tg-l5": STAR_TRAILS_MOVIE,
  "g1-tg-l6": CREW_STICKERS_MOVIE,
  "g1-tg-l7": RAIN_TALLIES_MOVIE,
  "g1-wn-l1": ROCKET_LIFT_MOVIE,
  "g1-wn-l2": STAR_ROCK_MOVIE,
  "g1-wn-l3": TRAIL_MARKERS_MOVIE,
  "g1-wn-l4": CRYSTAL_CART_MOVIE,
  "g1-wn-l5": GEM_CRATES_MOVIE,
  "g1-wn-l6": SOLAR_PANELS_MOVIE,
  "g1-wn-l7": ENERGY_TRAY_MOVIE,
  "g2-bm-l1": BAR_MODEL_MOVIE,
  "g2-tm-l1": CLOCK_MOVIE,
  "g3-ap-l1": PANEL_MOVIE,
  "g3-md-l1": CRYSTAL_CARGO_MOVIE,
  "g4-dec-l1": ROVER_MOVIE,
  "g4-fm-l1": TWIN_CRYSTALS_MOVIE,
  "g5-rv-l1": FESTIVAL_CROWN_MOVIE,
};

export default function LessonMoviePlayer({
  lessonCode,
  ...props
}: { lessonCode: MovieLesson } & Omit<ComponentProps<typeof MoviePlayer>, "movie">) {
  return <MoviePlayer movie={MOVIES[lessonCode]} {...props} />;
}
