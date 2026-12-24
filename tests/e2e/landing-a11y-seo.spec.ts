import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const deployed = process.env.LANDING_SMOKE === "1";
const webDistDir = resolve(__dirname, "../../apps/web/dist");
const SITE_ORIGIN = (process.env.SITE_ORIGIN || "https://planetlogi.com").replace(/\/+$/, "");

const LOCALE_EXPECTATIONS = {
  en: {
    h1: "Turn Elementary Math into a Daily Galaxy Adventure",
    label: "Your answer",
    checkButton: "Check Answer",
    wrongFeedback: /Almost!/,
    correctFeedback: /Spot on!/,
    grades: ["Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6"],
    switchCode: "ID",
    nextLocale: "id",
    accountMenu: "Account menu",
    moreMenu: "More Options",
    appLauncher: "Galaxy Apps",
    notifications: "Notifications",
    bonusGift: "Bonus Gift",
    closeLabel: "Close",
    subjectMath: "Galaxy Math",
    languageLabel: "Language",
    primaryNav: "Primary navigation",
    loginCta: "Start Learning Free",
    pricingCta: "View Plans (IDR & USD)",
  },
  id: {
    h1: "Ubah Matematika SD Jadi Petualangan Galaksi Harian",
    label: "Jawabanmu",
    checkButton: "Periksa Jawaban",
    wrongFeedback: /Hampir benar!/,
    correctFeedback: /Tepat sekali!/,
    grades: ["Kelas 1", "Kelas 2", "Kelas 3", "Kelas 4", "Kelas 5", "Kelas 6"],
    switchCode: "EN",
    nextLocale: "en",
    accountMenu: "Menu akun",
    moreMenu: "Menu Lainnya",
    appLauncher: "Aplikasi Galaksi",
    notifications: "Notifikasi",
    bonusGift: "Hadiah Bonus",
    closeLabel: "Tutup",
    subjectMath: "Matematika Galaksi",
    languageLabel: "Bahasa",
    primaryNav: "Navigasi utama",
    loginCta: "Mulai Belajar Gratis",
    pricingCta: "Lihat Paket (IDR & USD)",
  },
} as const;

async function assertHeaderBoundsAndTargets(page: Page, contextLabel: string) {
  const issues = await page.evaluate(() => {
    const problems: string[] = [];
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (overflow > 0) {
      problems.push(`Document horizontal overflow: ${overflow}px`);
    }

    const header = document.querySelector("header");
    if (!header) {
      problems.push("Missing <header>");
      return problems;
    }
    const headerRect = header.getBoundingClientRect();
    if (header.scrollWidth > header.clientWidth + 1) {
      problems.push(`Header scrollWidth ${header.scrollWidth} > clientWidth ${header.clientWidth}`);
    }

    const visibleControls = Array.from(header.querySelectorAll("a, button")).filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    for (const el of visibleControls) {
      const rect = el.getBoundingClientRect();
      const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim();
      if (rect.left < headerRect.left - 1 || rect.right > headerRect.right + 1) {
        problems.push(`Control "${label}" clips horizontally (${rect.left.toFixed(1)}..${rect.right.toFixed(1)} vs ${headerRect.left.toFixed(1)}..${headerRect.right.toFixed(1)})`);
      }
      if (rect.top < headerRect.top - 1 || rect.bottom > headerRect.bottom + 1) {
        problems.push(`Control "${label}" clips vertically (${rect.top.toFixed(1)}..${rect.bottom.toFixed(1)} vs ${headerRect.top.toFixed(1)}..${headerRect.bottom.toFixed(1)})`);
      }
      if (rect.height < 43.5 || rect.width < 43.5) {
        problems.push(`Control "${label}" size ${rect.width.toFixed(1)}×${rect.height.toFixed(1)}px < 44px`);
      }
    }

    for (let i = 0; i < visibleControls.length; i++) {
      for (let j = i + 1; j < visibleControls.length; j++) {
        const a = visibleControls[i]!.getBoundingClientRect();
        const b = visibleControls[j]!.getBoundingClientRect();
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 2 && overlapY > 2) {
          const la = (visibleControls[i]!.getAttribute("aria-label") || visibleControls[i]!.textContent || "").trim();
          const lb = (visibleControls[j]!.getAttribute("aria-label") || visibleControls[j]!.textContent || "").trim();
          problems.push(`Header controls overlap: "${la}" and "${lb}"`);
        }
      }
    }

    return problems;
  });

  expect(issues, contextLabel).toEqual([]);
}

