// @vitest-environment jsdom
import { resources } from "@planetlogi/i18n";
import { expect, it } from "vitest";
import { checkCampMovie } from "./campMovieChecks";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";
import { SHELL_TRADE_MOVIE } from "./ShellTradeMovie";

it.each(["en", "id"] as const)("plays both ShellTrade stories with feedback and practice in %s", async (locale) => {
  await checkCampMovie("g1-tg-l2", SHELL_TRADE_MOVIE, locale, resources[locale].academy.movie.shellTrade, [
    [13, "payToo", 10, "pay", "winFirst", ["win", "pay"], 11, "map", 9],
    [11, "payToo", 9, "pay", "winFirst", ["win", "pay"], 12, "map", 7],
  ] as const);
});

it.each(["en", "id"] as const)("starts with an empty counter until Ali introduces the shells in %s", async (locale) => {
  const movie = await startMovie("g1-tg-l2", locale);
  const model = buildTimeline(SHELL_TRADE_MOVIE.cues, locale).cues.find((cue) => cue.id === "model")!;
  const shells = () => movie.container.querySelectorAll("[data-shell]");
  const readout = () => movie.container.querySelector("svg [role=status]");
  try {
    await movie.run(model.start - 1);
    expect(shells()).toHaveLength(0);
    expect(readout()).toBeNull();
    await movie.run(4);
    expect(shells()).toHaveLength(8);
    expect(readout()?.textContent).toBe("8");
  } finally {
    await movie.stop();
  }
});

it.each(["en", "id"] as const)("corrects skipping or collecting the prize twice in %s", async (locale) => {
  const movie = await startMovie("g1-tg-l2", locale);
  const copy = resources[locale].academy.movie;
  const labels = copy.shellTrade;
  const plays = [
    { prediction: 10, withoutPrize: 4, final: 9 },
    { prediction: 9, withoutPrize: 3, final: 7 },
  ];
  try {
    for (const [index, play] of plays.entries()) {
      if (index) await movie.press(copy.replay);
      await movie.run(160);
      await movie.press("5"); // Both stories leave five shells if Ali forgets the prize.
      expect(movie.subtitle()).toBe(labels.winFirst);
      await movie.press(String(play.prediction));
      await movie.run(160);
      await movie.press(labels.win);
      await movie.press(labels.win);
      expect(movie.subtitle()).toBe(labels.once);
      await movie.press(labels.pay);
      await movie.run(160);
      await movie.press(String(play.withoutPrize));
      expect(movie.subtitle()).toBe(labels.prize);
      await movie.press(String(play.final));
      await movie.run(160);
      expect(movie.find(copy.practice)).toBeDefined();
    }
  } finally {
    await movie.stop();
  }
});
