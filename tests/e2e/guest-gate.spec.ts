import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

for (const locale of ["en", "id"] as const) {
  for (const { width, height } of VIEWPORTS) {
    test(`signed-out visitors are sent to login, public pages stay open (${locale} @ ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.route("**/api/v1/**", (route) => route.fulfill({ status: 401, json: {} }));

      for (const slug of ["dashboard", "daily-orbit", "streak", "training", "report"]) {
        await page.goto(`/${locale}/${slug}`);
        await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));
        await expect(page.getByText(/Welcome back|Selamat datang kembali/)).toHaveCount(0);
      }

      for (const slug of ["pricing", "help", "whats-new"]) {
        await page.goto(`/${locale}/${slug}`);
        await expect(page).toHaveURL(new RegExp(`/${locale}/${slug}$`));
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          `horizontal overflow on ${slug}`
        ).toBeLessThanOrEqual(0);
      }
    });
  }
}

test("dashboard shows a dash, not zero, while the shield balance is unavailable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "student-gate",
          role: "STUDENT",
          displayName: "Pilot Nova",
          preferredLocale: "en",
          timezone: "Asia/Jakarta",
          grade: 1,
          totalSp: 40,
          astroCoins: 7,
        },
      },
    })
  );
  await page.goto("/en/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Pilot Nova");
  await expect(page.getByText("– / 3")).toBeVisible();
  await expect(page.getByText("0 / 3")).toHaveCount(0);
});
