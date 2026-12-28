/**
 * Daily Star Badge page for the visual preview: a month with every day state around today, an old month whose
 * missed days can no longer be recovered, and the recovery dialog with enough and with too few coins.
 */

const TODAY = 9;
const EARNED_TIERS = { 1: 1, 2: 3, 5: 2, 7: 4 };
const CATEGORIES = {
  en: ["Space & Numbers", "Geometry", "Planets", "Fractions", "Patterns", "Speed"],
  id: ["Antariksa & Bilangan", "Geometri", "Planet", "Pecahan", "Pola", "Kecepatan"],
};
const TIER_NAMES = ["Locked", "Bronze", "Silver", "Gold", "Holographic"];

function badgeCard(month, day, tier, state) {
  return {
    date: `${month}-${String(day).padStart(2, "0")}`,
    dayOfMonth: day,
    tier,
    tierCode: `TIER_${tier}`,
    tierName: TIER_NAMES[tier],
    state,
    triviaTitle: `Star Fact #${day}`,
    triviaFact: "Visual preview trivia.",
    recoverCostAc: 20,
  };
}

const currentMonth = Array.from({ length: 31 }, (_, i) => {
  const day = i + 1;
  const tier = EARNED_TIERS[day] ?? 0;
  if (tier) return badgeCard("2026-01", day, tier, "EARNED");
  return badgeCard("2026-01", day, 0, day < TODAY ? "RECOVERABLE" : day === TODAY ? "TODAY" : "UPCOMING");
});

const oldMonth = Array.from({ length: 31 }, (_, i) =>
  i === 1 ? badgeCard("2025-10", 2, 2, "EARNED") : badgeCard("2025-10", i + 1, 0, "EXPIRED")
);

const dayTile = (page, day) =>
  page.getByText(`#${day}`, { exact: true }).locator("xpath=ancestor::*[contains(@class,'min-h-40')][1]");

async function centerToday(page) {
  await dayTile(page, TODAY).evaluate((el) => el.scrollIntoView({ block: "center" }));
}

async function openRecovery(page) {
  await dayTile(page, 8).click();
  await page.getByRole("heading", { level: 2 }).last().waitFor({ state: "visible" });
  await page.waitForLoadState("networkidle");
}

const shot = (id, locale, viewport, extra) => ({
  id: `${locale}-badges-${id}-${viewport}`,
  route: `/${locale}/achievement`,
  locale,
  viewport,
  authenticated: true,
  readyText: "#8",
  badgeCards: currentMonth,
  ...extra,
});

export const BADGE_SHOTS = [
  shot("today", "id", "mobile", { steps: centerToday }),
  shot("today", "id", "tablet", { steps: centerToday }),
  shot("today", "id", "desktop", { steps: centerToday }),
  shot("today", "en", "mobile", { steps: centerToday }),
  shot("old-month", "id", "mobile", { badgeCards: oldMonth }),
  shot("recover", "id", "mobile", { steps: openRecovery }),
  shot("recover-low", "id", "mobile", { steps: openRecovery, student: { astroCoins: 12 } }),
];

export function badgeFixture(pathname, shotInfo) {
  if (pathname !== "/api/v1/badges/calendar" || !shotInfo.badgeCards) return null;
  const categories = CATEGORIES[shotInfo.locale];
  return {
    cards: shotInfo.badgeCards.map((card) => ({
      ...card,
      category: categories[(card.dayOfMonth - 1) % categories.length],
    })),
  };
}
