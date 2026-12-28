import { expect, test, type Page } from "@playwright/test";

const SESSION_DELAY_MS = 500;
const DATA_DELAY_MS = 900;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const CHALLENGE = {
  code: "HERO_OF_DAY",
  category: "OPEN" as const,
  title: "Hero of the Day",
  description: "Daily math hero",
  metricLabel: "SP",
  icon: "⭐",
  active: true,
};

async function mockReloadApi(page: Page, locale: "en" | "id") {
  await page.route("**/api/v1/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const fulfill = async (body: unknown, status = 200) => {
      try {
        await route.fulfill({ status, json: body });
      } catch {
        // The request was cancelled by a query reset while the route was delayed.
      }
    };

    if (pathname === "/api/v1/auth/me") {
      await sleep(SESSION_DELAY_MS);
      return fulfill({
        user: {
          id: "student-reload-1",
          role: "STUDENT",
          displayName: "Nova",
          grade: 3,
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
          totalSp: 120,
          astroCoins: 30,
          currentStreak: 7,
        },
      });
    }
    if (pathname === "/api/v1/auth/refresh") {
      await sleep(SESSION_DELAY_MS);
      return fulfill({ detail: "unauthenticated" }, 401);
    }
    if (pathname === "/api/v1/auth/logout") {
      return fulfill({ ok: true });
    }

    // Keep page queries in flight until after the delayed session check resets them.
    await sleep(DATA_DELAY_MS);

    if (pathname === "/api/v1/notifications") return fulfill({ items: [] });
    if (pathname === "/api/v1/bonus-gift") {
      return fulfill({ localDate: "2026-12-28", claimed: true, rewardAc: 2 });
    }
    if (pathname === "/api/v1/streak/status") {
      return fulfill({
        currentStreak: 7,
        longestStreak: 11,
        cryoShields: 1,
        maxCryoShields: 3,
        novaPetStage: 3,
        todayCorrectCount: 2,
        dailyMilestoneTarget: 5,
        reminderEnabled: false,
      });
    }
    if (pathname === "/api/v1/streak/calendar") {
      return fulfill({ days: [{ date: "2026-12-28", status: "COMPLETED" }] });
    }
    if (pathname === "/api/v1/badges/calendar") {
      return fulfill({
        cards: [
          {
            date: "2026-12-01",
            dayOfMonth: 1,
            tier: 1,
            tierCode: "TIER_1",
            state: "EARNED",
            tierName: "Star Cadet",
            category: "ASTRO",
            triviaTitle: "Nebula fact",
            triviaFact: "Stars are born in nebulas.",
            recoverCostAc: 20,
          },
        ],
      });
    }
    if (pathname === "/api/v1/events/hub") {
      return fulfill({
        sundayMeteorOpen: true,
        sundayWindowNotice: "Meteor window open now",
        creatorQuarter: "2026-Q4",
        creatorTheme: "Festival of Fractions",
        creatorEntries: [
          {
            id: "creator-1",
            authorMask: "Nova***",
            grade: 3,
            title: "Rocket Fractions",
            summary: "Pizza fractions on Mars",
            status: "APPROVED",
            submittedAt: "2026-12-28T08:00:00Z",
          },
        ],
      });
    }
    if (pathname === "/api/v1/leaderboards/challenges") {
      return fulfill({ challenges: [CHALLENGE] });
    }
    if (pathname.startsWith("/api/v1/leaderboards/")) {
      return fulfill({
        challenge: CHALLENGE,
        scope: "NATIONAL",
        grade: 0,
        viewMode: "TOP50",
        totalPilots: 1,
        currentRank: 1,
        refreshedAt: "2026-12-28T08:00:00Z",
        nextRefreshSec: 300,
        entries: [
          {
            rank: 1,
            studentId: "student-reload-1",
            maskedName: "Nova***",
            grade: 3,
            schoolCode: "SCH-1",
            classCode: "CLS-1",
            buddyColor: "#6366F1",
            score: 50,
            isCurrent: true,
          },
        ],
        hallOfFame: [],
      });
    }
    if (pathname === "/api/v1/billing/plans") {
      return fulfill({
        billingEnabled: false,
        plans: [
          {
            code: "FREE_EXPLORER",
            name: "Galaxy Explorer Plan",
            tagline: "Start exploring the math galaxy",
            priceIdr: 0,
            priceUsd: 0,
            billingCycle: "MONTHLY",
            paymentMethods: [],
            features: ["Daily Orbit", "Brain Galaxy"],
            recommended: false,
          },
        ],
      });
    }
    if (pathname === "/api/v1/duels/lobby") {
      return fulfill({
        active: [],
        localDate: "2026-12-28",
        energyLeft: 2,
        energyMax: 3,
        opponents: [
          {
            id: "opponent-1",
            maskedName: "Raka***",
            grade: 3,
            relation: "RANDOM",
            buddyColor: "#22D3EE",
            buddyName: "Comet",
            weeklySp: 12,
          },
        ],
        incoming: [],
        history: [],
        rules: ["Each duel has 5 questions."],
      });
    }
    if (pathname === "/api/v1/brain-galaxy/hub") {
      return fulfill({
        localDate: "2026-12-28",
        isOpen: true,
        windowNotice: "Brain Galaxy is open now",
        accountType: "INDIVIDUAL",
        idleTimeoutSec: 120,
        dailyCapSec: 1500,
        usedSec: 0,
        remainingSec: 1500,
        isLockedByTimer: false,
        zones: [
          {
            gameId: "rule-switcher",
            zone: "FLEXIBILITY",
            title: "Orbit Pairs",
            description: "Match the math pairs",
            icon: "🔀",
            accentColor: "#22D3EE",
            entryCostAc: 1,
            unlockedToday: true,
            bestScore: 20,
          },
        ],
      });
    }
    if (pathname === "/api/v1/super-nova/hub") {
      return fulfill({
        isOpen: true,
        windowNotice: "Open now",
        weeklyDiamondScore: 50,
        history: [
          {
            id: "history-1",
            mode: "SUPER_WARP",
            isPractice: false,
            score: 25,
            recordedAt: "2026-12-28T08:00:00Z",
          },
        ],
        historyPage: 1,
        historyPages: 1,
        historyPageSize: 20,
      });
    }
    return fulfill({});
  });
}

