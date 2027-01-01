// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { expect, it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { startMovie } from "./movieTestKit";
import { CAMP_CHART_MOVIE } from "./CampChartMovie";

it.each(["en", "id"] as const)("plays both CampChart stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l1", CAMP_CHART_MOVIE, locale, resources[locale].academy.movie.campChart, [
    [1, "gaps", 2, "two", "start", ["one", "one", "two", "two", "two"], 4, "top", 6],
    [1, "gaps", 2, "two", "start", ["one", "one", "one", "two", "two", "two", "two", "two"], 3, "top", 7],
  ] as const);
});

it.each(["en", "id"] as const)("describes stars separately from empty places in %s", async (locale) => {
  const movie = await startMovie("g1-tg-l1", locale);
  const row = (n: number, stars: number, empty: number) =>
    locale === "en"
      ? `Row ${n}. Stars: ${stars}. Empty spaces: ${empty}.`
      : `Baris ${n}. Bintang: ${stars}. Tempat kosong: ${empty}.`;
  const labels = () => Array.from(movie.container.querySelectorAll('svg [role="img"]'), (el) => el.getAttribute("aria-label"));
  try {
    await movie.run(120);
    expect(labels()).toEqual([row(1, 2, 0), row(2, 3, 0)]);
    await movie.press("2");
    await movie.run(120);
    expect(labels()).toEqual([row(1, 0, 2), row(2, 0, 3)]);
    await movie.press(resources[locale].academy.movie.campChart.one);
    expect(labels()).toEqual([row(1, 1, 1), row(2, 0, 3)]);
  } finally {
    await movie.stop();
  }
});

it.each(["en", "id"] as const)("explains a full first row and a bottom-row-only answer in %s", async (locale) => {
  const copy = resources[locale].academy.movie;
  const chart = copy.campChart;
  const movie = await startMovie("g1-tg-l1", locale);
  try {
    const plays = [[2, 3, 2, 6], [3, 5, 4, 7]] as const;
    for (const [index, [top, bottom, wrong, total]] of plays.entries()) {
      if (index) await movie.press(copy.replay);
      await movie.run(160);
      await movie.press("2");
      await movie.run(160);
      for (let i = 0; i < top; i++) await movie.press(chart.one);
      await movie.press(chart.one);
      expect(movie.subtitle()).toBe(chart.full);
      for (let i = 0; i < bottom; i++) await movie.press(chart.two);
      await movie.run(160);
      await movie.press(String(wrong));
      expect(movie.subtitle()).toBe(chart.bottom);
      await movie.press(String(total));
      await movie.run(160);
      expect(movie.find(copy.practice)).toBeDefined();
    }
  } finally {
    await movie.stop();
  }
});
