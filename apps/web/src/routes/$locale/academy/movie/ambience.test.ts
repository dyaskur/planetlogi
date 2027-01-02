import { expect, it } from "vitest";
import { ambienceSamples } from "./ambience";

it.each(["birds", "river", "airport", "farm", "crickets", "harbor"] as const)("makes a quiet %s loop without a click", (kind) => {
  const loop = ambienceSamples(kind);
  expect(ambienceSamples(kind)).toBe(loop);
  const loudest = loop.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  const average = Math.sqrt(loop.reduce((sum, v) => sum + v * v, 0) / loop.length);
  // The quietest sound effect peaks at 0.08, and the narration is much louder than that.
  expect(average).toBeGreaterThan(0.004);
  expect(average).toBeLessThan(0.03);
  expect(loudest).toBeLessThan(0.16);
  // The step from the end back to the start is no bigger than the steps inside the loop.
  const steps = loop.map((v, i) => Math.abs(v - loop[(i + 1) % loop.length]!));
  expect(steps.at(-1)).toBeLessThanOrEqual(steps.slice(0, -1).reduce((most, v) => Math.max(most, v), 0));
});
