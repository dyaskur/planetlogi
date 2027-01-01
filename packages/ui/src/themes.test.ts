import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_ID,
  PLANETLOGI_THEMES,
  getThemeDefinition,
  isThemeId,
  resolveThemeId,
} from "./themes";

describe("@planetlogi/ui themes catalog", () => {
  it("defines 6 unique themes across cosmic dark and bright light modes", () => {
    expect(PLANETLOGI_THEMES).toHaveLength(6);
    const ids = new Set(PLANETLOGI_THEMES.map((t) => t.id));
    expect(ids.size).toBe(6);

    const cosmic = PLANETLOGI_THEMES.filter((t) => t.group === "cosmic");
    const bright = PLANETLOGI_THEMES.filter((t) => t.group === "bright");
    expect(cosmic.every((t) => t.mode === "dark")).toBe(true);
    expect(bright.every((t) => t.mode === "light")).toBe(true);
    expect(cosmic).toHaveLength(4);
    expect(bright).toHaveLength(2);
  });

  it("validates and resolves unknown themes to the default theme", () => {
    expect(DEFAULT_THEME_ID).toBe("twilight");
    expect(isThemeId("cloud-sky")).toBe(true);
    expect(isThemeId("cotton-candy")).toBe(true);
    expect(isThemeId("invalid-theme")).toBe(false);
    expect(resolveThemeId("berry")).toBe("berry");
    expect(resolveThemeId("unknown")).toBe(DEFAULT_THEME_ID);
    expect(getThemeDefinition("cotton-candy").mode).toBe("light");
  });
});
