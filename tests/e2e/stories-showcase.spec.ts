import { expect, test } from "@playwright/test";

test.skip(process.env.E2E_LIVE_API !== "1", "Requires a disposable seeded API with pilot1");

for (const locale of ["en", "id"] as const) {
  test(`authored story and saved Buddy in Galaxy Showcase (${locale})`, async ({ page }) => {
    const id = locale === "id";
    await page.goto(`/${locale}/login`);
    await page.locator("#loginId").fill("pilot1");
    await page.locator("#password").fill("planet123");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/(id|en)\/dashboard$/);

    await page.goto(`/${locale}/stories`);
    const opening = page.getByRole("heading", { level: 3, name: /Ali/ });
    await opening.locator("../..").getByRole("button").click();
    const bookmarked = page.waitForResponse((response) =>
      response.url().endsWith("/terra_pebble-ch0/bookmark") && response.ok()
    );
    await page.getByRole("button", { name: "2", exact: true }).click();
    await bookmarked;
    await expect(page.getByText(id ? /Di samping liangnya/ : /Beside his cozy burrow/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await page.goto(`/${locale}/astro-buddy`);
    await page.locator("select").filter({ has: page.locator('option[value="Turbo"]') }).selectOption("Turbo");
    await page.getByRole("button", { name: id ? "Simpan Astro Buddy" : "Save Astro Buddy" }).click();
    await expect(page.getByText(id ? /berhasil disimpan/ : /has been saved/)).toBeVisible();

    await page.goto(`/${locale}/showcase`);
    await expect(page.getByText(id ? "Raka Turbo" : "Turbo Raka", { exact: true })).toBeVisible();
    await expect(page.getByText("Raka S.", { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
