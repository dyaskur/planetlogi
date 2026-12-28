import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    test(`launcher closes outside in ${locale} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.route("**/api/**", route => route.fulfill({ status: 500, json: {} }));
      await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: { id: "pilot", role: "STUDENT", displayName: "Nova", grade: 1, preferredLocale: locale, timezone: "Asia/Jakarta" } } }));
      await page.goto(`/${locale}/dashboard`);
      await page.getByRole("dialog").getByRole("button", { name: locale === "en" ? "Skip" : "Lewati" }).click();
      const launcher = page.locator('[data-menu="launcher"]');
      const trigger = launcher.locator('button[aria-expanded]');
      await trigger.click();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      for (const path of ["super-nova", "star-crew", "showcase"]) {
        await expect(launcher.locator(`a[href="/${locale}/${path}"]`)).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.mouse.click(10, 500);
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await trigger.click();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    });
  }
}
