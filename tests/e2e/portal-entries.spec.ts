import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "..", "..");
const COMBINED_URL = `http://${process.env.E2E_WEB_HOST ?? "localhost"}:${process.env.E2E_WEB_PORT ?? "5173"}`;
const PUBLIC_URL = `http://${process.env.E2E_PUBLIC_HOST ?? "public.localhost"}:${process.env.E2E_PUBLIC_PORT ?? "5175"}`;
const STUDENT_URL = `http://${process.env.E2E_STUDENT_HOST ?? "learn.localhost"}:${process.env.E2E_STUDENT_PORT ?? "5176"}`;
const PARENT_URL = `http://${process.env.E2E_PARENT_HOST ?? "parent.localhost"}:${process.env.E2E_PARENT_PORT ?? "5177"}`;
const TEACHER_URL = `http://${process.env.E2E_TEACHER_HOST ?? "teacher.localhost"}:${process.env.E2E_TEACHER_PORT ?? "5178"}`;

interface MockUser {
  id: string;
  role: "STUDENT" | "PARENT" | "TEACHER" | "SCHOOL_ADMIN" | "ADMIN";
  displayName: string;
  preferredLocale: "en" | "id";
  timezone: string;
  grade?: number;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ico": "image/x-icon",
};

function isContainedInDir(baseDir: string, targetPath: string): boolean {
  const relPath = relative(baseDir, targetPath);
  return relPath !== "" && relPath !== ".." && !relPath.startsWith(`..${sep}`) && !isAbsolute(relPath);
}

function parseCookies(cookieHeader: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function toWebRequest(req: IncomingMessage, origin: string, body: Buffer): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  const method = req.method ?? "GET";
  return new Request(`${origin}${req.url ?? "/"}`, {
    method,
    headers,
    ...(method !== "GET" && method !== "HEAD" && body.byteLength > 0
      ? { body: new Uint8Array(body) }
      : {}),
  });
}

async function writeWebResponse(webRes: Response, res: ServerResponse): Promise<void> {
  const setCookies =
    typeof webRes.headers.getSetCookie === "function" ? webRes.headers.getSetCookie() : [];
  if (setCookies.length > 0) {
    res.setHeader("Set-Cookie", setCookies);
  }
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    res.setHeader(key, value);
  });
  res.statusCode = webRes.status;
  if (webRes.status === 204 || webRes.status === 304) {
    res.end();
    return;
  }
  res.end(Buffer.from(await webRes.arrayBuffer()));
}

async function listen(server: Server, host: string): Promise<string> {
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, host, () => resolveListen());
  });
  const addr = server.address() as AddressInfo;
  return `http://${host}:${addr.port}`;
}

async function closeServer(server: Server | undefined): Promise<void> {
  if (!server) return;
  server.closeAllConnections?.();
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
}

