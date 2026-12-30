import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "..", "..");

const COMBINED_URL = `http://localhost:${process.env.E2E_WEB_PORT ?? "5173"}`;
const PUBLIC_URL = `http://localhost:${process.env.E2E_PUBLIC_PORT ?? "5175"}`;
const STUDENT_URL = `http://localhost:${process.env.E2E_STUDENT_PORT ?? "5176"}`;
const PARENT_URL = `http://localhost:${process.env.E2E_PARENT_PORT ?? "5177"}`;
const TEACHER_URL = `http://localhost:${process.env.E2E_TEACHER_PORT ?? "5178"}`;

interface MockUser {
  id: string;
  role: "STUDENT" | "PARENT" | "TEACHER" | "SCHOOL_ADMIN" | "ADMIN";
  displayName: string;
  preferredLocale: "en" | "id";
  timezone: string;
  grade?: number;
}

async function mockApi(page: Page, user: MockUser | null) {
  await page.unroute("**/api/v1/**");
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/v1/auth/me") {
      if (!user) {
        return route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user }) });
    }
    if (path === "/api/v1/auth/logout") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    }
    if (path === "/api/v1/auth/live-feed" || path === "/api/v1/live-feed") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/billing/plans") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"plans":[]}' });
    }
    if (path === "/api/v1/billing/subscription") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accountId: user?.id ?? "guest",
          billingEnabled: false,
          planCode: "beta_all_access",
          planName: "Galaxy Open Beta",
          status: "ACTIVE",
          autoRenew: false,
          currentPeriodEnd: "2027-01-01T00:00:00Z",
          entitlements: {
            billingEnabled: false,
            planCode: "beta_all_access",
            allFeaturesUnlocked: true,
            fullStories: true,
            fullHotsAndQuiz: true,
            brainGalaxyHours: "08:00-20:00",
          },
          invoices: [],
        }),
      });
    }
    if (path === "/api/v1/leaderboard") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"entries":[],"nextResetAt":"2027-01-01T00:00:00Z"}' });
    }
    if (path === "/api/v1/notifications") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/bonus-gift") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"available":false,"rewardAc":0}' });
    }
    if (path === "/api/v1/profile/children") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"children":[]}' });
    }
    if (path === "/api/v1/profile/bundle") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          child: { studentId: "stu-1", displayName: "Alya", grade: 3 },
          settings: { otpEnabled: false, language: "en", brainGalaxyDailyCapMin: 25 },
        }),
      });
    }
    if (path === "/api/v1/parent/overview") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          child: { studentId: "stu-1", firstName: "Alya", displayName: "Alya", grade: 3, loginId: "alya3", curriculum: "KURIKULUM_MERDEKA", schoolName: "", schoolManaged: false },
          streakDays: 4,
          cryoShields: 1,
          masteryCount: 2,
          competentCount: 1,
          beginningCount: 1,
          incompleteCount: 0,
          focusSkills: [],
          strengthSkills: [],
        }),
      });
    }
    if (path === "/api/v1/parent/insights" || path === "/api/v1/parent/skill-insights") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          studentId: "stu-1",
          studentName: "Alya",
          grade: 3,
          locale: "en",
          curriculum: "ALL",
          generatedAt: "2026-12-30T00:00:00Z",
          status: "NO_HISTORY",
          attemptedSkillsCount: 0,
          weakSkillsCount: 0,
          sparseSkillsCount: 0,
          masteredSkillsCount: 0,
          unattemptedCount: 0,
          prioritySkills: [],
          neverAttempted: [],
        }),
      });
    }
    if (path === "/api/v1/profile/digest-preferences" || path === "/api/v1/parent/digest/settings") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"enabled":false,"channel":"email","locale":"en","dayOfWeek":0,"hourLocal":18,"timezone":"Asia/Jakarta"}',
      });
    }
    if (path === "/api/v1/teacher/classes") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"classes":[]}' });
    }
    if (path === "/api/v1/dashboard") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          student: { displayName: "Alya", grade: 3, starPoints: 10, astroCoins: 5, level: 2, xp: 40, xpNextLevel: 100 },
          dailyOrbit: { open: true, completedToday: false, streak: 4, cryoShields: 1 },
          highlights: [],
        }),
      });
    }
    if (path === "/api/v1/assignments") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/tts/capabilities") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflow, "horizontal overflow detected").toBe(false);
}

