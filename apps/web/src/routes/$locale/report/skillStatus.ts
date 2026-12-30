import type { SkillView } from "@planetlogi/api-client";

/** Below this number of answers a result is "early data". The API uses the same limit. */
export const EARLY_DATA_ANSWERS = 5;

/** Text key for the level of a skill. No answers, or only a few, is not a level. */
export function skillStatusKey(sk: Pick<SkillView, "attemptsCount" | "proficiencyTier">): string {
  if (sk.attemptsCount === 0) return "reports:studentCard.notPracticed";
  if (sk.attemptsCount < EARLY_DATA_ANSWERS) return "reports:studentCard.earlyData";
  return `common:proficiency.${sk.proficiencyTier.toLowerCase()}`;
}