async function mockApi(page: Page, user: MockUser | null) {
  await page.unroute("**/api/v1/**");
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/v1/auth/me") {
      if (!user) {
        return route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user }) });
    }
    if (path === "/api/v1/auth/logout") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    }
    if (path === "/api/v1/auth/live-feed" || path === "/api/v1/live-feed") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/billing/plans") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"plans":[]}' });
    }
    if (path === "/api/v1/billing/subscription") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accountId: user?.id ?? "guest",
          billingEnabled: false,
          planCode: "beta_all_access",
          planName: "Galaxy Open Beta",
          status: "ACTIVE",
          autoRenew: false,
          currentPeriodEnd: "2027-01-01T00:00:00Z",
          entitlements: {
            billingEnabled: false,
            planCode: "beta_all_access",
            allFeaturesUnlocked: true,
            fullStories: true,
            fullHotsAndQuiz: true,
            brainGalaxyHours: "08:00-20:00",
          },
          invoices: [],
        }),
      });
    }
    if (path === "/api/v1/leaderboard") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"entries":[],"nextResetAt":"2027-01-01T00:00:00Z"}' });
    }
    if (path === "/api/v1/notifications") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/bonus-gift") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"available":false,"rewardAc":0}' });
    }
    if (path === "/api/v1/profile/children") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"children":[]}' });
    }
    if (path === "/api/v1/profile/bundle") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          child: { studentId: "stu-1", displayName: "Alya", grade: 3 },
          settings: { otpEnabled: false, language: "en", brainGalaxyDailyCapMin: 25 },
        }),
      });
    }
    if (path === "/api/v1/parent/overview") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          child: { studentId: "stu-1", firstName: "Alya", displayName: "Alya", grade: 3, loginId: "alya3", curriculum: "KURIKULUM_MERDEKA", schoolName: "", schoolManaged: false },
          streakDays: 4,
          cryoShields: 1,
          masteryCount: 2,
          competentCount: 1,
          beginningCount: 1,
          incompleteCount: 0,
          focusSkills: [],
          strengthSkills: [],
        }),
      });
    }
    if (path === "/api/v1/parent/insights" || path === "/api/v1/parent/skill-insights") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          studentId: "stu-1",
          studentName: "Alya",
          grade: 3,
          locale: "en",
          curriculum: "ALL",
          generatedAt: "2026-12-30T00:00:00Z",
          status: "NO_HISTORY",
          attemptedSkillsCount: 0,
          weakSkillsCount: 0,
          sparseSkillsCount: 0,
          masteredSkillsCount: 0,
          unattemptedCount: 0,
          prioritySkills: [],
          neverAttempted: [],
        }),
      });
    }
    if (path === "/api/v1/profile/digest-preferences" || path === "/api/v1/parent/digest/settings") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"enabled":false,"channel":"email","locale":"en","dayOfWeek":0,"hourLocal":18,"timezone":"Asia/Jakarta"}',
      });
    }
    if (path === "/api/v1/teacher/classes") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"classes":[]}' });
    }
    if (path === "/api/v1/dashboard") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          student: { displayName: "Alya", grade: 3, starPoints: 10, astroCoins: 5, level: 2, xp: 40, xpNextLevel: 100 },
          dailyOrbit: { open: true, completedToday: false, streak: 4, cryoShields: 1 },
          highlights: [],
        }),
      });
    }
    if (path === "/api/v1/assignments") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"items":[]}' });
    }
    if (path === "/api/v1/tts/capabilities") {
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"available":false}' });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflow, "horizontal overflow detected").toBe(false);
}

