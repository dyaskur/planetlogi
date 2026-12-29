import { expect, test, type Page } from "@playwright/test";
import { getAdminBaseUrl } from "./e2eOrigins";

const VIEWPORTS = [
  { name: "mobile-375", width: 375, height: 812 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

async function findSmallTargets(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const items = Array.from(main.querySelectorAll("button, a, input, select, textarea"));
    return items
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          text: el.textContent?.trim().slice(0, 30),
          w: r.width,
          h: r.height,
        };
      })
      .filter((item) => item.h < 43.5 || item.w < 43.5);
  });
}

async function mockAuthAndShell(
  page: Page,
  user: { id: string; role: string; displayName: string; grade?: number } | null
) {
  await page.route("**/api/v1/auth/me", (route) => {
    if (!user) {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ detail: "authentication required" }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: {
          id: user.id,
          role: user.role,
          displayName: user.displayName,
          email: `${user.id}@planetlogi.local`,
          grade: user.grade ?? 3,
          timezone: "Asia/Jakarta",
          preferredLocale: "en",
        },
      }),
    });
  });
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ detail: "authentication required" }),
    })
  );
  await page.route("**/api/v1/notifications**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], unreadCount: 0 }),
    })
  );
  await page.route("**/api/v1/bonus-gift**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ claimable: false, coins: 0 }),
    })
  );
}

