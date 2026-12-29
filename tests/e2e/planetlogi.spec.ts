import { test, expect, type Page } from "@playwright/test";
import { getAdminBaseUrl } from "./e2eOrigins";

const LOCALES = ["en", "id"] as const;
type Locale = (typeof LOCALES)[number];
type MockRole = "STUDENT" | "PARENT" | "TEACHER" | "ADMIN" | "ANON";

const child = {
  studentId: "child-1",
  firstName: "Alya",
  grade: 3,
  schoolName: "SDN Bintang Galaksi 01",
  nextPromotionDate: "2027-07-01",
  birthday: "2016-05-10",
  gender: "F",
  avatarItemId: "avatar-1",
};

const profileBundle = {
  parent: { name: "Ibu Sari", maskedEmail: "s***@planetlogi.local", maskedPhone: "+62••••••1234" },
  child,
  settings: {
    otpEnabled: false,
    language: "en" as Locale,
    dailyOrbitCurricula: ["SINGAPORE_MOE"],
    starDuelCurricula: ["SINGAPORE_MOE"],
    brainGalaxyDailyCapMin: 25,
    brainGalaxyWindowStart: "06:00",
    brainGalaxyWindowEnd: "22:00",
    subscriptionPlanName: "Free Explorer",
    subscriptionValidUntil: "2027-01-01",
    billingEnabled: false,
  },
};

const parentOverview = {
  child,
  streakDays: 5,
  cryoShields: 2,
  masteryCount: 3,
  competentCount: 2,
  beginningCount: 1,
  incompleteCount: 0,
  focusSkills: [],
  strengthSkills: [],
};

function principal(role: Exclude<MockRole, "ANON">, locale: Locale) {
  const base = {
    role,
    displayName: role === "STUDENT" ? "Nova" : role === "PARENT" ? "Ibu Sari" : role === "TEACHER" ? "Ibu Guru" : "Admin",
    preferredLocale: locale,
    timezone: "Asia/Jakarta",
  };
  if (role === "STUDENT") {
    return {
      ...base,
      id: "student-smoke",
      grade: 3,
      totalSp: 120,
      astroCoins: 30,
      pilotLevel: 4,
      currentStreak: 5,
    };
  }
  return { ...base, id: `${role.toLowerCase()}-smoke` };
}

async function mockApi(page: Page, locale: Locale, role: MockRole) {
  const rules = locale === "id" ? "Aturan fleksibilitas" : "Flexibility rule";
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });

    if (pathname === "/api/v1/auth/me" || pathname === "/api/v1/auth/refresh") {
      if (role === "ANON") return json({ detail: "unauthenticated" }, 401);
      return json({ user: principal(role, locale) });
    }
    if (pathname === "/api/v1/auth/live-feed") return json({ items: [] });
    if (pathname === "/api/v1/notifications") return json({ items: [] });
    if (pathname === "/api/v1/bonus-gift") {
      return json({ localDate: "2026-12-24", claimed: true, rewardAc: 5 });
    }
    if (pathname === "/api/v1/daily-orbit/today") {
      return json({
        localDate: "2026-12-24",
        isOpen: false,
        windowNotice: "",
        tier: "ELEMENTARY",
        unlockedTiers: ["ELEMENTARY"],
        activeCurricula: ["SINGAPORE_MOE"],
        changeQuestionUsed: 0,
        changeQuestionLimit: 3,
        correctCount: 0,
        completedCount: 0,
        totalSpEarned: 0,
        completionBonusAwarded: false,
        todaySpBreakdown: { dailyOrbit: 0, starDuels: 0, sundayMeteor: 0, totalToday: 0 },
        slots: [],
      });
    }
    if (pathname === "/api/v1/streak/status") {
      return json({
        currentStreak: 5,
        longestStreak: 9,
        cryoShields: 2,
        maxCryoShields: 3,
        novaPetStage: 2,
        todayCorrectCount: 0,
        dailyMilestoneTarget: 5,
        reminderEnabled: false,
      });
    }
    if (pathname === "/api/v1/training/curricula") return json({ curricula: [] });
    if (pathname === "/api/v1/training/skills") return json({ skills: [] });
    if (pathname === "/api/v1/training/hots") return json({ quadrants: [] });
    if (pathname === "/api/v1/academy/topics") return json({ topics: [] });
    if (pathname === "/api/v1/astro-quiz/papers") {
      return json({ papers: [], supplyPodClaimedThisWeek: false });
    }
    if (pathname === "/api/v1/stories/planets") return json({ planets: [] });
    if (pathname === "/api/v1/super-nova/hub") {
      return json({
        isOpen: true,
        windowNotice: "",
        weeklyDiamondScore: 0,
        history: [],
        historyPage: 1,
        historyPages: 1,
        historyPageSize: 20,
      });
    }
    if (pathname === "/api/v1/duels/lobby") {
      return json({
        active: [],
        localDate: "2026-12-24",
        energyLeft: 3,
        energyMax: 3,
        opponents: [],
        incoming: [],
        history: [],
        rules: [rules],
      });
    }
    if (pathname === "/api/v1/leaderboards/challenges") return json({ challenges: [] });
    if (pathname.startsWith("/api/v1/leaderboards/")) {
      return json({
        challenge: {
          code: "HERO_OF_DAY",
          category: "OPEN",
          title: "Hero of the Day",
          description: "",
          metricLabel: "SP",
          icon: "⭐",
          active: true,
        },
        scope: "NATIONAL",
        grade: 0,
        viewMode: "TOP50",
        totalPilots: 0,
        currentRank: 0,
        refreshedAt: "2026-12-24T00:00:00Z",
        nextRefreshSec: 300,
        entries: [],
        hallOfFame: [],
      });
    }
    if (pathname === "/api/v1/brain-galaxy/hub") {
      return json({
        localDate: "2026-12-24",
        isOpen: true,
        windowNotice: "",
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
            title: locale === "id" ? "Pengubah Aturan" : "Rule Switcher",
            description: "",
            icon: "🔀",
            accentColor: "#22D3EE",
            entryCostAc: 1,
            unlockedToday: true,
            bestScore: 0,
          },
        ],
      });
    }
    if (pathname === "/api/v1/profile/children") return json({ children: [child] });
    if (pathname === "/api/v1/profile/bundle") {
      return json({ ...profileBundle, settings: { ...profileBundle.settings, language: locale } });
    }
    if (pathname === "/api/v1/parent/overview") return json(parentOverview);
    if (pathname === "/api/v1/teacher/classes") return json({ classes: [] });
    return json({});
  });
}

