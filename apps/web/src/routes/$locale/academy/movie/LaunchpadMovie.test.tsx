// @vitest-environment jsdom
import { act } from "react";
import { resources } from "@planetlogi/i18n";
import { afterEach, expect, it, vi } from "vitest";
import { LAUNCHPAD_MOVIE } from "./LaunchpadMovie";
import { startMovie } from "./movieTestKit";
import { buildTimeline } from "./timeline";

let player: Awaited<ReturnType<typeof startMovie>>;
afterEach(() => player?.stop());

const versions = [LAUNCHPAD_MOVIE, ...LAUNCHPAD_MOVIE.replays!];
const sets = [[7, 9], [5, 6]] as const;

it.each(["en", "id"] as const)("counts once per star, including on replay (%s)", async (locale) => {
  const finish = vi.fn();
  player = await startMovie("g1-n10-l1", locale, finish);
  const { run, press, container, subtitle } = player;
  const { launchpad, replay, practice } = resources[locale].academy.movie;
  const stage = () => container.querySelector("svg[role=group]")!;
  const stars = () => [...stage().querySelectorAll("[aria-pressed]")];
  const label = (i: number) => stars()[i]!.getAttribute("aria-label")!;
  expect(versions).toHaveLength(sets.length);
  for (const [index, [first, solo]] of sets.entries()) {
    const { cues, duration } = buildTimeline(versions[index]!.cues, locale);
    expect(duration).toBeGreaterThanOrEqual(90);
    expect(duration).toBeLessThanOrEqual(150);
    expect(cues.filter((c) => c.id.startsWith("visit")).map((c) => Number(c.say[locale])))
      .toEqual(Array.from({ length: first + 1 }, (_, i) => i + 1));
    expect(cues.find((c) => c.id === "same")!.say[locale]).toContain(String(first));
    expect(cues.find((c) => c.id === "check")!.say[locale]).toContain(String(solo));
    await run(90);
    expect(stage().textContent).not.toContain(String(first));
    await press(String(first + 1));
    expect(subtitle()).toBe(launchpad.bow);
    await press(String(first - 1));
    expect(subtitle()).toBe(launchpad.skip);
    await press(String(first));
    let start = "";
    for (const reverse of [false, true]) {
      await run(40);
      expect(stars()).toHaveLength(first);
      expect(stage().textContent).not.toMatch(/\d/);
      const position = stars()[0]!.parentElement!.getAttribute("transform")!;
      if (reverse) expect(position).not.toBe(start);
      start = position;
      const i = reverse ? first - 1 : 0;
      await player.keys(label(i), "Enter");
      await press(label(i));
      expect(subtitle()).toBe(launchpad.duplicate);
      expect(stars().filter((s) => s.getAttribute("aria-pressed") === "true")).toHaveLength(1);
      for (let n = 1; n < first; n++) {
        expect(stars()).toHaveLength(first);
        await press(label(reverse ? i - n : n));
      }
      await run(1);
      expect(subtitle()).toContain(String(first));
    }
    await run(40);
    expect(stage().textContent).not.toMatch(/\d/);
    await press(String(solo - 1));
    expect(subtitle()).toBe(launchpad.skip);
    await press(String(solo + 1));
    expect(subtitle()).toBe(launchpad.twice);
    await press(String(solo));
    await run(5);
    expect(stage().textContent).toContain(Array.from({ length: solo }, (_, i) => i + 1).join(""));
    await run(60);
    expect(finish).not.toHaveBeenCalled();
    expect(player.find(practice)).toBeDefined();
    await press(replay);
  }
  await run(80);
  expect(player.find("8")).toBeDefined();
});

it("preserves marks on pause and clears them on a fresh visit to the same challenge", async () => {
  player = await startMovie("g1-n10-l1", "en");
  await player.run(50);
  await player.press("7");
  await player.run(30);
  await player.press("Star B");
  await player.press("Pause");
  await player.run(5);
  await player.press("Play");
  expect(player.find("Star B, counted as 1")).toBeDefined();

  const bar = player.container.querySelector<HTMLInputElement>("input[type=range]")!;
  const plan = buildTimeline(LAUNCHPAD_MOVIE.cues, "en").cues.find((cue) => cue.id === "plan")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(plan.start + 1));
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await player.run(15);
  expect(player.find("Star B")).toBeDefined();
  expect(player.container.querySelector('[aria-pressed="true"]')).toBeNull();
});
