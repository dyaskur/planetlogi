// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { CREW_STICKERS_MOVIE } from "./CrewStickersMovie";

it.each(["en", "id"] as const)("plays both CrewStickers stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l6", CREW_STICKERS_MOVIE, locale, resources[locale].academy.movie.crewStickers, [
    [4, "only", 9, "add", "first", ["copy", "add", "add", "add", "add"], 2, "only", 5],
    [3, "only", 7, "add", "first", ["copy", "add", "add", "add"], 1, "only", 6],
  ] as const);
});
