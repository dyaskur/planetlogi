import { test, expect } from "@playwright/test";

for (const locale of ["en", "id"] as const) for (const width of [375, 768, 1440]) {
  test(`${locale} reader completes and replays at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let bookmark = 1;
    let completed = false;
    const code = "terra_pebble-ch0";
    await page.route("**/api/v1/**", async route => {
      const url = new URL(route.request().url());
      const json = (body: unknown) => route.fulfill({ json: body });
      if (url.pathname === "/api/v1/auth/me" || url.pathname === "/api/v1/auth/refresh") return json({ user: { id: "student", role: "STUDENT", displayName: "Nova", preferredLocale: locale, grade: 1, astroCoins: 30, timezone: "Asia/Jakarta" } });
      if (url.pathname === "/api/v1/stories/planets") return json({ planets: [{ grade: 1, code: "terra_pebble", name: "Terra", accentColor: "#10B981", chapters: [{ code, index: 0, title: "Opening", unlockCostAc: 0, unlocked: true, lastPageRead: bookmark, pageCount: 20, completed }] }] });
      if (url.pathname.endsWith("/bookmark")) { bookmark = route.request().postDataJSON().page; completed ||= bookmark === 20; return json({ ok: true }); }
      if (url.pathname.endsWith(`/chapters/${code}`)) return json({ planetCode: "terra_pebble", planetName: "Terra", chapterCode: code, title: "Opening", accentColor: "#10B981", lastPageRead: bookmark, completed, pages: Array.from({ length: 20 }, (_, i) => ({ page: i + 1, sceneTheme: "space", text: `Page ${i + 1}` })) });
      return json({});
    });
    await page.goto(`/${locale}/stories`);
    await page.getByRole("heading", { name: "Opening" }).locator("../..").getByRole("button").click();
    await page.getByRole("button", { name: "20", exact: true }).click();
    await expect(page.getByRole("heading", { name: locale === "en" ? "The End" : "Tamat" })).toBeVisible();
    await expect.poll(() => completed).toBe(true);
    await page.getByRole("button", { name: locale === "en" ? "Back to Planet Worlds" : /Kembali/ }).first().click();
    await expect(page.getByRole("button", { name: /✓/ })).toBeVisible();
    await page.getByRole("button", { name: /✓/ }).click();
    await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