test.describe("Help Center (#102)", () => {
  for (const vp of VIEWPORTS) {
    for (const locale of ["en", "id"] as const) {
      test(`responsive layout, >=44px touch targets, search, tabs, and student feedback (${locale}, ${vp.name})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await mockAuthAndShell(page, { id: "stu-1", role: "STUDENT", displayName: "Raka", grade: 3 });

        let cmsPostCount = 0;
        let helpPostCount = 0;
        await page.route("**/api/v1/admin/cms/feedback", (route) => {
          if (route.request().method() === "POST") cmsPostCount += 1;
          return route.abort();
        });
        await page.route("**/api/v1/help/feedback", async (route) => {
          helpPostCount += 1;
          const body = route.request().postDataJSON() as { locale: string; message: string };
          expect(Object.keys(body).sort()).toEqual(["locale", "message"]);
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ id: "fb-stu-1", status: "OPEN" }),
          });
        });

        await page.goto(`/${locale}/help`);

        await expect(
          page.getByRole("heading", {
            name: locale === "en" ? /PlanetLogi Help Center/i : /Pusat Bantuan PlanetLogi/i,
          })
        ).toBeVisible();

        // No horizontal overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(1);

        // Collapsed FAQ buttons must not have dangling aria-controls
        const collapsedBtn = page.locator("#faq-question-spAcRewards");
        await expect(collapsedBtn).toHaveAttribute("aria-expanded", "false");
        expect(await collapsedBtn.getAttribute("aria-controls")).toBeNull();

        // Check >=44px width AND height on initial render
        expect(await findSmallTargets(page)).toEqual([]);

        // Student sees privacy reminder + minimal feedback form (no staff question-code input)
        await expect(page.getByTestId("help-privacy-notice")).toBeVisible();
        await expect(page.locator("#help-feedback-code")).toHaveCount(0);
        await expect(page.locator("#help-feedback-category")).toHaveCount(0);

        // Keyboard tab navigation (ArrowRight moves All -> Student)
        const allTab = page.locator("#help-tab-all");
        await allTab.focus();
        await page.keyboard.press("ArrowRight");
        await expect(page.locator("#help-tab-student")).toHaveAttribute("aria-selected", "true");

        // Return to All and test keyword search + Clear Search touch target
        await page.keyboard.press("Home");
        const search = page.locator("#help-search");
        await search.fill(locale === "en" ? "print" : "cetak");
        await expect(page.locator("#faq-question-parentPrintQuizzes")).toBeVisible();
        await expect(page.locator("#faq-question-teacherPrintQuizzes")).toBeVisible();
        expect(await findSmallTargets(page)).toEqual([]);

        // Toggle accordion via keyboard
        await page.locator("#faq-question-parentPrintQuizzes").focus();
        await page.keyboard.press("Enter");
        await expect(page.locator("#faq-question-parentPrintQuizzes")).toHaveAttribute(
          "aria-expanded",
          "false"
        );

        // Student submits feedback via /api/v1/help/feedback and gets receipt with NO admin link
        await page.locator("#help-feedback-message").fill(
          locale === "en" ? "Audio paused on lesson slide." : "Audio berhenti di halaman pelajaran."
        );
        await page.getByTestId("help-feedback-submit").click();
        await expect(page.getByTestId("help-feedback-success")).toContainText("fb-stu-1");
        await expect(
          page
            .getByTestId("help-feedback-success")
            .locator(`a[href="/${locale}/admin"], a[href^="http://127.0.0.1:5174"]`)
        ).toHaveCount(0);
        expect(helpPostCount).toBe(1);
        expect(cmsPostCount).toBe(0);
      });
    }
  }

  test("auth hydration failure shows retryable session error instead of hanging", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let shouldFail = true;
    await page.route("**/api/v1/auth/me", (route) => {
      if (shouldFail) {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "temporary outage" }),
        });
      }
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ detail: "authentication required" }),
      });
    });
    await page.route("**/api/v1/auth/refresh", (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ detail: "authentication required" }),
      })
    );

    await page.goto("/en/help");
    const errBox = page.getByTestId("help-feedback-session-error");
    await expect(errBox).toBeVisible();
    shouldFail = false;
    await errBox.getByRole("button", { name: /try again/i }).click();
    await expect(page.getByTestId("help-feedback-guest")).toBeVisible();
  });

  test("non-staff rate limit (429) preserves typed draft", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockAuthAndShell(page, { id: "par-1", role: "PARENT", displayName: "Parent" });
    await page.route("**/api/v1/help/feedback", (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ detail: "too many feedback submissions; please try again later" }),
      })
    );

    await page.goto("/en/help");
    await page.locator("#help-feedback-message").fill("Printing preview margin looks tight.");
    await page.getByTestId("help-feedback-submit").click();
    await expect(page.getByTestId("help-feedback-error")).toContainText(
      "sent several tickets recently"
    );
    await expect(page.locator("#help-feedback-message")).toHaveValue(
      "Printing preview margin looks tight."
    );
  });

  test("CONTENT_EDITOR creates a trackable feedback ticket with payload check, double-submit protection, and error retry", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await mockAuthAndShell(page, { id: "ed-1", role: "CONTENT_EDITOR", displayName: "Editor" });

    let postCount = 0;
    let shouldFail = true;
    await page.route("**/api/v1/admin/cms/feedback", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      postCount += 1;
      expect(route.request().postDataJSON()).toEqual({
        questionCode: "g3-fr-01",
        locale: "en",
        message: "Check fraction label alignment.",
      });
      await new Promise((r) => setTimeout(r, 150));
      if (shouldFail) {
        shouldFail = false;
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "temporarily unavailable" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "fb-99",
          questionCode: "g3-fr-01",
          locale: "en",
          message: "Check fraction label alignment.",
          status: "OPEN",
          createdAt: "2026-12-26T22:00:00Z",
        }),
      });
    });

    await page.goto("/en/help");
    expect(await findSmallTargets(page)).toEqual([]);

    await page.locator("#help-feedback-code").fill("g3-fr-01");
    await page.locator("#help-feedback-message").fill("Check fraction label alignment.");

    await page.getByTestId("help-feedback-submit").click();
    await expect(page.getByTestId("help-feedback-error")).toBeVisible();
    await expect(page.locator("#help-feedback-message")).toHaveValue(
      "Check fraction label alignment."
    );
    expect(postCount).toBe(1);

    const submitBtn = page.getByTestId("help-feedback-submit");
    await submitBtn.dblclick();
    await expect(page.getByTestId("help-feedback-success")).toBeVisible();
    await expect(page.getByTestId("help-feedback-success")).toContainText("fb-99");
    await expect(
      page.getByTestId("help-feedback-success").locator(`a[href="${getAdminBaseUrl()}/en"]`)
    ).toBeVisible();
    expect(postCount).toBe(2);
  });

  test("guest sees sign-in prompt for feedback submission without sending POST", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockAuthAndShell(page, null);

    let postCount = 0;
    await page.route("**/api/v1/**/feedback", (route) => {
      if (route.request().method() === "POST") postCount += 1;
      return route.abort();
    });

    await page.goto("/en/help");
    await expect(page.getByTestId("help-feedback-guest")).toBeVisible();
    await expect(page.getByTestId("help-feedback-guest").locator('a[href="/en/login"]')).toBeVisible();
    expect(postCount).toBe(0);
  });
});
