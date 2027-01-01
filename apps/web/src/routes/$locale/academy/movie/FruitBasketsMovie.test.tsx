// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { FRUIT_BASKETS_MOVIE } from "./FruitBasketsMovie";

it.each(["en", "id"] as const)("plays both FruitBaskets stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l3", FRUIT_BASKETS_MOVIE, locale, resources[locale].academy.movie.fruitBaskets, [
    [7, "adding", 12, "send", "empty", ["pack", "pack", "pack", "pack", "send"], 9, "adding", 20],
    [6, "adding", 9, "send", "empty", ["pack", "pack", "pack", "send"], 6, "adding", 8],
  ] as const);
});
