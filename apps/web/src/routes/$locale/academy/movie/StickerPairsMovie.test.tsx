// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { STICKER_PAIRS_MOVIE } from "./StickerPairsMovie";

it.each(["en", "id"] as const)("plays both StickerPairs stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l4", STICKER_PAIRS_MOVIE, locale, resources[locale].academy.movie.stickerPairs, [
    [
      15,
      "sum",
      3,
      "extra",
      "partners",
      ["pair", "pair", "pair", "pair", "pair", "pair", "extra", "extra", "extra"],
      12,
      "sum",
      4,
    ],
    [11, "sum", 5, "extra", "partners", ["pair", "pair", "pair", "extra", "extra", "extra", "extra", "extra"], 12, "sum", 2],
  ] as const);
});
