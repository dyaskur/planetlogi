import { expect, test } from "@playwright/test";

for (const locale of ["en", "id"]) {
  for (const width of [375, 768, 1440]) {
    test(`badge month follows student calendar and manual selection (${locale}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: {
        id: "student-1", role: "STUDENT", displayName: "Nova", grade: 3,
        preferredLocale: locale, timezone: "Asia/Jakarta",
      } } }));
      const months: (string | null)[] = [];
      await page.route("**/api/v1/badges/calendar**", route => {
        const month = new URL(route.request().url()).searchParams.get("month");
        months.push(month);
        return route.fulfill({ json: { cards: [{
          date: `${month ?? "2027-02"}-01`, dayOfMonth: 1, tier: 0, state: "EXPIRED", recoverCostAc: 20,
        }] } });
      });
      await page.clock.setFixedTime(new Date("2027-02-01T00:00:00Z"));
      await page.goto(`/${locale}/achievement`);
      const picker = page.getByRole("combobox");
      await expect(picker).toHaveValue("2027-02");
      expect(months[0]).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await picker.selectOption("2026-12");
      await expect.poll(() => months.at(-1)).toBe("2026-12");
      await expect(picker).toHaveValue("2026-12");
    });
  }
}
