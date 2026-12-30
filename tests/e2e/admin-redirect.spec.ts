import { expect, test } from "@playwright/test";
import { getAdminBaseUrl } from "./e2eOrigins";

const EXPECTED_ADMIN_ORIGIN = getAdminBaseUrl();

test.describe("Admin portal cross-host redirects and callers", () => {
  for (const locale of ["en", "id"] as const) {
    test(`legacy /${locale}/admin bookmarks redirect to ${EXPECTED_ADMIN_ORIGIN}/${locale}`, async ({
      page,
    }) => {
      const targetUrl = `${EXPECTED_ADMIN_ORIGIN}/${locale}`;
      let adminHitCount = 0;

      await page.route(`${EXPECTED_ADMIN_ORIGIN}/**`, (route) => {
        adminHitCount += 1;
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body><h1>Admin Portal Stub</h1></body></html>",
        });
      });

      // Guest redirect on exact path and nested subpath.
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({ status: 401, json: { detail: "unauthenticated" } })
      );
      await page.route("**/api/v1/auth/refresh", (route) =>
        route.fulfill({ status: 401, json: { detail: "unauthenticated" } })
      );

      for (const path of [
        `/${locale}/admin`,
        `/${locale}/admin?review=r2&token=secret#secret-frag`,
        `/${locale}/admin/schools?next=/evil#secret-frag`,
      ]) {
        await page.goto(path);
        await expect(page).toHaveURL(targetUrl);
        const parsed = new URL(page.url());
        expect(parsed.search).toBe("");
        expect(parsed.hash).toBe("");
      }

      // Authenticated staff redirect still sends only locale-only destination.
      await page.unroute("**/api/v1/auth/me");
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({
          json: {
            user: {
              id: "adm-1",
              role: "ADMIN",
              displayName: "Admin",
              preferredLocale: locale,
              timezone: "Asia/Jakarta",
            },
          },
        })
      );
      await page.goto(`/${locale}/admin`);
      await expect(page).toHaveURL(targetUrl);
      expect(adminHitCount).toBeGreaterThanOrEqual(3);
    });

    test(`offline installed-PWA transition card renders cleanly (${locale})`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, "onLine", {
          configurable: true,
          get: () => false,
        });
      });
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({ status: 401, json: { detail: "unauthenticated" } })
      );

      for (const viewport of [
        { width: 375, height: 812 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto(`/${locale}/admin`);
        const card = page.getByTestId("admin-portal-redirect");
        await expect(card).toBeVisible();
        await expect(
          card.locator(`a[href="${EXPECTED_ADMIN_ORIGIN}/${locale}"]`)
        ).toBeVisible();
        await expect(card.locator(`a[href="/${locale}"]`)).toBeVisible();

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `${locale} @ ${viewport.width}px overflow`).toBeLessThanOrEqual(0);

        const boxes = await card.locator("a").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { width: r.width, height: r.height };
          })
        );
        for (const box of boxes) {
          expect(box.width, `${locale} @ ${viewport.width}px touch target width`).toBeGreaterThanOrEqual(44);
          expect(box.height, `${locale} @ ${viewport.width}px touch target height`).toBeGreaterThanOrEqual(44);
        }
      }

      const targetUrl = `${EXPECTED_ADMIN_ORIGIN}/${locale}`;
      await page.route(`${EXPECTED_ADMIN_ORIGIN}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body><h1>Admin Portal Stub</h1></body></html>",
        })
      );
      await page.evaluate(() => {
        Object.defineProperty(Navigator.prototype, "onLine", {
          configurable: true,
          get: () => true,
        });
        window.dispatchEvent(new Event("online"));
      });
      await expect(page).toHaveURL(targetUrl);
    });

    test(`all web admin callers target ${EXPECTED_ADMIN_ORIGIN}/${locale} (${locale})`, async ({
      page,
    }) => {
      const id = locale === "id";
      const targetUrl = `${EXPECTED_ADMIN_ORIGIN}/${locale}`;
      await page.route(`${EXPECTED_ADMIN_ORIGIN}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body><h1>Admin Portal Stub</h1></body></html>",
        })
      );

      // 1. TopNavShell & HelpPage links for ADMIN (preserving /{locale}/teacher link).
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({
          json: {
            user: {
              id: "adm-1",
              role: "ADMIN",
              displayName: "Admin",
              preferredLocale: locale,
              timezone: "Asia/Jakarta",
            },
          },
        })
      );
      await page.route("**/api/v1/admin/cms/feedback", (route) =>
        route.fulfill({
          json: {
            id: "fb-1",
            questionCode: "help-general",
            locale,
            message: "Test ticket",
            status: "OPEN",
            createdAt: "2026-12-30T00:00:00Z",
          },
        })
      );

      await page.goto(`/${locale}/help`);
      await page
        .getByRole("button", { name: id ? "Menu akun" : "Account menu" })
        .click();
      const accountMenu = page.locator('[data-menu="account"]');
      await expect(accountMenu.locator(`a[href="${targetUrl}"]`)).toBeVisible();
      await expect(accountMenu.locator(`a[href="/${locale}/teacher"]`)).toBeVisible();
      await page
        .getByRole("button", { name: id ? "Menu akun" : "Account menu" })
        .click();

      await page.locator("#help-feedback-message").fill("Admin link check");
      await page.getByTestId("help-feedback-submit").click();
      await expect(
        page.getByTestId("help-feedback-success").locator(`a[href="${targetUrl}"]`)
      ).toBeVisible();

      // 2. LoginPage hands off ADMIN to external admin portal URL.
      await page.unroute("**/api/v1/auth/me");
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({ status: 401, json: { detail: "unauthenticated" } })
      );
      await page.route("**/api/v1/auth/live-feed", (route) =>
        route.fulfill({ json: { items: [] } })
      );
      await page.route("**/api/v1/auth/login", (route) =>
        route.fulfill({
          json: {
            user: {
              id: "adm-1",
              role: "ADMIN",
              displayName: "Admin",
              preferredLocale: locale,
              timezone: "Asia/Jakarta",
            },
          },
        })
      );
      await page.goto(`/${locale}/login`);
      await page.locator("#loginId").fill("admin@planetlogi.local");
      await page.locator("#password").fill("pw");
      await page.locator('button[type="submit"]').click();
      await expect(page).toHaveURL(targetUrl);

      // 3. SessionExpiredModal hands off different-account CONTENT_EDITOR login to external admin portal.
      await page.unroute("**/api/v1/auth/me");
      await page.unroute("**/api/v1/auth/login");
      await page.route("**/api/v1/**", (route) => {
        const url = route.request().url();
        if (url.includes("/api/v1/auth/me")) {
          return route.fulfill({
            json: {
              user: {
                id: "stu-1",
                role: "STUDENT",
                displayName: "Pilot",
                preferredLocale: locale,
                timezone: "Asia/Jakarta",
              },
            },
          });
        }
        if (url.includes("/api/v1/auth/login")) {
          return route.fulfill({
            json: {
              user: {
                id: "edt-1",
                role: "CONTENT_EDITOR",
                displayName: "Editor",
                preferredLocale: locale,
                timezone: "Asia/Jakarta",
              },
            },
          });
        }
        return route.fulfill({ status: 401, json: { detail: "expired" } });
      });
      await page.goto(`/${locale}/dashboard`);
      const dialog = page.locator('[role="dialog"]', { has: page.locator("#relogin-identifier") });
      await expect(dialog).toBeVisible();
      await dialog.locator("#relogin-identifier").fill("editor@planetlogi.local");
      await dialog.locator('input[type="password"]').fill("pw");
      await dialog.locator('button[type="submit"]').click();
      await expect(page).toHaveURL(targetUrl);
    });
  }
});