test.describe("isolated web portal entry points", () => {
  // WebKit bypasses page.route() on navigations controlled by a claimed Workbox SW
  // (sw.js isolation and /api/ denylist are verified in verify-web-portals.mjs).
  test.use({ serviceWorkers: "block" });

  test("public portal serves prerendered landing and portal chooser in EN and ID", async ({ page }) => {
    await mockApi(page, null);
    for (const [path, expectedHeading] of [
      ["/en/landing", /PlanetLogi|Math|Cosmic|Galaxy/i],
      ["/id/landing", /PlanetLogi|Matematika|Galaksi/i],
      ["/en/portals", /Where would you like to go/i],
      ["/id/login", /Mau menuju ke portal mana/i],
      ["/en/assignments", /Where would you like to go/i],
    ] as const) {
      await page.goto(`${PUBLIC_URL}${path}`);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("h1")).toContainText(expectedHeading);
      await assertNoHorizontalOverflow(page);
    }

    await page.goto(`${PUBLIC_URL}/en/assignments`);
    await expect(page.getByRole("status")).toContainText(/more than one portal/i);

    expect(existsSync(resolve(REPO_ROOT, "apps/web/dist-portals/public/manifest.webmanifest"))).toBe(false);
    const manifestRes = await page.request.get(`${PUBLIC_URL}/manifest.webmanifest`);
    const contentType = manifestRes.headers()["content-type"] ?? "";
    expect(manifestRes.status() === 404 || contentType.includes("text/html")).toBe(true);
  });

  test("student portal emits PlanetLogi Learn manifest and blocks wrong role", async ({ page }) => {
    const manifestRes = await page.request.get(`${STUDENT_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.id).toBe("/?portal=student");
    expect(manifest.name).toBe("PlanetLogi Learn");

    await mockApi(page, null);
    await page.goto(`${STUDENT_URL}/en/login`);
    await expect(page.getByText("Student Portal")).toBeVisible();
    await expect(page.locator('a[href="/en/register"]')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent",
      preferredLocale: "id",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${STUDENT_URL}/id/dashboard`);
    await expect(page.getByRole("heading", { name: /portal yang berbeda/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Keluar & Ganti Akun/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("parent portal emits PlanetLogi Parent manifest, renders parent shell, and blocks student", async ({ page }) => {
    const manifestRes = await page.request.get(`${PARENT_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.id).toBe("/?portal=parent");
    expect(manifest.name).toBe("PlanetLogi Parent");

    await mockApi(page, {
      id: "par-1",
      role: "PARENT",
      displayName: "Parent User",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${PARENT_URL}/en/parent`);
    await expect(page.getByText("PlanetLogi Parent")).toBeVisible();
    await expect(page.locator('nav a[href="/en/profile-settings/subscription"]')).toHaveCount(1);
    await assertNoHorizontalOverflow(page);

    // The whole portal name stays readable next to the header buttons, on phones, tablets and wide screens.
    const viewport = page.viewportSize();
    for (const width of [375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const cut = await page.getByText("PlanetLogi Parent").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(cut, `portal name is cut off at ${width}px`).toBeLessThanOrEqual(0);
      await assertNoHorizontalOverflow(page);
    }
    if (viewport) await page.setViewportSize(viewport);

    await page.goto(`${PARENT_URL}/id/profile-settings/subscription`);
    await expect(page.locator("h1")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Kid",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
      grade: 3,
    });
    await page.goto(`${PARENT_URL}/en/parent`);
    await expect(page.getByRole("heading", { name: /different portal/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("teacher portal allows teacher and admin, omits PWA manifest, and blocks student", async ({ page }) => {
    expect(existsSync(resolve(REPO_ROOT, "apps/web/dist-portals/teacher/manifest.webmanifest"))).toBe(false);
    const manifestRes = await page.request.get(`${TEACHER_URL}/manifest.webmanifest`);
    const contentType = manifestRes.headers()["content-type"] ?? "";
    expect(manifestRes.status() === 404 || contentType.includes("text/html")).toBe(true);

    await mockApi(page, {
      id: "adm-1",
      role: "ADMIN",
      displayName: "Platform Admin",
      preferredLocale: "en",
      timezone: "Asia/Jakarta",
    });
    await page.goto(`${TEACHER_URL}/en/teacher`);
    await expect(page.getByText("PlanetLogi Teacher")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await mockApi(page, {
      id: "stu-1",
      role: "STUDENT",
      displayName: "Kid",
      preferredLocale: "id",
      timezone: "Asia/Jakarta",
      grade: 3,
    });
    await page.goto(`${TEACHER_URL}/id/teacher`);
    await expect(page.getByRole("heading", { name: /portal yang berbeda/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test("legacy combined web build sends signed-out bookmarks to login without looping", async ({ page }) => {
    await mockApi(page, null);
    await page.route("**/api/v1/auth/refresh", (route) => route.fulfill({ status: 401, json: {} }));
    for (const [path, expected] of [
      // Pages that moved to another host are covered in portal-move.spec.ts.
      ["/en/assignments", "/en/login?next=%2Fen%2Fassignments"],
      ["/id/assignments", "/id/login?next=%2Fid%2Fassignments"],
      ["/id/parent/assignments/new?skill=frac-compare", "/id/login?next=%2Fid%2Fparent%2Fassignments%2Fnew%3Fskill%3Dfrac-compare"],
    ]) {
      await page.goto(`${COMBINED_URL}${path}`);
      await expect(page).toHaveURL(`${COMBINED_URL}${expected}`);
      await expect(page.locator("#loginId")).toBeVisible();
    }
  });

  test("legacy combined web build keeps existing routes working with expected content", async ({ page }) => {
    await mockApi(page, null);
    const checks: Array<{ path: string; verify: () => Promise<void> }> = [
      {
        path: "/en/landing",
        verify: async () => {
          await expect(page.locator("h1")).toContainText(/PlanetLogi|Math|Cosmic|Galaxy/i);
          await expect(page.getByText(/Where would you like to go/i)).toHaveCount(0);
        },
      },
      {
        path: "/en/login",
        verify: async () => {
          await expect(page.locator("#loginId")).toBeVisible();
          await expect(page.locator("#password")).toBeVisible();
          await expect(page.getByText(/Where would you like to go/i)).toHaveCount(0);
          await expect(page.locator("text=404")).toHaveCount(0);
        },
      },
      {
        path: "/en/register",
        verify: async () => {
          await expect(page.locator("#reg-email")).toBeVisible();
          await expect(page.locator("#reg-consent")).toBeVisible();
          await expect(page.getByText(/Where would you like to go/i)).toHaveCount(0);
          await expect(page.locator("text=404")).toHaveCount(0);
        },
      },
      {
        path: "/en/pricing",
        verify: async () => {
          await expect(page.getByRole("button", { name: /IDR/i })).toBeVisible();
          await expect(page.getByRole("button", { name: /USD/i })).toBeVisible();
        },
      },
      {
        path: "/en/help",
        verify: async () => {
          await expect(page.locator('input[type="search"], input[placeholder*="Search" i]').first()).toBeVisible();
          await expect(page.locator("text=404")).toHaveCount(0);
        },
      },
      {
        path: "/en/whats-new",
        verify: async () => {
          await expect(page.getByRole("group", { name: "Filter updates" })).toBeVisible();
          await expect(page.locator("text=404")).toHaveCount(0);
        },
      },
      {
        path: "/en/admin",
        verify: async () => {
          await expect(page.locator("h1")).toBeVisible();
          await expect(page.locator("text=404")).toHaveCount(0);
        },
      },
    ];

    for (const { path, verify } of checks) {
      await page.goto(`${COMBINED_URL}${path}`);
      await expect(page.locator("h1")).toBeVisible();
      await verify();
      await assertNoHorizontalOverflow(page);
    }
  });
});

test.describe("Two-host simultaneous sessions via real portal _worker.js proxies", () => {
  test("keeps student on learn.localhost and parent on parent.localhost isolated in one context", async ({
    browser,
  }) => {
    const studentDist = resolve(REPO_ROOT, "apps/web/dist-portals/student");
    const parentDist = resolve(REPO_ROOT, "apps/web/dist-portals/parent");
    const studentWorker = await import(pathToFileURL(join(studentDist, "_worker.js")).href);
    const parentWorker = await import(pathToFileURL(join(parentDist, "_worker.js")).href);

    const sessions = new Map<string, MockUser>();
    const refreshSessions = new Map<string, MockUser>();
    let tokenSeq = 0;
    let studentAccessToken = "";
    let studentRefreshToken = "";
    let parentAccessToken = "";
    let parentRefreshToken = "";
    const allowedOrigins = new Set<string>();
    const prodWrites: Array<{ origin: string | undefined; user: string; path: string }> = [];
    const logoutCalls: Array<{ origin: string | undefined; user: string | null }> = [];
    const previewHits: string[] = [];

    const makeApiServer = (isPreview: boolean) =>
      createServer(async (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const method = (req.method ?? "GET").toUpperCase();
        const origin = req.headers.origin;
        if (isPreview) previewHits.push(`${method} ${url.pathname}`);

        if (method !== "GET" && method !== "HEAD" && origin && !allowedOrigins.has(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end('{"error":"origin not allowed"}');
          return;
        }
        const sendJson = (status: number, payload: unknown, extraHeaders?: Record<string, string | string[]>) => {
          res.writeHead(status, { "Content-Type": "application/json", ...extraHeaders });
          res.end(JSON.stringify(payload));
        };

        const cookies = parseCookies(req.headers.cookie);
        const currentUser = cookies.get("pl_access") ? sessions.get(cookies.get("pl_access")!) ?? null : null;

        if (url.pathname === "/api/v1/auth/login" && method === "POST") {
          const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as { identifier?: string };
          const user: MockUser =
            body.identifier === "parent@iso.test"
              ? { id: "par-iso", role: "PARENT", displayName: "Parent ISO", preferredLocale: "en", timezone: "Asia/Jakarta" }
              : { id: "stu-iso", role: "STUDENT", displayName: "Student ISO", preferredLocale: "en", timezone: "Asia/Jakarta", grade: 3 };
          const seq = ++tokenSeq;
          const token = `tok-${seq}`;
          const refreshToken = `ref-${seq}`;
          if (user.id === "par-iso") {
            parentAccessToken = token;
            parentRefreshToken = refreshToken;
          } else {
            studentAccessToken = token;
            studentRefreshToken = refreshToken;
          }
          sessions.set(token, user);
          refreshSessions.set(refreshToken, user);
          sendJson(
            200,
            { user },
            {
              "Set-Cookie": [
                `pl_access=${token}; Path=/; HttpOnly; SameSite=Lax`,
                `pl_refresh=${refreshToken}; Path=/api/v1/auth; HttpOnly; SameSite=Lax`,
              ],
            }
          );
          return;
        }
        if (url.pathname === "/api/v1/auth/refresh" && method === "POST") {
          const refreshToken = cookies.get("pl_refresh");
          const refreshedUser = refreshToken ? refreshSessions.get(refreshToken) ?? null : null;
          if (!refreshedUser) return sendJson(401, { error: "unauthorized" });
          const nextToken = `tok-${++tokenSeq}`;
          sessions.set(nextToken, refreshedUser);
          return sendJson(
            200,
            { user: refreshedUser },
            {
              "Set-Cookie": [`pl_access=${nextToken}; Path=/; HttpOnly; SameSite=Lax`],
            }
          );
        }
        if (url.pathname === "/api/v1/auth/me") {
          if (!currentUser) return sendJson(401, { error: "unauthorized" });
          return sendJson(200, { user: currentUser });
        }
        if (url.pathname === "/api/v1/auth/logout" && method === "POST") {
          logoutCalls.push({ origin, user: currentUser?.id ?? null });
          const tok = cookies.get("pl_access");
          const refTok = cookies.get("pl_refresh");
          if (tok) sessions.delete(tok);
          if (refTok) refreshSessions.delete(refTok);
          return sendJson(
            200,
            { ok: true },
            {
              "Set-Cookie": [
                "pl_access=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
                "pl_refresh=; Path=/api/v1/auth; Max-Age=0; HttpOnly; SameSite=Lax",
              ],
            }
          );
        }
        if (url.pathname === "/api/v1/profile/digest-preferences" && method === "PATCH") {
          if (!currentUser) return sendJson(401, { error: "unauthorized" });
          prodWrites.push({ origin, user: currentUser.id, path: url.pathname });
          return sendJson(200, { enabled: true, channel: "email", locale: "en", dayOfWeek: 0, hourLocal: 18, timezone: "Asia/Jakarta" });
        }
        if (url.pathname === "/api/v1/auth/live-feed" || url.pathname === "/api/v1/live-feed") return sendJson(200, { items: [] });
        if (url.pathname === "/api/v1/notifications") return sendJson(200, { items: [] });
        if (url.pathname === "/api/v1/bonus-gift") return sendJson(200, { available: false, rewardAc: 0 });
        if (url.pathname === "/api/v1/daily-orbit/today") {
          return sendJson(200, {
            isOpen: true,
            status: "OPEN",
            completedCount: 0,
            totalSlots: 10,
            changeRemaining: 3,
            slots: [],
            todaySpBreakdown: { totalToday: 0, q1To5: 0, q6To8: 0, q9To10: 0 },
          });
        }
        if (url.pathname === "/api/v1/streak/status") {
          return sendJson(200, { currentStreak: 4, longestStreak: 4, cryoShields: 1, reminderEnabled: false });
        }
        if (url.pathname === "/api/v1/training/weekly-goal") {
          return sendJson(200, {
            weekStartDate: "2026-12-28",
            weekEndDate: "2027-01-03",
            localDate: "2026-12-30",
            timezone: "Asia/Jakarta",
            goalType: "QUESTIONS",
            targetValue: 30,
            currentValue: 10,
            progressPct: 33,
            isCompleted: false,
            questionsSolvedThisWeek: 10,
            activeDaysThisWeek: 2,
            dailyOrbitQuestions: 10,
            trainingQuestions: 0,
            speedDrillQuestions: 0,
            updatedByRole: "STUDENT",
            days: [],
          });
        }
        if (url.pathname.startsWith("/api/v1/academy/topics")) {
          return sendJson(200, { topics: [] });
        }
        if (url.pathname.includes("/skills")) {
          return sendJson(200, { skills: [] });
        }
        if (url.pathname === "/api/v1/dashboard") {
          return sendJson(200, {
            student: { displayName: "Student ISO", grade: 3, starPoints: 10, astroCoins: 5, level: 2, xp: 40, xpNextLevel: 100 },
            dailyOrbit: { open: true, completedToday: false, streak: 4, cryoShields: 1 },
            highlights: [],
          });
        }
        if (url.pathname === "/api/v1/profile/children") return sendJson(200, { children: [] });
        if (url.pathname === "/api/v1/profile/bundle") {
          return sendJson(200, {
            child: { studentId: "stu-1", firstName: "Alya", displayName: "Alya", grade: 3, loginId: "alya3", curriculum: "KURIKULUM_MERDEKA", schoolName: "", isSchoolManaged: false },
            settings: { otpEnabled: false, language: "en", brainGalaxyDailyCapMin: 25 },
          });
        }
        if (url.pathname === "/api/v1/parent/overview") {
          return sendJson(200, {
            child: { studentId: "stu-1", firstName: "Alya", displayName: "Alya", grade: 3, loginId: "alya3", curriculum: "KURIKULUM_MERDEKA", schoolName: "", schoolManaged: false },
            streakDays: 4, cryoShields: 1, masteryCount: 2, competentCount: 1, beginningCount: 1, incompleteCount: 0, focusSkills: [], strengthSkills: [],
          });
        }
        if (url.pathname === "/api/v1/parent/insights" || url.pathname === "/api/v1/parent/skill-insights") {
          return sendJson(200, {
            studentId: "stu-1", studentName: "Alya", grade: 3, locale: "en", curriculum: "ALL",
            generatedAt: "2026-12-30T00:00:00Z", status: "NO_HISTORY",
            attemptedSkillsCount: 0, weakSkillsCount: 0, sparseSkillsCount: 0, masteredSkillsCount: 0, unattemptedCount: 0,
            prioritySkills: [], neverAttempted: [],
          });
        }
        if (url.pathname === "/api/v1/profile/digest-preferences") {
          return sendJson(200, { enabled: false, channel: "email", locale: "en", dayOfWeek: 0, hourLocal: 18, timezone: "Asia/Jakarta" });
        }
        if (url.pathname === "/api/v1/tts/capabilities") return sendJson(200, { available: false });
        return sendJson(200, {});
      });

    const prodApi = makeApiServer(false);
    const previewApi = makeApiServer(true);
    let prodApiOrigin = "";
    let previewApiOrigin = "";
    let studentOrigin = "";
    let parentOrigin = "";

    const makePortalServer = (
      distDir: string,
      worker: { handlePortalEdgeRequest: (req: Request, env: Record<string, unknown>) => Promise<Response> },
      portalUpper: string,
      getOrigin: () => string
    ) =>
      createServer(async (req, res) => {
        const body = await readBody(req);
        const webReq = toWebRequest(req, getOrigin(), body);
        const env = {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          [`${portalUpper}_API_UPSTREAM_ORIGIN`]: prodApiOrigin,
          [`${portalUpper}_PREVIEW_API_UPSTREAM_ORIGIN`]: previewApiOrigin,
          [`${portalUpper}_EXPECTED_ORIGIN`]: getOrigin(),
          ASSETS: {
            fetch: async (assetReq: Request) => {
              const pathname = new URL(assetReq.url).pathname;
              const candidate = resolve(distDir, "." + (pathname === "/" ? "/index.html" : pathname));
              const filePath =
                isContainedInDir(distDir, candidate) && existsSync(candidate) && statSync(candidate).isFile()
                  ? candidate
                  : join(distDir, "index.html");
              return new Response(readFileSync(filePath), {
                status: 200,
                headers: { "Content-Type": MIME_TYPES[extname(filePath)] ?? "application/octet-stream" },
              });
            },
          },
        };
        await writeWebResponse(await worker.handlePortalEdgeRequest(webReq, env), res);
      });

    const studentServer = makePortalServer(studentDist, studentWorker, "STUDENT", () => studentOrigin);
    const parentServer = makePortalServer(parentDist, parentWorker, "PARENT", () => parentOrigin);
    const context = await browser.newContext({ serviceWorkers: "block" });

    try {
      prodApiOrigin = await listen(prodApi, "127.0.0.1");
      previewApiOrigin = await listen(previewApi, "127.0.0.1");
      studentOrigin = await listen(studentServer, "learn.localhost");
      parentOrigin = await listen(parentServer, "parent.localhost");
      allowedOrigins.add(studentOrigin);
      allowedOrigins.add(parentOrigin);

      const studentPage = await context.newPage();
      await studentPage.goto(`${studentOrigin}/en/login`);
      await studentPage.fill("#loginId", "student@iso.test");
      await studentPage.fill("#password", "pw");
      await studentPage.locator('button[type="submit"]').click();
      await expect(studentPage).toHaveURL(/learn\.localhost:\d+\/en\/dashboard/);
      await expect(studentPage.getByText("Student ISO").first()).toBeVisible();
      const studentMeBefore = await studentPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, body: await r.json() };
      });
      expect(studentMeBefore).toEqual({
        status: 200,
        body: { user: expect.objectContaining({ id: "stu-iso", role: "STUDENT" }) },
      });

      const parentPage = await context.newPage();
      await parentPage.goto(`${parentOrigin}/en/login`);
      await parentPage.fill("#loginId", "parent@iso.test");
      await parentPage.fill("#password", "pw");
      await parentPage.locator('button[type="submit"]').click();
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/parent/);
      const parentMeBefore = await parentPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, body: await r.json() };
      });
      expect(parentMeBefore).toEqual({
        status: 200,
        body: { user: expect.objectContaining({ id: "par-iso", role: "PARENT" }) },
      });
      expect(studentAccessToken).not.toBe("");
      expect(studentRefreshToken).not.toBe("");
      expect(parentAccessToken).not.toBe("");
      expect(parentRefreshToken).not.toBe("");
      expect(sessions.has(studentAccessToken)).toBe(true);
      expect(refreshSessions.has(studentRefreshToken)).toBe(true);
      expect(sessions.has(parentAccessToken)).toBe(true);
      expect(refreshSessions.has(parentRefreshToken)).toBe(true);

      // Authenticated write on parent host succeeds with its own origin & cookie
      const writeStatus = await parentPage.evaluate(async () => {
        const r = await fetch("/api/v1/profile/digest-preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: true }),
        });
        return r.status;
      });
      expect(writeStatus).toBe(200);
      expect(prodWrites).toEqual([{ origin: parentOrigin, user: "par-iso", path: "/api/v1/profile/digest-preferences" }]);

      // Cross-origin credentialed logout attempt from student origin to parent proxy is blocked and never reaches upstream
      const crossOriginLogout = await studentPage.evaluate(async (targetOrigin) => {
        const r = await fetch(`${targetOrigin}/api/v1/auth/logout`, {
          method: "POST",
          credentials: "include",
        }).catch(() => null);
        return r ? r.status : 0;
      }, parentOrigin);
      expect([0, 403]).toContain(crossOriginLogout);

      const directCrossOriginLogout = await parentWorker.handlePortalEdgeRequest(
        new Request(`${parentOrigin}/api/v1/auth/logout`, {
          method: "POST",
          headers: { Origin: studentOrigin, "Sec-Fetch-Site": "cross-site" },
        }),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: prodApiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: previewApiOrigin,
          PARENT_EXPECTED_ORIGIN: parentOrigin,
        }
      );
      expect(directCrossOriginLogout.status).toBe(403);
      expect(logoutCalls).toHaveLength(0);
      const parentMeAfterBlocked = await parentPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, body: await r.json() };
      });
      expect(parentMeAfterBlocked).toEqual({
        status: 200,
        body: { user: expect.objectContaining({ id: "par-iso", role: "PARENT" }) },
      });

      // Logging out parent revokes parent session without disturbing student session on learn.localhost
      await expect(parentPage.getByText("PlanetLogi Parent")).toBeVisible();
      await expect(parentPage.getByText("Something went wrong!")).toHaveCount(0);
      const logoutBtn = parentPage.getByRole("button", { name: /Sign Out/i });
      if (await logoutBtn.isVisible()) {
        await logoutBtn.click();
      } else {
        await parentPage.getByRole("button", { name: /Open navigation menu/i }).click();
        await parentPage.getByRole("button", { name: /Sign Out/i }).click();
      }
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/login/);
      expect(logoutCalls).toEqual([{ origin: parentOrigin, user: "par-iso" }]);
      expect(sessions.has(parentAccessToken)).toBe(false);
      expect(refreshSessions.has(parentRefreshToken)).toBe(false);
      expect(sessions.has(studentAccessToken)).toBe(true);
      expect(refreshSessions.has(studentRefreshToken)).toBe(true);

      const replayedParentMe = await fetch(`${prodApiOrigin}/api/v1/auth/me`, {
        headers: { Cookie: `pl_access=${parentAccessToken}` },
      });
      expect(replayedParentMe.status).toBe(401);
      const replayedParentRefresh = await fetch(`${prodApiOrigin}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { Cookie: `pl_refresh=${parentRefreshToken}`, Origin: parentOrigin },
      });
      expect(replayedParentRefresh.status).toBe(401);

      const parentStatusAfterLogout = await parentPage.evaluate(async () => {
        const me = await fetch("/api/v1/auth/me");
        const refresh = await fetch("/api/v1/auth/refresh", { method: "POST" });
        return { me: me.status, refresh: refresh.status };
      });
      expect(parentStatusAfterLogout).toEqual({ me: 401, refresh: 401 });

      const [studentMeReloadRes] = await Promise.all([
        studentPage.waitForResponse(
          (res) => res.url().endsWith("/api/v1/auth/me") && res.status() === 200
        ),
        studentPage.reload(),
      ]);
      expect(studentMeReloadRes.status()).toBe(200);
      await expect(studentPage).toHaveURL(/learn\.localhost:\d+\/en\/dashboard/);
      await expect(studentPage.getByText("Student ISO").first()).toBeVisible();
      await expect(studentPage.getByText("Something went wrong!")).toHaveCount(0);
      const studentMeAfter = await studentPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, body: await r.json() };
      });
      expect(studentMeAfter).toEqual({
        status: 200,
        body: { user: expect.objectContaining({ id: "stu-iso", role: "STUDENT" }) },
      });

      // Preview worker isolation check
      const prevRes = await parentWorker.handlePortalEdgeRequest(
        new Request("https://pr-7.planetlogi-parent.pages.dev/api/v1/auth/me"),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: prodApiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: previewApiOrigin,
        }
      );
      expect(prevRes.status).toBe(401);
      expect(previewHits).toContain("GET /api/v1/auth/me");

      const sharedWithProd = await parentWorker.handlePortalEdgeRequest(
        new Request("https://pr-7.planetlogi-parent.pages.dev/api/v1/auth/me"),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: prodApiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: prodApiOrigin,
        }
      );
      expect(sharedWithProd.status).toBe(401);
    } finally {
      await context.close();
      await Promise.all([
        closeServer(studentServer),
        closeServer(parentServer),
        closeServer(prodApi),
        closeServer(previewApi),
      ]);
    }
  });
});
