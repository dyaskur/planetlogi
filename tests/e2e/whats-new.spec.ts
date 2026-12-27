import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    test(`public changelog in ${locale} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.route("**/api/**", route => route.fulfill({ status: 401, json: {} }));
      await page.goto("/" + locale + "/whats-new#update-2026-12-27");
      const digest = page.locator("#update-2026-12-27");
      await expect(page.getByRole("heading", { name: locale === "id" ? "Apa yang Baru" : "What's New" })).toBeVisible();
      await expect(digest.locator("h2")).toHaveText(locale === "id" ? "27 Desember 2026" : "27 December 2026");
      await expect(digest).toContainText(locale === "id" ? "Pembaruan · 12 perubahan" : "Update · 12 changes");
      await expect(digest.getByRole("article")).toHaveCount(5);
      await expect(digest.getByRole("img")).toHaveCount(5);
      await expect(digest.getByRole("listitem")).toHaveCount(3);
      await digest.locator("summary").click();
      await expect(digest.getByRole("listitem")).toHaveCount(7);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const img of await digest.getByRole("img").all()) {
        await img.scrollIntoViewIfNeeded();
        await expect(img).toHaveAttribute("src", new RegExp("/" + locale + "-"));
        await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(1200);
      }
      await digest.getByRole("button", { name: locale === "id" ? "Perbesar" : "View larger" }).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button", { name: locale === "id" ? "Fitur Baru" : "New Features" }).click();
      await expect(digest.getByRole("article")).toHaveCount(2);
      await expect(digest.locator('a[href="/' + locale + '/report"]')).toBeVisible();
      await page.getByRole("button", { name: locale === "id" ? "Perbaikan" : "Fixes", exact: true }).click();
      await expect(digest.getByRole("listitem")).toHaveCount(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }
}

test("copy fallback shares only the public entry URL", async ({ page }) => {
  await page.route("**/api/**", route => route.fulfill({ status: 401, json: {} }));
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/id/whats-new?source=example");
  const digest = page.locator("#update-2026-12-27");
  await digest.getByRole("button", { name: "Salin tautan" }).click();
  await expect(digest.getByRole("textbox")).toHaveValue(new URL("/id/whats-new#update-2026-12-27", page.url()).href);
});

test("changing language keeps the shared entry", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/**", route => route.fulfill({ status: 401, json: {} }));
  await page.goto("/en/whats-new#update-2026-12-27");
  await page.getByRole("button", { name: /Switch language to/ }).click();
  await expect(page).toHaveURL(/\/id\/whats-new#update-2026-12-27$/);
  await expect(page.getByRole("heading", { name: "Apa yang Baru" })).toBeVisible();
});
