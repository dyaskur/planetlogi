import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Ali, type AliPose } from "./Ali";

const draw = (pose: AliPose, talking: boolean, wall = 1, calm = false, outdoor = false) =>
  renderToStaticMarkup(
    <svg>
      <Ali pose={pose} wall={wall} talking={talking} calm={calm} outdoor={outdoor} />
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

  it("wears a hat instead of the helmet outdoors, and still shows each mood without a face", () => {
    const looks = [draw({}, false, 1, true, true), draw({}, true, 1, true, true), draw({ mood: "puzzled" }, true, 1, true, true), draw({ mood: "wow" }, true, 1, true, true)];
    expect(new Set(looks).size).toBe(4);
    for (const look of looks) expect(look).not.toContain("ali-visor");
    expect(draw({}, true, 1, false, true)).not.toBe(draw({}, true, 1.2, false, true));
    for (const mood of ["happy", "puzzled", "wow"] as const) {
      expect(draw({ mood }, true, 1, true, true)).toBe(draw({ mood }, true, 1.2, true, true));
    }
  });

  it("binds costume trim, visor, and boots to theme CSS custom properties", () => {
    const markup = draw({}, false);
    expect(markup).toContain("var(--pl-ali-trim");
    expect(markup).toContain("var(--pl-ali-visor");
    expect(markup).toContain("var(--pl-ali-boots");
  });
});
