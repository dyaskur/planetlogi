import { describe, expect, it } from "vitest";
import { DifficultyMeter } from "./DifficultyMeter";
import { StarRating } from "./StarRating";

describe("rating accessibility labels", () => {
  it("uses the provided StarRating aria-label verbatim", () => {
    const el = StarRating({ stars: 2, label: "2 dari 3 bintang" });
    expect(el.props.role).toBe("img");
    expect(el.props["aria-label"]).toBe("2 dari 3 bintang");
  });

  it("uses the provided DifficultyMeter aria-label verbatim", () => {
    const el = DifficultyMeter({ level: 3, label: "Tingkat kesulitan 3 dari 5" });
    expect(el.props.role).toBe("img");
    expect(el.props["aria-label"]).toBe("Tingkat kesulitan 3 dari 5");
  });
});
