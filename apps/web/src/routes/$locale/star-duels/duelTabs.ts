export const DUEL_TABS = ["challenge", "incoming", "history", "rules"] as const;
export type DuelTab = (typeof DUEL_TABS)[number];

export interface StarDuelsSearch {
  tab?: DuelTab;
}

export function parseStarDuelsSearch(raw: Record<string, unknown>): StarDuelsSearch {
  const tab = DUEL_TABS.find((known) => known === raw.tab);
  return tab ? { tab } : {};
}
