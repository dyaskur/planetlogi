// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { STAR_TRAILS_MOVIE } from "./StarTrailsMovie";

it.each(["en", "id"] as const)("plays both StarTrails stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l5", STAR_TRAILS_MOVIE, locale, resources[locale].academy.movie.starTrails, [
    [2, "size", 3, "three", "reverse", ["two", "two"], 2, "size", 1],
    [3, "size", 2, "two", "reverse", ["three", "three", "three"], 1, "size", 3],
  ] as const);
});
