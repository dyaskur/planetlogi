import { createReadStream, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const at = (host: string, port: string) => `http://${host}:${port}`;
const COMBINED = at(process.env.E2E_WEB_HOST ?? "localhost", process.env.E2E_WEB_PORT ?? "5173");
const STUDENT = at(process.env.E2E_STUDENT_HOST ?? "learn.localhost", process.env.E2E_STUDENT_PORT ?? "5176");
const PARENT = at(process.env.E2E_PARENT_HOST ?? "parent.localhost", process.env.E2E_PARENT_PORT ?? "5177");
const TEACHER_PORTAL = at(process.env.E2E_TEACHER_HOST ?? "teacher.localhost", process.env.E2E_TEACHER_PORT ?? "5178");
const LEARN = "https://learn.planetlogi.example";
const TEACHER = "https://teacher.planetlogi.example";

type Role = "STUDENT" | "PARENT" | "TEACHER" | "ADMIN";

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
    await page.goto(`${COMBINED}/en/training?grade=3`);
    await expect(page).toHaveURL(`${LEARN}/en/training?grade=3`);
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

  test("reconnecting does not pull someone off the login form", async ({ page }) => {
    await mockSession(page, null);
    let offline = true;
    await page.context().route("**/api/v1/auth/{me,refresh}", (route) =>
      offline ? route.abort() : route.fulfill({ status: 401, json: {} })
    );
    await page.goto(`${COMBINED}/en/training`);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    // Any in-app link to login; the header may hide its own on small screens.
    await page.evaluate(() => {
      history.pushState({}, "", "/en/login");
    });
    await page.locator("#loginId").fill("bima");
    offline = false;
    const checked = page.waitForResponse("**/api/v1/auth/refresh");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await checked;
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(`${COMBINED}/en/login`);
    await expect(page.locator("#loginId")).toHaveValue("bima");
  });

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

test.describe("bookmarks opened while signed out", () => {
  for (const [name, origin, role, path] of [
    ["Learn", STUDENT, "STUDENT", "/training?grade=3"],
    ["Learn printing", STUDENT, "STUDENT", "/report/print?curriculum=ALL&grade=3&from=report"],
    ["Teacher", TEACHER_PORTAL, "TEACHER", "/teacher/classes/c1/report/print"],
  ] as const) {
    test(`${name} opens the bookmarked page after signing in`, async ({ page }) => {
      await mockSession(page, null, "id");
      const user = { id: "u1", role, displayName: "Bima", preferredLocale: "id", timezone: "Asia/Jakarta", grade: 3 };
      let signedIn = false;
      await page.context().route("**/api/v1/auth/**", (route) => {
        if (route.request().url().endsWith("/auth/login")) signedIn = true;
        if (route.request().url().endsWith("/auth/logout")) signedIn = false;
        return signedIn ? route.fulfill({ json: { user, ok: true } }) : route.fulfill({ status: 401, json: {} });
      });
      await page.goto(`${origin}/en${path}`);
      await expect(page).toHaveURL(`${origin}/en/login?next=${encodeURIComponent(`/en${path}`)}`);
      await page.locator("#loginId").fill("bima");
      await page.locator("#password").fill("not-a-real-password");
      await page.locator("#password").press("Enter");
      // The account prefers Indonesian, so the page opens in that language.
      await expect(page).toHaveURL(`${origin}/id${path}`);
    });
  }
});

test.describe("two people sharing a device", () => {
  test.use({ serviceWorkers: "block" });

  for (const [name, origin, role, path, home] of [
    ["Parent", PARENT, "PARENT", "/parent/assignments/new?skill=add&childId=child-one", "/parent"],
    ["Teacher", TEACHER_PORTAL, "TEACHER", "/teacher/classes/c1/report/print", "/teacher"],
    ["Learn", STUDENT, "STUDENT", "/training?grade=3", "/dashboard"],
  ] as const) {
    test(`${name} never opens the first person's page for the second`, async ({ page }) => {
      await mockSession(page, null);
      await page.addInitScript(() => {
        for (const id of ["first", "second", "third", "fourth", "fifth", "sixth"]) {
          localStorage.setItem(`planetlogi:onboarding:v1:${id}`, "done");
          localStorage.setItem(`planetlogi:profile-check:v1:${id}`, "dismissed");
        }
      });
      let account: string | null = null;
      await page.context().route("**/api/v1/auth/**", (route) => {
        const url = route.request().url();
        if (url.endsWith("/auth/login")) account = route.request().postDataJSON().identifier ?? "someone";
        if (url.endsWith("/auth/logout")) account = null;
        const user = { id: account, role, displayName: "Bima", preferredLocale: "en", timezone: "Asia/Jakarta", grade: 3 };
        return account || url.endsWith("/auth/logout")
          ? route.fulfill({ json: { user, ok: true } })
          : route.fulfill({ status: 401, json: {} });
      });
      const signIn = async (id: string, tab = page) => {
        await tab.locator("#loginId").fill(id);
        await tab.locator("#password").fill("not-a-real-password");
        await tab.locator("#password").press("Enter");
      };
      const signOut = async (tab: Page) => {
        // Print pages have no menu.
        if (tab.url().includes("/print")) await tab.goto(`${origin}/en/help/tickets`);
        const logout = tab
          .getByRole("button", { name: /^(Logout|Sign Out)$/ })
          .or(tab.getByRole("menuitem", { name: "Logout" }))
          .filter({ visible: true });
        const menu = tab.getByRole("button", { name: /^(Account menu|Open navigation menu)$/ }).filter({ visible: true }).last();
        await expect(logout.or(menu).first()).toBeVisible();
        if ((await logout.count()) === 0) await menu.click();
        await logout.first().click();
        await expect(tab).toHaveURL(`${origin}/en/login`);
      };
      await page.goto(`${origin}/en${path}`);
      await expect(page).toHaveURL(/login\?next=/);
      await signIn("first");
      await expect(page).toHaveURL(`${origin}/en${path}`);

      // The first person signs out, and the browser is reloaded on the login form.
      await page.evaluate(() => {
        history.pushState({}, "", "/en/help/tickets");
      });
      await signOut(page);
      await page.reload();
      let visited = 0;
      for (; visited < 4; visited += 1) {
        await page.goBack();
        if (page.url() === "about:blank") break;
        await expect(page).toHaveURL(`${origin}/en/login`);
      }
      expect(visited).toBeGreaterThan(0);
      await page.goto(`${origin}/en/login`);
      await signIn("second");
      await expect(page).toHaveURL(`${origin}/en${home}`);

      // The second person signs out in another tab while this one shows a page of theirs.
      await page.goto(`${origin}/en${path}`);
      await expect(page).toHaveURL(`${origin}/en${path}`);
      const other = await page.context().newPage();
      await other.goto(`${origin}/en/help/tickets`);
      await signOut(other);
      await page.reload();
      await expect(page).toHaveURL(`${origin}/en/login`);
      await signIn("third");
      await expect(page).toHaveURL(`${origin}/en${home}`);

      // A bookmark opened after a sign-out is a new visit, so it still opens.
      await signOut(page);
      await page.goto(`${origin}/en${path}`);
      await expect(page).toHaveURL(/login\?next=/);
      await page.reload();
      await signIn("fourth");
      await expect(page).toHaveURL(`${origin}/en${path}`);

      // The login form was already open when someone else signed in and out in another tab.
      await signOut(page);
      await other.goto(`${origin}/en${path}`);
      await expect(other).toHaveURL(/login\?next=/);
      await signIn("fifth");
      await expect(page).toHaveURL(`${origin}/en${home}`);
      await signOut(page);
      await signIn("sixth", other);
      await expect(other).toHaveURL(`${origin}/en${home}`);
    });
  }

  for (const [name, origin, role, theirs, home, after] of [
    ["Parent", PARENT, "PARENT", "/en/parent/assignments/new?skill=add&childId=child-one", "/en/parent", /\/en\/(parent|login)$/],
    ["Teacher", TEACHER_PORTAL, "TEACHER", "/en/teacher/classes/c1/report/print", "/en/teacher", /\/en\/teacher$/],
    ["Learn", STUDENT, "STUDENT", "/en/training?grade=3", "/en/dashboard", /\/en\/dashboard$/],
    ["the old site", COMBINED, "STUDENT", "/en/training?grade=3", "/en/dashboard", /\/en\/login$/],
  ] as const) {
    test(`${name}: after a session expires, only the same person keeps the pages in other tabs`, async ({ page, context }) => {
      await mockSession(page, null);
      await page.addInitScript(() => {
        for (const id of ["first", "second"]) {
          localStorage.setItem(`planetlogi:onboarding:v1:${id}`, "done");
          localStorage.setItem(`planetlogi:profile-check:v1:${id}`, "dismissed");
        }
      });
      let account: string | null = "first";
      await context.route("**/api/v1/**", (route) => {
        const url = route.request().url();
        if (url.endsWith("/auth/login")) account = route.request().postDataJSON().identifier;
        if (!account) return route.fulfill({ status: 401, json: {} });
        const user = { id: account, role, displayName: "Bima", preferredLocale: "en", timezone: "Asia/Jakarta", grade: 3 };
        return url.includes("/auth/") ? route.fulfill({ json: { user } }) : route.fulfill({ status: 404, json: {} });
      });
      const other = await context.newPage();
      const checked = other.waitForResponse("**/api/v1/auth/me");
      await other.goto(`${origin}${theirs}`);
      await checked;
      await page.goto(`${origin}${home}`);
      await expect(page.locator("header").first()).toBeVisible();

      const expireAndSignIn = async (id: string) => {
        account = null;
        // Opening a page that needs account data shows that the session has ended.
        await page.evaluate(() => {
          history.pushState({}, "", "/en/help/tickets");
        });
        await page.locator("#relogin-identifier").fill(id);
        await page.locator("#relogin-password").fill("not-a-real-password");
        await page.locator("#relogin-password").press("Enter");
        await expect(page.locator("#relogin-identifier")).toHaveCount(0);
      };
      await other.evaluate(() => {
        document.documentElement.dataset.kept = "yes";
      });
      await expireAndSignIn("first");
      await page.waitForTimeout(500);
      await expect(other).toHaveURL(`${origin}${theirs}`);
      await expect(other.locator("html")).toHaveAttribute("data-kept", "yes");

      await page.goto(`${origin}${home}`);
      await expect(page.locator("header").first()).toBeVisible();
      await expireAndSignIn("second");
      await expect(page).toHaveURL(`${origin}${home}`);
      await expect(other).toHaveURL(after);
      expect(new URL(other.url()).origin).toBe(origin);
      await expect(other.locator("html")).toBeVisible();
    });
  }

  test("another tab leaves the first person's page despite unsaved work or a failed check", async ({ context }) => {
    let account = "first";
    let failing = false;
    await context.route("**/api/v1/**", (route) => {
      if (!route.request().url().includes("/auth/")) return route.fulfill({ status: 404, json: {} });
      if (failing) return route.fulfill({ status: 503, json: {} });
      const user = { id: account, role: "STUDENT", displayName: "Bima", preferredLocale: "en", timezone: "Asia/Jakarta", grade: 3 };
      return route.fulfill({ json: { user } });
    });
    await context.addInitScript(() => {
      for (const id of ["first", "second"]) {
        localStorage.setItem(`planetlogi:onboarding:v1:${id}`, "done");
        localStorage.setItem(`planetlogi:profile-check:v1:${id}`, "dismissed");
      }
    });
    const open = async (path: string) => {
      const tab = await context.newPage();
      const checked = tab.waitForResponse("**/api/v1/auth/me");
      await tab.goto(`${STUDENT}${path}`);
      await checked;
      return tab;
    };
    const signal = await open("/en/help/tickets");
    const signOutElsewhere = () => signal.evaluate(() => localStorage.setItem("planetlogi:signed-out-at", String(Date.now())));

    const unsaved = await open("/en/astro-buddy");
    const dialogs: string[] = [];
    unsaved.on("dialog", (dialog) => {
      dialogs.push(dialog.type());
      void dialog.dismiss();
    });
    await unsaved.locator("main button[aria-pressed=false], main [role=radio][aria-checked=false]").first().click();
    account = "second";
    await signOutElsewhere();
    await expect(unsaved).toHaveURL(`${STUDENT}/en/dashboard`);
    await expect(unsaved.locator("html")).toBeVisible();
    expect(dialogs).toEqual([]);
    await unsaved.close();

    // This tab does not know its person yet when the sign-out happens.
    account = "first";
    const loading = await context.newPage();
    let held = false;
    await loading.route("**/api/v1/auth/me", (route) => {
      if (held) return route.fallback();
      held = true; // The first answer never arrives.
    });
    await loading.goto(`${STUDENT}/en/training?grade=3`);
    await expect.poll(() => held).toBe(true);
    account = "second";
    await signOutElsewhere();
    await expect(loading).toHaveURL(`${STUDENT}/en/dashboard`);
    await loading.close();

    const unchecked = await open("/en/training?grade=3");
    await expect(unchecked.locator("header").first()).toBeVisible();
    failing = true;
    await signOutElsewhere();
    await expect(unchecked).not.toHaveURL(/training/);
    await expect(unchecked.locator("html")).toBeVisible();
  });

  test("Back does not restore a page as it was before signing out", async ({ page, context }) => {
    await mockSession(page, "TEACHER");
    // Playwright's browsers never restore pages from memory, so this replays what happens then:
    // the page misses the sign-out, and only learns that it is shown again.
    await page.addInitScript(() =>
      window.addEventListener("storage", (event) => event.stopImmediatePropagation(), true)
    );
    const showAgain = () =>
      page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
    const other = await context.newPage();
    await page.goto(`${TEACHER_PORTAL}/en/help/tickets`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Someone else has already signed in: their home opens, not the previous person's page.
    await page.evaluate(() => localStorage.setItem("planetlogi:signed-out-at", String(Date.now())));
    await showAgain();
    await expect(page).toHaveURL(`${TEACHER_PORTAL}/en/teacher`);

    await page.goto(`${TEACHER_PORTAL}/en/help/tickets`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await other.goto(`${TEACHER_PORTAL}/en/login`);
    await other.evaluate(async () => {
      await fetch("/api/v1/auth/logout", { method: "POST" });
      localStorage.setItem("planetlogi:signed-out-at", String(Date.now()));
    });
    await expect(page).toHaveURL(`${TEACHER_PORTAL}/en/help/tickets`);
    await showAgain();
    await expect(page).toHaveURL(`${TEACHER_PORTAL}/en/login`);
    await expect(page.locator("#loginId")).toBeVisible();
  });
});

const TYPES: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".webmanifest": "application/manifest+json",
};

/** Serves a build, and can switch to a "next release": the same one with a changed page and worker, or `next`. */
async function serveReleases(first: string, next = first) {
  let release = 1;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const root = resolve(__dirname, "../../apps/web", release === 1 ? first : next);
    const file = extname(path) ? resolve(root, `.${path}`) : resolve(root, "index.html");
    res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    if (file.endsWith("index.html")) {
      return res.end(readFileSync(file, "utf8").replace("<head>", `<head><meta name="release" content="${release}">`));
    }
    if (file.endsWith("/sw.js")) {
      return res.end(
        readFileSync(file, "utf8").replace(/(url:"index\.html",revision:")[^"]+/, `$1release-${release}`)
      );
    }
    createReadStream(file).on("error", () => res.writeHead(404).end()).pipe(res);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    publish: () => (release = 2),
    close: () => new Promise((done) => server.close(done)),
  };
}

test.describe("updating an installed app", () => {
  for (const [slug, role, home] of [
    ["student", "STUDENT", "/en/dashboard"],
    ["student", "STUDENT", "/id/dashboard"],
    ["parent", "PARENT", "/en/parent"],
    ["parent", "PARENT", "/id/parent"],
  ] as const) {
    test(`${slug} app moves to the next release and keeps saved work (${home})`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Service workers are only controllable in Chromium");
      const site = await serveReleases(`dist-portals/${slug}`);
      try {
        await mockSession(page, role, home.startsWith("/id") ? "id" : "en");
        await page.goto(`${site.origin}${home}`);
        await expect(page).toHaveURL(`${site.origin}${home}`);
        const saved = JSON.stringify({ savedAt: Date.now(), answers: { 0: { value: "7" } } });
        await page.evaluate(async (value) => {
          localStorage.setItem("pl_duel_u1_d1", value);
          await navigator.serviceWorker.ready;
        }, saved);
        await page.reload();
        await expect(page.locator('meta[name="release"]')).toHaveAttribute("content", "1");
        expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

        site.publish();
        // Under Playwright, a page load that starts while the new worker takes over never finishes.
        await page.evaluate(async () => {
          const registration = (await navigator.serviceWorker.getRegistration())!;
          const old = registration.active;
          while (registration.active === old || registration.active?.state !== "activated") {
            await registration.update();
            await new Promise((done) => setTimeout(done, 100));
          }
        });
        await page.goto(`${site.origin}${home}`);
        await expect(page.locator('meta[name="release"]')).toHaveAttribute("content", "2");
        await expect(page).toHaveURL(`${site.origin}${home}`);
        expect(await page.evaluate(() => localStorage.getItem("pl_duel_u1_d1"))).toBe(saved);

        const cached = await page.evaluate(async () => {
          await fetch("/api/v1/auth/logout", { method: "POST" });
          const urls: string[] = [];
          for (const name of await caches.keys()) {
            for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
          }
          return urls;
        });
        expect(cached.length).toBeGreaterThan(0);
        expect(cached.filter((url) => url.startsWith("/api/"))).toEqual([]);
      } finally {
        await site.close();
      }
    });
  }

  test("a browser that saved the old combined site moves to the public site", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Service workers are only controllable in Chromium");
    const site = await serveReleases("dist", "dist-portals/public");
    try {
      await page.route("**/api/v1/**", (route) => route.fulfill({ status: 401, json: {} }));
      await page.goto(`${site.origin}/en/login`);
      await page.evaluate(async () => void (await navigator.serviceWorker.ready));
      await page.reload();
      await expect(page.locator("#loginId")).toBeVisible();
      expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

      site.publish();
      // The saved copy still answers this visit. The browser then finds the new worker, which reloads the tab.
      await page.reload();
      await expect(page.locator("h1")).toContainText(/Where would you like to go/i);
      await expect(page.locator("#loginId")).toHaveCount(0);
      expect(
        await page.evaluate(async () => [
          (await navigator.serviceWorker.getRegistrations()).length,
          (await caches.keys()).length,
        ])
      ).toEqual([0, 0]);
    } finally {
      await site.close();
    }
  });
});
