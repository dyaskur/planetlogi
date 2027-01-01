// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { expect, it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { startMovie } from "./movieTestKit";
import { RAIN_TALLIES_MOVIE } from "./RainTalliesMovie";

it.each(["en", "id"] as const)("plays both RainTallies stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l7", RAIN_TALLIES_MOVIE, locale, resources[locale].academy.movie.rainTallies, [
    [6, "slash", 7, "single", "first", ["bundle", "single", "single"], 2, "slash", 1],
    [8, "slash", 9, "single", "first", ["bundle", "single", "single", "single", "single"], 2, "slash", 3],
  ] as const);
});

it.each(["en", "id"] as const)("explains counting only loose marks and counting the slash twice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l7", RAIN_TALLIES_MOVIE, locale, resources[locale].academy.movie.rainTallies, [
    [2, "loose", 7, "single", "first", ["bundle", "single", "single"], 3, "twice", 1],
    [4, "loose", 9, "single", "first", ["bundle", "single", "single", "single", "single"], 1, "twice", 3],
  ] as const);
});

it.each(["en", "id"] as const)("describes the bundle and loose marks before each quiz in %s", async (locale) => {
  const movie = await startMovie("g1-tg-l7", locale);
  const copy = resources[locale].academy.movie;
  const expectMarks = (loose: number) => {
    const description = locale === "en"
      ? `One bundle of five. Loose marks: ${loose}.`
      : `Satu kelompok lima. Garis lepas: ${loose}.`;
    expect(movie.container.querySelector(`svg [role="img"][aria-label="${description}"]`)).not.toBeNull();
  };
  try {
    const plays = [[2, 3, 1], [4, 1, 3]] as const;
    for (const [index, [tail, next, match]] of plays.entries()) {
      if (index) await movie.press(copy.replay);
      await movie.run(160);
      expectMarks(tail);
      await movie.press(String(5 + tail));
      await movie.run(160);
      await movie.press(copy.rainTallies.bundle);
      for (let i = 0; i < tail; i++) await movie.press(copy.rainTallies.single);
      await movie.run(160);
      expectMarks(next);
      await movie.press(String(match));
      await movie.run(160);
    }
  } finally {
    await movie.stop();
  }
});
