import type { TopicHeatmapCell } from "@planetlogi/api-client";

export interface GradeSkillOption {
  skillCode: string;
  label: string;
}

export type SkillLabelTranslator = (key: string) => string;

// Authoritative Grade 1-6 curriculum skill codes aligned directly with
// apps/api/internal/mathengine/templates*.go. Never synthesize identifiers.
// User-facing labels live in packages/i18n/locales/{en,id}/teacher-admin.json.
export const GRADE_SKILL_CODES: Record<number, readonly string[]> = {
  1: [
    "num-add-within-20",
    "num-sub-within-20",
    "num-place-value-100",
    "hots-look-for-patterns-g1",
    "num-ordinal-position",
  ],
  2: [
    "num-add-1000",
    "num-mul-2-3-4-5-10",
    "wp-bar-model-compare",
    "frac-intro-compare",
    "num-sub-1000",
    "num-div-equal-sharing",
    "measure-length-m-cm",
    "frac-write",
    "wp-add-sub-two-step",
    "measure-elapsed-minutes",
  ],
  3: [
    "num-mul-6-7-8-9",
    "num-div-remainder",
    "geo-area-perimeter-rect",
    "frac-add-like",
    "num-add-4digit",
    "measure-mass-kg-g",
    "wp-sum-difference",
    "num-identify-multiples",
  ],
  4: [
    "num-factors-multiples",
    "dec-add-sub",
    "frac-of-set",
    "hots-work-backwards",
    "num-mul-2digit",
    "geo-triangle-angles",
    "frac-mixed-to-improper",
    "dec-mul-whole",
    "num-div-quotient-remainder",
  ],
  5: [
    "pct-discount",
    "ratio-two-quantities",
    "geo-volume-cuboid",
    "data-average",
    "frac-add-unlike",
    "geo-triangle-area",
    "rate-volume-time",
  ],
  6: [
    "alg-linear-eq",
    "rate-speed-dst",
    "geo-circles",
    "hots-make-supposition",
    "frac-divide",
    "geo-circle-area",
    "pct-original-price",
    "wp-constant-age-diff",
  ],
};

export function skillLabelKey(skillCode: string): string {
  return `teacher-admin:teacher.skillNames.${skillCode}`;
}

export function resolveGradeSkills(
  grade: number,
  cells: TopicHeatmapCell[] | undefined,
  translate: SkillLabelTranslator
): GradeSkillOption[] {
  if (cells && cells.length > 0) {
    const seen = new Set<string>();
    const fromCells: GradeSkillOption[] = [];
    for (const cell of cells) {
      if (!cell.skillCode || seen.has(cell.skillCode)) continue;
      seen.add(cell.skillCode);
      fromCells.push({
        skillCode: cell.skillCode,
        label: cell.skillName || translate(skillLabelKey(cell.skillCode)),
      });
    }
    if (fromCells.length > 0) {
      return fromCells;
    }
  }
  const fallback = GRADE_SKILL_CODES[grade] ?? GRADE_SKILL_CODES[1] ?? [];
  return fallback.map((skillCode) => ({
    skillCode,
    label: translate(skillLabelKey(skillCode)),
  }));
}
