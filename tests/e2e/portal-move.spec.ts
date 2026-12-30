import { expect, test, type Page } from "@playwright/test";

const at = (host: string, port: string) => `http://${host}:${port}`;
const COMBINED = at(process.env.E2E_WEB_HOST ?? "localhost", process.env.E2E_WEB_PORT ?? "5173");
const STUDENT = at(process.env.E2E_STUDENT_HOST ?? "learn.localhost", process.env.E2E_STUDENT_PORT ?? "5176");
const PARENT = at(process.env.E2E_PARENT_HOST ?? "parent.localhost", process.env.E2E_PARENT_PORT ?? "5177");
const LEARN = "https://learn.planetlogi.example";
const TEACHER = "https://teacher.planetlogi.example";

type Role = "STUDENT" | "TEACHER" | "ADMIN";

/** Answers as the given account until it signs out. */
async function mockSession(page: Page, role: Role | null, locale: "en" | "id" = "en") {
  let user = role && { id: "u1", role, displayName: "Bima", preferredLocale: locale, timezone: "Asia/Jakarta", grade: 3 };
  await page.context().route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/logout")) {
      user = null;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.includes("/auth/me") || path.includes("/auth/refresh")) {
      return user ? route.fulfill({ json: { user } }) : route.fulfill({ status: 401, json: {} });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  // First-visit dialogs would cover the page.
  await page.addInitScript(() => {
    localStorage.setItem("planetlogi:onboarding:v1:u1", "done");
    localStorage.setItem("planetlogi:profile-check:v1:u1", "dismissed");
  });
  for (const origin of [LEARN, TEACHER]) {
    await page.context().route(`${origin}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>new home</h1>" })
    );
  }
}

async function expectFits(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("moving from the old site", () => {
  test.use({ serviceWorkers: "block" });

  test("signed-out bookmarks open on the new site without unknown parameters", async ({ page }) => {
    await mockSession(page, null);
    await page.goto(`${COMBINED}/id/training?grade=3&token=secret`);
    await expect(page).toHaveURL(`${LEARN}/id/training?grade=3`);
    await page.goto(`${COMBINED}/en/teacher/classes/c1/report/print`);
    await expect(page).toHaveURL(`${TEACHER}/en/teacher/classes/c1/report/print`);
  });

  test("unsent duel answers keep a signed-out device on the old site", async ({ page }) => {
    await mockSession(page, null);
    await page.goto(`${COMBINED}/en/login`);
    await page.evaluate(() =>
      localStorage.setItem("pl_duel_u1_d1", JSON.stringify({ savedAt: Date.now(), answers: { 0: { value: "7" } } }))
    );
    await page.goto(`${COMBINED}/en/star-duels`);
    await expect(page).toHaveURL(`${COMBINED}/en/login`);
    await expect(page.getByRole("link", { name: "I'm a student" })).toHaveAttribute("href", `${LEARN}/en/login`);
    await expect(page.locator("#loginId")).toBeVisible();
  });

  test("pages that more than one role uses, and signing out, stay on the old site", async ({ page }) => {
    await mockSession(page, null);
    await page.goto(`${COMBINED}/id/profile-settings`);
    await expect(page).toHaveURL(`${COMBINED}/id/login?next=%2Fid%2Fprofile-settings`);
    await page.context().unrouteAll();
    await mockSession(page, "TEACHER");
    await page.goto(`${COMBINED}/en/teacher`);
    await expect(page.getByRole("link", { name: "Open PlanetLogi Teacher" })).toBeVisible();
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("button", { name: "Logout" }).or(page.getByRole("menuitem", { name: "Logout" })).click();
    await expect(page).toHaveURL(`${COMBINED}/en/login`);
  });

  for (const [locale, title, open, later] of [
    ["en", "PlanetLogi Learn has a new home", "Open PlanetLogi Learn", "Not now"],
    ["id", "PlanetLogi Learn punya alamat baru", "Buka PlanetLogi Learn", "Nanti saja"],
  ] as const) {
    test(`signed-in student is invited, not forced, to move (${locale})`, async ({ page }) => {
      await mockSession(page, "STUDENT", locale);
      await page.goto(`${COMBINED}/${locale}/dashboard`);
      const notice = page.getByRole("region", { name: title });
      await expect(notice).toBeVisible();
      await expect(notice.getByRole("alert")).toHaveCount(0);
      await notice.locator("summary").click();
      await expectFits(page);
      const link = notice.getByRole("link", { name: open });
      await expect(link).toHaveAttribute("href", `${LEARN}/${locale}/login`);
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

      await page.evaluate(() =>
        localStorage.setItem("pl_duel_u1_d1", JSON.stringify({ savedAt: Date.now(), answers: { 0: { value: "7" } } }))
      );
      await page.reload();
      await expect(notice.getByRole("alert")).toBeVisible();

      await notice.getByRole("button", { name: later }).click();
      await expect(notice).toHaveCount(0);
      await page.reload();
      await expect(page.locator("header").first()).toBeVisible();
      await expect(notice).toHaveCount(0);
    });
  }

  test("activity pages never show the notice, and an admin sees it on teacher pages", async ({ page }) => {
    await mockSession(page, "ADMIN");
    await page.goto(`${COMBINED}/en/teacher`);
    await expect(page.getByRole("link", { name: "Open PlanetLogi Teacher" })).toBeVisible();
    await page.context().unrouteAll();
    await mockSession(page, "STUDENT");
    await page.goto(`${COMBINED}/en/assignments`);
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.getByText("has a new home")).toHaveCount(0);
  });
});

test.describe("installed apps", () => {
  for (const [name, origin, slug] of [
    ["PlanetLogi Learn", STUDENT, "student"],
    ["PlanetLogi Parent", PARENT, "parent"],
  ] as const) {
    test(`${name} has its own identity and recovers after opening offline`, async ({ page, context, browserName }) => {
      test.skip(browserName !== "chromium", "Offline service workers are only emulated in Chromium");
      // The service worker answers page loads, so only the API needs a mock.
      await mockSession(page, null);
      await page.goto(`${origin}/id/login`);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

      const manifest = await (await page.request.get(`${origin}/manifest.webmanifest`)).json();
      expect(manifest).toMatchObject({ id: `/?portal=${slug}`, name });
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
        "href",
        `/icons/planetlogi-${slug}-180.png`
      );

      const cached = await page.evaluate(async () => {
        const names = await caches.keys();
        const urls = await Promise.all(
          names.map(async (n) => (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname))
        );
        return { names, urls: urls.flat() };
      });
      expect(cached.names.every((n) => n.startsWith(`planetlogi-${slug}`))).toBe(true);
      expect(cached.urls.length).toBeGreaterThan(0);
      expect(cached.urls.filter((u) => u.startsWith("/api/"))).toEqual([]);

      await context.unrouteAll();
      await context.route("**/api/v1/**", (route) => route.abort("internetdisconnected"));
      await context.setOffline(true);
      await page.goto(`${origin}/id/${slug === "student" ? "dashboard" : "parent"}`);
      await expect(page.getByRole("button", { name: "Coba lagi" })).toBeVisible();

      await context.unrouteAll();
      await mockSession(page, null);
      await context.setOffline(false);
      await expect(page).toHaveURL(new RegExp(`${origin}/id/login`));
    });
  }
});