for (const locale of LOCALES) {
  const id = locale === "id";

  test.describe(`PlanetLogi authenticated E2E (${locale.toUpperCase()})`, () => {
    test("Login page renders branding and bilingual sign-in form", async ({ page }) => {
      await mockApi(page, locale, "ANON");
      await page.goto(`/${locale}/login`);
      await expect(page.getByText("PlanetLogi", { exact: true }).first()).toBeVisible();
      await expect(page.locator("#loginId")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        id ? "Masuk ke Pusat Misi" : "Mission Control Login"
      );
    });

    test("Student portal routes render authenticated content", async ({ page }) => {
      await mockApi(page, locale, "STUDENT");
      const routes: Array<{ slug: string; heading: string }> = [
        { slug: "dashboard", heading: id ? "Selamat datang kembali, Nova!" : "Welcome back, Nova!" },
        { slug: "daily-orbit", heading: id ? "Planet sedang mengisi ulang energi!" : "Our planets are recharging!" },
        { slug: "training", heading: id ? "Latihan Galaksi" : "Galaxy Training" },
        { slug: "academy", heading: id ? "Akademi Antariksa" : "Space Academy" },
        { slug: "astro-quiz", heading: id ? "Kuis Astro & Kertas Ujian" : "AstroQuiz & Exam Papers" },
        { slug: "stories", heading: id ? "Cerita Planet" : "Planet Stories" },
        { slug: "super-nova", heading: id ? "Tantangan Super Nova" : "Super Nova Challenges" },
        { slug: "star-duels", heading: id ? "Duel Bintang (1v1)" : "Star Duels (1v1)" },
        { slug: "leaderboard", heading: id ? "Papan Peringkat Galaksi" : "Galaxy Leaderboards" },
        { slug: "brain-galaxy", heading: id ? "Pulau Brain Galaxy" : "Brain Galaxy Island" },
      ];
      for (const { slug, heading } of routes) {
        await page.goto(`/${locale}/${slug}`);
        await expect(page).toHaveURL(new RegExp(`/${locale}/${slug}$`));
        await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(heading);
      }
    });

    test("Parent, Teacher & Admin CMS portals render authenticated content", async ({ page }) => {
      await mockApi(page, locale, "PARENT");
      await page.goto(`/${locale}/parent`);
      await expect(page).toHaveURL(new RegExp(`/${locale}/parent$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        id ? "Pusat Pantau Orang Tua" : "Parent Mission Control"
      );
      await page.goto(`/${locale}/profile-settings`);
      await expect(page).toHaveURL(new RegExp(`/${locale}/profile-settings$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        id ? "Profil & Pengaturan Keluarga" : "Profile & Family Settings"
      );

      await page.unrouteAll({ behavior: "wait" });
      await mockApi(page, locale, "TEACHER");
      await page.goto(`/${locale}/teacher`);
      await expect(page).toHaveURL(new RegExp(`/${locale}/teacher$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        id ? "Kontrol Guru & Sekolah" : "Teacher & School Mission Control"
      );

      await page.unrouteAll({ behavior: "wait" });
      await mockApi(page, locale, "ADMIN");
      const adminBaseUrl = getAdminBaseUrl();
      await page.route(`${adminBaseUrl}/${locale}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body><h1>Admin Portal Redirect</h1></body></html>",
        })
      );
      await page.goto(`/${locale}/admin`);
      await expect(page).toHaveURL(`${adminBaseUrl}/${locale}`);
    });
  });
}
