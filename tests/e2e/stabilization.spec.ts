import { expect, test } from "@playwright/test";
import { getAdminBaseUrl } from "./e2eOrigins";

const LIVE_API = process.env.E2E_LIVE_API === "1";

for (const locale of ["en", "id"] as const) {
  test(`landing page accessibility, live demo, and no nested links (${locale})`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto(`/${locale}/landing`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // No nested <button> inside <a>
    const nestedCount = await page.locator("a button, button a").count();
    expect(nestedCount).toBe(0);

    // WCAG 2.5.3 Label-in-Name on locale switcher link
    const expectedCode = locale === "en" ? "ID" : "EN";
    const localeSwitcher = page.getByRole("link", { name: new RegExp(`^${expectedCode}\\b`) });
    await expect(localeSwitcher).toBeVisible();
    await expect(localeSwitcher).toContainText(expectedCode);

    // Accessible demo input & polite live region
    const input = page.getByLabel(locale === "id" ? "Jawabanmu" : "Your answer");
    await expect(input).toBeVisible();
    await input.fill("99");
    await page.getByRole("button", { name: locale === "id" ? "Periksa Jawaban" : "Check Answer" }).click();
    await expect(page.getByRole("status")).toContainText(locale === "id" ? /Hampir benar/ : /Almost/);

    await input.fill("1");
    await page.getByRole("button", { name: locale === "id" ? "Periksa Jawaban" : "Check Answer" }).click();
    await expect(page.getByRole("status")).toContainText(locale === "id" ? /Tepat sekali/ : /Spot on/);

    expect(pageErrors).toEqual([]);
  });

  test(`mobile 375px has zero horizontal overflow on login, landing, and app shell (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    for (const path of [`/${locale}/landing`, `/${locale}/login`, `/${locale}/pricing`]) {
      await page.goto(path);
      await expect(page.locator("body")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
    }
  });
}

test.describe("Live Full-Stack 4-Portal E2E", () => {
  test.skip(
    !LIVE_API,
    "Set E2E_LIVE_API=1 with running API + Postgres + Redis (seeded via `make api-seed-e2e` / SEED_DEMO_STAFF=true in non-production) to run live portal flows"
  );

  test("Student portal real login and full learning navigation", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/id/login");
    await page.locator("#loginId").fill("pilot1");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(id|en)\/dashboard$/);

    // Zero nested buttons inside links on dashboard
    expect(await page.locator("a button, button a").count()).toBe(0);

    // Check key student portals load cleanly against live Go API
    for (const slug of [
      "daily-orbit",
      "training",
      "academy",
      "astro-quiz",
      "stories",
      "super-nova",
      "star-duels",
      "star-crew",
      "leaderboard",
      "brain-galaxy",
      "report",
      "streak",
    ]) {
      await page.goto(`/en/${slug}`);
      await expect(page.getByRole("heading", { level: 1 }), `heading on /en/${slug}`).toBeVisible();
      await expect(
        page.locator("main").getByText(/Preparing launchpad\.\.\.|Menyiapkan landasan roket\.\.\./),
        `loading finished on /en/${slug}`
      ).toHaveCount(0);
      await expect(
        page.locator("main [role='alert']"),
        `no error alert on /en/${slug}`
      ).toHaveCount(0);

      if (slug === "daily-orbit") {
        // Either the 10-question orbit map is live (Q1 button) or operating hours closed notice is shown
        const q1OrClosed = page
          .getByRole("button", { name: /Q1/ })
          .or(page.getByRole("heading", { level: 1, name: /recharging/i }));
        await expect(q1OrClosed.first()).toBeVisible();
      }
    }

    // Mobile 375px check while authenticated
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/en/dashboard");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(pageErrors).toEqual([]);
  });

  test("Parent portal real login, overview, profile settings, and custom assignments", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/en/login");
    await page.locator("#loginId").fill("parent@planetlogi.local");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(id|en)\/parent$/);
    await expect(page.locator("a button, button a")).toHaveCount(0);
    // Bonus Gift button is student-only and must not appear for parents
    await expect(page.getByRole("button", { name: /Bonus Gift|Hadiah Bonus/i })).toHaveCount(0);

    await page.goto("/en/profile-settings");
    await expect(page.getByText(/Budi Santoso/)).toBeVisible();
    await expect(page.locator("a button, button a")).toHaveCount(0);

    await page.goto("/en/assignments");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Create Personalised Assignment/i })
    ).toBeVisible();
    await expect(
      page.locator("main").getByText(/Preparing launchpad\.\.\.|Menyiapkan landasan roket\.\.\./)
    ).toHaveCount(0);
    await expect(page.locator("main [role='alert']")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test("Teacher portal real login, classes, real heatmap skills, and bulk assignment", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/en/login");
    await page.locator("#loginId").fill("teacher@planetlogi.local");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(id|en)\/teacher$/);
    await expect(page.getByRole("combobox").first()).toContainText("1-Alpha");

    await page.getByRole("button", { name: /Proficiency Heatmap|Peta Penguasaan/i }).click();
    await expect(page.locator("main")).toContainText("%");

    await page.getByRole("button", { name: /Bulk Assignments|Tugas Massal/i }).click();
    await page.getByLabel(/Assignment Title|Judul Tugas/i).fill("Stabilization Drill");
    await page.getByLabel(/Due Date|Batas Waktu/i).fill("2027-04-01");
    await page.getByRole("button", { name: /Assign to Class|Kirim ke Kelas/i }).click();
    await expect(page.getByText(/Assigned to \d+ students|Berhasil ditugaskan ke \d+ siswa/i)).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("Admin CMS real login, overview, and bilingual publish", async ({ page }) => {
    const adminBaseUrl = getAdminBaseUrl();
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    // Verify web login hands off ADMIN to the standalone admin origin.
    const adminOrigin = new URL(adminBaseUrl).origin;
    await page.goto("/en/login");
    await page.locator("#loginId").fill("admin@planetlogi.local");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(
      (url) =>
        url.origin === adminOrigin &&
        /^\/(id|en)(\/login)?$/.test(url.pathname) &&
        url.search === ""
    );

    // Sign in on the separate admin host and verify CMS overview & Generator Tester.
    await page.goto(`${adminBaseUrl}/en/login`);
    await page.locator("#admin-identifier").fill("admin@planetlogi.local");
    await page.locator("#admin-password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(new RegExp(`^${adminBaseUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(id|en)$`));
    await expect(page.getByText("g3_custom_rocket_fuel")).toBeVisible();

    await page.getByRole("button", { name: /Generator Tester/i }).click();
    await expect(page.getByRole("main").getByText("EN", { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("ID", { exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
