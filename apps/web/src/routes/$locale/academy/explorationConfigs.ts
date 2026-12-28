/**
 * Typed registry for reusable hands-on explorations shown before guided
 * practice. Every entry is keyed by the canonical skill code from the Academy
 * catalog and uses original planet/star examples independent of scored
 * Do & Learn questions.
 */

export type CountingExplorationConfig = {
  kind: "counting";
  skillCode: string;
  totalObjects: number;
  leftTarget: number;
  rightTarget: number;
};

export type NumberLineExplorationConfig = {
  kind: "number_line";
  skillCode: string;
  min: number;
  max: number;
  start: number;
  hops: number;
};

export type PictureGraphRound = {
  leftCount: number;
  rightCount: number;
};

export type PictureGraphExplorationConfig = {
  kind: "picture_graph";
  skillCode: string;
  rounds: PictureGraphRound[];
};

export type ExplorationConfig =
  | CountingExplorationConfig
  | NumberLineExplorationConfig
  | PictureGraphExplorationConfig;

export const EXPLORATION_CONFIGS: Readonly<Record<string, ExplorationConfig>> = {
  // Grade 1 — Counting Cosmic Objects to 10 (g1-n10-l1)
  // Independent 3 + 2 = 5 example, matching the number-line pilot.
  "num-count-objects-10": {
    kind: "counting",
    skillCode: "num-count-objects-10",
    totalObjects: 5,
    leftTarget: 3,
    rightTarget: 2,
  },

  // Grade 1 — Counting On & Adding within 20 (g1-wn-l1)
  // Independent example: start at 3 and hop forward 2 times to land on 5.
  "num-add-within-20": {
    kind: "number_line",
    skillCode: "num-add-within-20",
    min: 0,
    max: 10,
    start: 3,
    hops: 2,
  },

  // Grade 1 — Reading Star Picture Graphs (g1-tg-l1)
  // Includes a zero column and a tied comparison.
  "data-pictograph-read": {
    kind: "picture_graph",
    skillCode: "data-pictograph-read",
    rounds: [
      { leftCount: 4, rightCount: 2 },
      { leftCount: 0, rightCount: 3 },
      { leftCount: 3, rightCount: 3 },
    ],
  },
};

export function getExplorationConfig(
  skillCode: string | null | undefined,
): ExplorationConfig | null {
  if (!skillCode) return null;
  return EXPLORATION_CONFIGS[skillCode] ?? null;
}
