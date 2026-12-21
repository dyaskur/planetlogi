import { test, expect } from "@playwright/test";

const LOCALES = ["en", "id"] as const;

for (const locale of LOCALES) {
  test.describe(`PlanetLogi Bilingual E2E (${locale.toUpperCase()})`, () => {
    test("Student Portal: Login -> Daily Orbit -> Training -> Stories -> Brain Galaxy", async ({ page }) => {
      await page.goto(`/${locale}/login`);
      await expect(page.getByText("PlanetLogi", { exact: true }).first()).toBeVisible();

      // Navigate across core student learning surfaces
      for (const slug of [
        "dashboard",
        "daily-orbit",
        "training",
        "academy",
        "astro-quiz",
        "stories",
        "super-nova",
        "star-duels",
        "leaderboard",
        "brain-galaxy",
      ]) {
        await page.goto(`/${locale}/${slug}`);
        await expect(page.locator("main")).toBeVisible();
      }
    });

    test("Parent, Teacher & Admin CMS Portals render cleanly", async ({ page }) => {
      for (const slug of ["parent", "profile-settings", "teacher", "admin"]) {
        await page.goto(`/${locale}/${slug}`);
        await expect(page.locator("main")).toBeVisible();
      }
    });
  });
}