const scenarios = [
  { slug: "achievement", content: "Bronze" },
  { slug: "brain-galaxy", content: "Orbit Pairs" },
  { slug: "events", content: "Festival of Fractions" },
  { slug: "leaderboard", content: "Nova***" },
  { slug: "pricing", content: "Galaxy Explorer Plan" },
  { slug: "star-duels", content: "Raka***" },
  { slug: "streak", content: "7 Day Streak" },
  { slug: "super-nova", content: "50 S" },
] as const;

for (const locale of ["en", "id"] as const) {
  for (const scenario of scenarios) {
    test(`reload recovery: ${scenario.slug} (${locale})`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      await mockReloadApi(page, locale);
      await page.goto(`/${locale}/${scenario.slug}`);

      if (scenario.slug === "achievement") {
        // Tier labels are localized from tierCode (TIER_1), not tierName.
        await expect(
          page.getByText(locale === "id" ? "Perunggu" : "Bronze", { exact: true }).first()
        ).toBeVisible();
        await expect(page.getByText("Star Cadet")).toHaveCount(0);
      } else if (scenario.slug === "streak") {
        const streakPattern =
          locale === "id" ? /(?:Streak|Runtutan) 7 Hari/ : /7 Day Streak/;
        await expect(page.getByText(streakPattern).first()).toBeVisible();
        await expect(page.getByText(/(?:3 Day Streak|Streak 3 Hari|3 Hari)/).first()).toHaveCount(0);
      } else {
        await expect(page.getByText(scenario.content, { exact: false }).first()).toBeVisible();
      }

      if (scenario.slug === "pricing") {
        await expect(
          page.getByText(locale === "id" ? "Memuat paket…" : "Loading plans…")
        ).toHaveCount(0);
      }
      if (scenario.slug === "super-nova") {
        await expect(
          page.getByText(
            locale === "id"
              ? "Belum ada riwayat Super Nova. Coba mulai Super Sight atau Super Warp!"
              : "No Super Nova runs yet. Launch Super Sight or Super Warp!"
          )
        ).toHaveCount(0);
      }
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    });
  }
}