async function mockAuthenticatedStudent(page: Page, locale: "en" | "id") {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        user: {
          id: "student-1",
          role: "STUDENT",
          displayName: "Pilot Raka",
          preferredLocale: locale,
          timezone: "Asia/Jakarta",
          currentStreak: 128,
        },
      },
    })
  );
  await page.route("**/api/v1/notifications**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "notif-1",
            title: locale === "id" ? "Misi Baru" : "New Mission",
            body: locale === "id" ? "Orbit Harian siap!" : "Daily Orbit is ready!",
            read: false,
          },
        ],
      },
    })
  );
  await page.route("**/api/v1/bonus-gift**", (route) =>
    route.fulfill({
      json: { claimed: false, rewardAc: 5 },
    })
  );
  await page.route("**/api/v1/daily-orbit/today**", (route) =>
    route.fulfill({
      json: {
        completedCount: 0,
        todaySpBreakdown: { dailyOrbit: 0, starDuels: 0, sundayMeteor: 0, totalToday: 0 },
      },
    })
  );
  await page.route("**/api/v1/streak/status", (route) =>
    route.fulfill({ json: { currentStreak: 128, cryoShields: 2 } })
  );
}

for (const locale of ["en", "id"] as const) {
  const expected = LOCALE_EXPECTATIONS[locale];

  test(`prerendered dist HTML has crawlable localized content and SEO tags without JS (${locale})`, () => {
    test.skip(!deployed, "Requires a production build");
    for (const relPath of [`${locale}/landing.html`, `${locale}.html`]) {
      const html = readFileSync(resolve(webDistDir, relPath), "utf8");

      expect(html, relPath).toContain(`<html lang="${locale}">`);
      expect((html.match(/<title>/g) ?? []).length, `single <title> in ${relPath}`).toBe(1);
      expect(
        (html.match(/<meta\s+name="description"/g) ?? []).length,
        `single meta description in ${relPath}`
      ).toBe(1);
      expect(html, relPath).toContain(
        `<link rel="canonical" href="${SITE_ORIGIN}/${locale}/landing" />`
      );
      expect(html, relPath).toContain(
        `<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/en/landing" />`
      );
      expect(html, relPath).toContain(
        `<link rel="alternate" hreflang="id" href="${SITE_ORIGIN}/id/landing" />`
      );
      expect(html, relPath).toContain(
        `<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/en/landing" />`
      );

      expect(html, relPath).not.toContain('<div id="root"></div>');
      expect(html, relPath).toContain(`<h1`);
      expect(html, relPath).toContain(expected.h1);
      expect(html, relPath).toContain(`href="/${locale}/login"`);
      expect(html, relPath).toContain(`href="/${locale}/pricing"`);
      expect(html, relPath).toContain(`href="/${expected.nextLocale}/landing"`);
      expect(html, relPath).toContain('for="landing-demo-answer"');
      expect(html, relPath).not.toMatch(/<label[^>]*sr-only[^>]*for="landing-demo-answer"|<label[^>]*for="landing-demo-answer"[^>]*sr-only/);
      expect(html, relPath).toContain('id="landing-demo-answer"');
      expect(html, relPath).toContain('role="status"');
      expect(html, relPath).toContain('aria-live="polite"');
      expect(html, relPath).toContain("<h3");

      for (const grade of expected.grades) {
        expect(html, `${grade} in ${relPath}`).toContain(grade);
      }
      for (const shortCode of ["G1", "G2", "G3", "G4", "G5", "G6"]) {
        expect(html, `no ${shortCode} in ${relPath}`).not.toContain(`🪐 ${shortCode}`);
        expect(html, `no >${shortCode}< in ${relPath}`).not.toContain(`>${shortCode}<`);
      }

      expect(html, relPath).not.toMatch(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*?<button\b/i);
      expect(html, relPath).not.toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?<a\b/i);
    }
  });

  test(`browser renders landing HTML cleanly with JavaScript disabled (${locale})`, async ({
    browser,
  }) => {
    test.skip(!deployed, "Requires a static deployment");
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 375, height: 812 },
    });
    try {
      const page = await context.newPage();
      for (const route of [
        { path: `/${locale}/landing`, finalPath: `/${locale}/landing` },
        { path: `/${locale}/landing/`, finalPath: `/${locale}/landing` },
        { path: `/${locale}/`, finalPath: `/${locale}` },
      ]) {
        const response = await page.goto(route.path);
        expect(response?.status(), route.path).toBe(200);
        expect(new URL(page.url()).pathname, route.path).toBe(route.finalPath);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(expected.h1);
        await expect(page.getByLabel(expected.label)).toBeVisible();
        await expect(page.getByRole("link", { name: expected.pricingCta })).toBeVisible();
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
          "href",
          `${SITE_ORIGIN}/${locale}/landing`
        );
        await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
          "href",
          `${SITE_ORIGIN}/en/landing`
        );
        await expect(page.locator('link[rel="alternate"][hreflang="id"]')).toHaveAttribute(
          "href",
          `${SITE_ORIGIN}/id/landing`
        );
        await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
          "href",
          `${SITE_ORIGIN}/en/landing`
        );
        for (const grade of expected.grades) {
          await expect(page.getByRole("listitem").filter({ hasText: grade })).toBeVisible();
        }
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `no-JS 375px overflow on ${route.path}`).toBeLessThanOrEqual(0);
      }
    } finally {
      await context.close();
    }
  });

  test(`landing demo accessibility, live region, client mounting, and routing (${locale})`, async ({
    page,
  }) => {
    await page.route("**/api/v1/auth/me", route => route.fulfill({ json: { user: null } }));
    await page.route("**/api/v1/billing/plans**", route =>
      route.fulfill({ json: { billingEnabled: false, plans: [] } })
    );
    await page.route("**/api/v1/auth/live-feed**", route =>
      route.fulfill({ json: { items: [] } })
    );
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto(`/${locale}/landing`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(expected.h1);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);

    await expect(page.getByRole("navigation", { name: expected.primaryNav })).toBeVisible();
    await expect(page.getByRole("button", { name: expected.checkButton })).toBeVisible();

    // Zero nested interactive controls
    await expect(page.locator("a button, button a, a a, button button")).toHaveCount(0);

    // Explicit visible label associated with input + stem description
    const label = page.locator('label[for="landing-demo-answer"]');
    await expect(label).toHaveText(expected.label);
    const labelBox = await label.boundingBox();
    expect(labelBox?.width ?? 0).toBeGreaterThan(10);
    expect(labelBox?.height ?? 0).toBeGreaterThan(10);

    const input = page.getByLabel(expected.label);
    await expect(input).toHaveAttribute("aria-describedby", "landing-demo-stem");

    // Live region semantics & keyboard submission
    const liveRegion = page.getByRole("status");
    await expect(liveRegion).toHaveAttribute("aria-live", "polite");
    await expect(liveRegion).toHaveAttribute("aria-atomic", "true");

    await expect(input).toBeEnabled();
    await input.focus();
    await expect(input).toBeFocused();
    await page.keyboard.type("99");
    await input.press("Enter");
    await expect(liveRegion).toContainText(expected.wrongFeedback);
    await expect(input).toHaveAttribute("aria-invalid", "true");

    // A repeated attempt replaces the feedback node even when the text is unchanged.
    const firstFeedback = await liveRegion.locator("p").elementHandle();
    await input.press("Enter");
    await expect(liveRegion).toContainText(expected.wrongFeedback);

    expect(await firstFeedback?.evaluate((node) => node.isConnected)).toBe(false);

    // Equivalent accepted answers
    for (const answer of ["1", "1,0", "4/4"]) {
      await input.fill(answer);
      await input.press("Enter");
      await expect(liveRegion).toContainText(expected.correctFeedback);
      await expect(input).not.toHaveAttribute("aria-invalid", "true");
    }

    // Localized grade labels (no G1..G6)
    for (const grade of expected.grades) {
      await expect(page.getByRole("listitem").filter({ hasText: grade })).toBeVisible();
    }
    for (const shortCode of ["G1", "G2", "G3", "G4", "G5", "G6"]) {
      await expect(page.getByText(shortCode, { exact: true })).toHaveCount(0);
    }

    // WCAG 2.5.3 Label-in-Name locale switcher updates route, lang, title, and h1
    const switcher = page.getByRole("link", {
      name: new RegExp(`^${expected.switchCode}\\b`),
    });
    await expect(switcher).toBeVisible();
    await expect(switcher).toContainText(expected.switchCode);
    await switcher.click();
    await expect(page).toHaveURL(new RegExp(`/${expected.nextLocale}/landing/?$`));
    await expect(page.locator("html")).toHaveAttribute("lang", expected.nextLocale);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      LOCALE_EXPECTATIONS[expected.nextLocale].h1
    );
    await expect(page).toHaveTitle(/PlanetLogi/);

    // Switch back and verify primary/secondary CTA routing
    await page.goto(`/${locale}/landing`);
    await page.getByRole("link", { name: expected.pricingCta }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/pricing$`));

    await page.goto(`/${locale}/landing`);
    await page.locator("main").getByRole("link", { name: expected.loginCta }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));

    await page.goto(`/${locale}/`);
    await page.getByLabel(expected.label).fill("1");
    await page.getByRole("button", { name: expected.checkButton }).click();
    await expect(page.getByRole("status")).toContainText(expected.correctFeedback);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test(`responsive header bounds across 375, 768, and 1440px (${locale})`, async ({ page }) => {
    await mockAuthenticatedStudent(page, locale);

    await page.goto(`/${locale}/landing`);
    await expect(page.getByLabel(expected.label)).toBeEnabled();
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await assertHeaderBoundsAndTargets(page, `${locale}/landing @ ${width}px`);
    }

    await page.goto(`/${locale}/dashboard`);
    await expect(page.getByRole("button", { name: expected.accountMenu })).toBeVisible();
    await expect(page.getByRole("button", { name: expected.bonusGift })).toBeVisible();
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await assertHeaderBoundsAndTargets(page, `${locale}/dashboard @ ${width}px`);
    }

    await page.getByRole("button", { name: expected.appLauncher }).click();
    const launcherHeading = page.locator("header").getByText(expected.appLauncher, { exact: true });
    await expect(launcherHeading).toBeVisible();
    const launcherBox = await launcherHeading.locator("..").boundingBox();
    expect(launcherBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((launcherBox?.x ?? 999) + (launcherBox?.width ?? 999)).toBeLessThanOrEqual(375);

    await page.keyboard.press("Escape");
    await expect(launcherHeading).toHaveCount(0);

    await page.getByRole("button", { name: expected.moreMenu }).click();
    await expect(
      page.locator("header").getByText(expected.subjectMath).filter({ visible: true })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: expected.bonusGift })).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(expected.languageLabel) })).toBeVisible();
    await expect(page.getByRole("button", { name: new RegExp(expected.notifications) })).toBeVisible();

    await page.getByRole("button", { name: new RegExp(expected.notifications) }).click();
    const notifPanel = page.locator("header > div.fixed").filter({ hasText: expected.notifications });
    await expect(notifPanel).toBeVisible();
    await expect(notifPanel).toHaveAttribute("role", "region");
    await expect(notifPanel).toHaveAttribute("aria-label", expected.notifications);
    await expect(notifPanel).toBeFocused();
    const notifBox = await notifPanel.boundingBox();
    expect(notifBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((notifBox?.x ?? 999) + (notifBox?.width ?? 999)).toBeLessThanOrEqual(375);

    await page.keyboard.press("Escape");
    await expect(notifPanel).toHaveCount(0);
    await expect(page.getByRole("button", { name: expected.moreMenu })).toBeFocused();

    // Close button dismisses the panel and restores focus to the trigger.
    await page.getByRole("button", { name: expected.moreMenu }).click();
    await page.getByRole("button", { name: new RegExp(expected.notifications) }).click();
    await expect(notifPanel).toBeVisible();
    await notifPanel.getByRole("button", { name: expected.closeLabel }).click();
    await expect(notifPanel).toHaveCount(0);
    await expect(page.getByRole("button", { name: expected.moreMenu })).toBeFocused();

    // Clicking outside dismisses the panel without stealing focus back to the trigger.
    await page.getByRole("button", { name: expected.moreMenu }).click();
    await page.getByRole("button", { name: new RegExp(expected.notifications) }).click();
    await expect(notifPanel).toBeVisible();
    const outsideTab = page.getByRole("tab").first();
    await outsideTab.click();
    await expect(notifPanel).toHaveCount(0);
    await expect(outsideTab).toBeFocused();
    await expect(page.getByRole("button", { name: expected.moreMenu })).not.toBeFocused();
  });
}
