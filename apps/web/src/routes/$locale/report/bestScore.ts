import type { SkillView } from "@planetlogi/api-client";

/** Best 10-question session, or a dash while no session was finished. A real 0 stays "0/10". */
export function bestScoreText(
  skill: Pick<SkillView, "bestSessionScore" | "hasFullSession">
): string {
  return skill.hasFullSession || skill.bestSessionScore > 0 ? `${skill.bestSessionScore}/10` : "–";
}
