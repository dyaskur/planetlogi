import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Ali, type AliPose } from "./Ali";

const draw = (pose: AliPose, talking: boolean, wall = 1, calm = false) =>
  renderToStaticMarkup(
    <svg>
      <Ali pose={pose} wall={wall} talking={talking} calm={calm} />
    </svg>
  );

describe("Ali", () => {
  it("shows a different light in the visor when idle, talking, puzzled and amazed", () => {
    const looks = [draw({}, false), draw({}, true), draw({ mood: "puzzled" }, true), draw({ mood: "wow" }, true)];
    expect(new Set(looks).size).toBe(4);
  });

  it("moves while talking, but keeps still for learners who prefer reduced motion", () => {
    expect(draw({}, true, 1)).not.toBe(draw({}, true, 1.2));
    for (const mood of ["happy", "puzzled", "wow"] as const) {
      expect(draw({ mood }, true, 1, true)).toBe(draw({ mood }, true, 1.2, true));
    }
  });

  it("binds costume trim, visor, and boots to theme CSS custom properties", () => {
    const markup = draw({}, false);
    expect(markup).toContain("var(--pl-ali-trim");
    expect(markup).toContain("var(--pl-ali-visor");
    expect(markup).toContain("var(--pl-ali-boots");
  });
});
