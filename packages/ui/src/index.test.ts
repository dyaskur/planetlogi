import { describe, expect, it } from "vitest";
import {
  CurrencyPill,
  DifficultyMeter,
  GRADE_PLANETS,
  GalaxyButton,
  GalaxyCard,
  ProficiencyPill,
  StarRating,
  getPlanetForGrade,
} from "./index";
import { GalaxyButton as DirectGalaxyButton } from "./components/GalaxyButton";
import { GalaxyCard as DirectGalaxyCard } from "./components/GalaxyCard";
import { CurrencyPill as DirectCurrencyPill } from "./components/CurrencyPill";
import { DifficultyMeter as DirectDifficultyMeter } from "./components/DifficultyMeter";
import { ProficiencyPill as DirectProficiencyPill } from "./components/ProficiencyPill";
import { StarRating as DirectStarRating } from "./components/StarRating";
import {
  GRADE_PLANETS as DirectGradePlanets,
  getPlanetForGrade as directGetPlanetForGrade,
} from "./planets";

describe("@planetlogi/ui galaxy themes", () => {
  it("defines 6 elementary grade planets with bilingual names", () => {
    expect(GRADE_PLANETS).toHaveLength(6);
    for (const planet of GRADE_PLANETS) {
      expect(planet.name.en.length).toBeGreaterThan(0);
      expect(planet.name.id.length).toBeGreaterThan(0);
    }
  });

  it("clamps grade lookups safely to Grades 1-6", () => {
    expect(getPlanetForGrade(1).code).toBe("terra_pebble");
    expect(getPlanetForGrade(6).code).toBe("solaris");
    expect(getPlanetForGrade(99).code).toBe("solaris");
    expect(getPlanetForGrade(0).code).toBe("terra_pebble");
  });

  it("renders INCOMPLETE proficiency attempt progress when provided", () => {
    const element = ProficiencyPill({
      tier: "INCOMPLETE",
      label: "Incomplete",
      attemptedCount: 4,
    });
    const serialized = JSON.stringify(element);
    expect(serialized).toContain("Incomplete");
    expect(serialized).toContain("4");
    expect(serialized).toContain("10");
  });

  it("re-exports identical references between barrel and direct entry points", () => {
    expect(GalaxyButton).toBe(DirectGalaxyButton);
    expect(GalaxyCard).toBe(DirectGalaxyCard);
    expect(CurrencyPill).toBe(DirectCurrencyPill);
    expect(DifficultyMeter).toBe(DirectDifficultyMeter);
    expect(ProficiencyPill).toBe(DirectProficiencyPill);
    expect(StarRating).toBe(DirectStarRating);
    expect(GRADE_PLANETS).toBe(DirectGradePlanets);
    expect(getPlanetForGrade).toBe(directGetPlanetForGrade);
  });
});
