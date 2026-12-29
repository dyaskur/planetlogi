import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    test(`Buddy save failure and Showcase states (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: { id: "student-1", role: "STUDENT", displayName: "Raka", grade: 1, preferredLocale: locale, timezone: "Asia/Jakarta" } } }));
      await page.route("**/api/v1/customization/options**", route => route.fulfill({ json: { buddySaved: false, buddy: { bodyShape: "round", colorHex: "#6366F1", hornsStyle: "antennae", eyesStyle: "bright", mouthStyle: "smile", adjective: "Starry", fullName: "Starry Raka", avatarPackId: "space_pets", avatarItemId: "astro_fox" }, colors: ["#6366F1", "#22D3EE"], adjectives: ["Starry"], avatarPacks: [{ id: "space_pets", name: "Space Pets", items: ["astro_fox"] }] } }));
      await page.route("**/api/v1/customization/buddy", route => route.fulfill({ status: 500, json: { message: "offline" } }));
      await page.route("**/api/v1/showcase**", route => route.fulfill({ json: { entries: [] } }));
      await page.goto(`/${locale}/showcase`);
      await page.getByRole("link", { name: locale === "id" ? "Buat Astro Buddy-mu" : "Create your Astro Buddy" }).click();
      await expect(page.getByRole("heading", { name: locale === "id" ? "Raka Berbintang" : "Starry Raka", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /astro fox/i })).toHaveCount(0);
      await page.locator('button[aria-pressed="false"]').first().click();
      const dialog = page.waitForEvent("dialog");
      const back = page.goBack({ waitUntil: "commit", timeout: 3000 }).catch(() => undefined);
      const warning = await dialog;
      expect(warning.type()).toBe("confirm");
      await warning.dismiss();
      await back;
      await expect(page).toHaveURL(new RegExp("/astro-buddy"));
      await page.getByRole("button", { name: locale === "id" ? "Simpan Astro Buddy" : "Save Astro Buddy" }).click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page.locator('button[aria-pressed="true"]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.goto(`/${locale}/showcase`);
      await expect(page.getByText(locale === "id" ? "Simpan Astro Buddy-mu untuk tampil di etalase." : "Save your Astro Buddy to join the showcase.")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}