test.describe("isolated web portal entry points", () => {
  // WebKit bypasses page.route() on navigations controlled by a claimed Workbox SW
  // (sw.js isolation and /api/ denylist are verified in verify-web-portals.mjs).
  test.use({ serviceWorkers: "block" });

  test("public portal serves prerendered landing and portal chooser in EN and ID", async ({ page }) => {
    await mockApi(page, null);
    for (const [path, expectedHeading] of [
      ["/en/landing", /PlanetLogi|Math|Cosmic|Galaxy/i],
      ["/id/landing", /PlanetLogi|Matematika|Galaksi/i],
      ["/en/portals", /Where would you like to go/i],
      ["/id/login", /Mau menuju ke portal mana/i],
      ["/en/assignments", /Where would you like to go/i],
    ] as const) {
      await page.goto(`${PUBLIC_URL}${path}`);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("h1")).toContainText(expectedHeading);
      await assertNoHorizontalOverflow(page);
    }

    await page.goto(`${PUBLIC_URL}/en/assignments`);
    await expect(page.getByRole("status")).toContainText(/more than one portal/i);

    expect(existsSync(resolve(REPO_ROOT, "apps/web/dist-portals/public/manifest.webmanifest"))).toBe(false);
    const manifestRes = await page.request.get(`${PUBLIC_URL}/manifest.webmanifest`);
    const contentType = manifestRes.headers()["content-type"] ?? "";
    expect(manifestRes.status() === 404 || contentType.includes("text/html")).toBe(true);
  });

  test("student portal emits PlanetLogi Learn manifest and blocks wrong role", async ({ page }) => {
    const manifestRes = await page.request.get(`${STUDENT_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.id).toBe("/?portal=student");
    expect(manifest.name).toBe("PlanetLogi Learn");

    await mockApi(page, null);
    await page.goto(`${STUDENT_URL}/en/login`);
    await expect(page.getByText("Student Portal")).toBeVisible();
    await expect(page.locator('a[href="/en/register"]')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent",
      preferredLocale: "id",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${STUDENT_URL}/id/dashboard`);
    await expect(page.getByRole("heading", { name: /portal yang berbeda/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Keluar & Ganti Akun/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("parent portal emits PlanetLogi Parent manifest, renders parent shell, and blocks student", async ({ page }) => {
    const manifestRes = await page.request.get(`${PARENT_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.id).toBe("/?portal=parent");
    expect(manifest.name).toBe("PlanetLogi Parent");

    await mockApi(page, {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent User",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${PARENT_URL}/en/parent`);
    await expect(page.getByText("PlanetLogi Parent")).toBeVisible();
    await expect(page.locator('nav a[href="/en/profile-settings/subscription"]')).toHaveCount(1);
    await assertNoHorizontalOverflow(page);

    await page.goto(`${PARENT_URL}/id/profile-settings/subscription`);
    await expect(page.locator("h1")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Kid",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
      grade: 3,
    });
    await page.goto(`${PARENT_URL}/en/parent`);
    await expect(page.getByRole("heading", { name: /different portal/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("teacher portal allows teacher and admin, omits PWA manifest, and blocks student", async ({ page }) => {
    expect(existsSync(resolve(REPO_ROOT, "apps/web/dist-portals/teacher/manifest.webmanifest"))).toBe(false);
    const manifestRes = await page.request.get(`${TEACHER_URL}/manifest.webmanifest`);
    const contentType = manifestRes.headers()["content-type"] ?? "";
    expect(manifestRes.status() === 404 || contentType.includes("text/html")).toBe(true);

    await mockApi(page, {
      id: "adm-1",
      role: "ADMIN",
      displayName: "Platform Admin",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${TEACHER_URL}/en/teacher`);
    await expect(page.getByText("PlanetLogi Teacher")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Kid",
      preferredLocale: "id",
      timezone: "Asia/Jakarta",
      grade: 3,
    });
    await page.goto(`${TEACHER_URL}/id/teacher`);
    await expect(page.getByRole("heading", { name: /portal yang berbeda/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("legacy combined web build keeps existing routes working unchanged", async ({ page }) => {
    await mockApi(page, null);
    for (const path of ["/en/landing", "/en/login", "/en/register", "/en/pricing", "/en/help", "/en/whats-new", "/en/admin"]) {
      await page.goto(`${COMBINED_URL}${path}`);
      await expect(page.locator("h1")).toBeVisible();
      await assertNoHorizontalOverflow(page);
    }
  });
});
