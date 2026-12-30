import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "../..");
const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
};

interface MockUser {
  id: string;
  role: "STUDENT" | "PARENT";
  displayName: string;
  preferredLocale: "en" | "id";
  timezone: string;
  grade?: number;
  sessionLocked?: boolean;
  reauthExpiresAt?: string | null;
}

function isContainedInDir(baseDir: string, candidate: string): boolean {
  const base = resolve(baseDir);
  const target = resolve(candidate);
  return target === base || target.startsWith(`${base}/`);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on("end", () => res(Buffer.concat(chunks)));
    req.on("error", rej);
  });
}

function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    out.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  return out;
}

function listen(server: Server, host: string): Promise<string> {
  return new Promise((res, rej) => {
    server.once("error", rej);
    server.listen(0, host, () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        rej(new Error("expected TCP address"));
        return;
      }
      res(`http://${host}:${addr.port}`);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((res) => {
    server.closeAllConnections?.();
    server.close(() => res());
  });
}

function toWebRequest(req: IncomingMessage, origin: string, body: Buffer): Request {
  const method = (req.method ?? "GET").toUpperCase();
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, v);
    }
  }
  const hasBody = method !== "GET" && method !== "HEAD" && body.length > 0;
  return new Request(`${origin}${req.url ?? "/"}`, {
    method,
    headers,
    body: hasBody ? new Uint8Array(body) : undefined,
  });
}

async function writeWebResponse(webRes: Response, nodeRes: ServerResponse): Promise<void> {
  const setCookies = webRes.headers.getSetCookie?.() ?? [];
  const headerEntries: Array<[string, string | string[]]> = [];
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    headerEntries.push([key, value]);
  });
  if (setCookies.length > 0) {
    headerEntries.push(["Set-Cookie", setCookies]);
  }
  for (const [key, value] of headerEntries) {
    nodeRes.setHeader(key, value);
  }
  nodeRes.statusCode = webRes.status;
  const buf = Buffer.from(await webRes.arrayBuffer());
  nodeRes.end(buf);
}

test.use({ serviceWorkers: "block" });

test.describe("Phase 8 parent portal pilot", () => {
  test("two-host family isolation: two linked children, live student draft, server lock, stale tab, reauth, and bidirectional logout", async ({
    browser,
  }) => {
    const combinedDist = resolve(REPO_ROOT, "apps/web/dist");
    const parentDist = resolve(REPO_ROOT, "apps/web/dist-portals/parent");
    const parentWorker = await import(pathToFileURL(join(parentDist, "_worker.js")).href);

    interface SessionEntry {
      user: MockUser;
      locked: boolean;
      reauthExpiresAt: string | null;
    }

    const accessSessions = new Map<string, SessionEntry>();
    const refreshSessions = new Map<string, SessionEntry>();
    let tokenSeq = 0;
    let studentAccessToken = "";
    let parentAccessToken = "";
    let parentRefreshToken = "";
    let digestEnabled = false;
    let lastUnsubGetCookie: string | undefined = "not-called";
    let lastUnsubPostCookie: string | undefined = "not-called";
    const allowedOrigins = new Set<string>();

    const children = [
      {
        studentId: "child-alya",
        firstName: "Alya",
        displayName: "Alya",
        grade: 3,
        loginId: "alya3",
        curriculum: "KURIKULUM_MERDEKA",
        schoolName: "SD Bintang",
        isSchoolManaged: false,
        schoolManaged: false,
      },
      {
        studentId: "child-bima",
        firstName: "Bima",
        displayName: "Bima",
        grade: 5,
        loginId: "bima5",
        curriculum: "SINGAPORE_MOE",
        schoolName: "SD Mentari",
        isSchoolManaged: false,
        schoolManaged: false,
      },
    ];

    const apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = (req.method ?? "GET").toUpperCase();
      const origin = req.headers.origin;
      const sendJson = (
        status: number,
        payload: unknown,
        extraHeaders?: Record<string, string | string[]>
      ) => {
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "https://learn.planetlogi.example",
          "Access-Control-Allow-Credentials": "true",
          ...extraHeaders,
        });
        res.end(JSON.stringify(payload));
      };

      const cookies = parseCookies(req.headers.cookie);
      const accessTok = cookies.get("pl_access") ?? "";
      const session = accessTok ? accessSessions.get(accessTok) ?? null : null;
      const isParentLocked = Boolean(session?.user.role === "PARENT" && session.locked);

      if (url.pathname === "/api/v1/auth/login" && method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as {
          identifier?: string;
        };
        const user: MockUser =
          body.identifier === "parent@pilot.test"
            ? {
                id: "par-pilot",
                role: "PARENT",
                displayName: "Parent Pilot",
                preferredLocale: "en",
                timezone: "Asia/Jakarta",
                sessionLocked: false,
                reauthExpiresAt: "2099-01-01T00:00:00Z",
              }
            : {
                id: "stu-alya",
                role: "STUDENT",
                displayName: "Alya Student",
                preferredLocale: "en",
                timezone: "Asia/Jakarta",
                grade: 3,
              };
        const seq = ++tokenSeq;
        const aTok = `acc-${seq}`;
        const rTok = `ref-${seq}`;
        const entry: SessionEntry = {
          user,
          locked: false,
          reauthExpiresAt: user.role === "PARENT" ? "2099-01-01T00:00:00Z" : null,
        };
        accessSessions.set(aTok, entry);
        refreshSessions.set(rTok, entry);
        if (user.role === "PARENT") {
          parentAccessToken = aTok;
          parentRefreshToken = rTok;
        } else {
          studentAccessToken = aTok;
        }
        return sendJson(
          200,
          { user },
          {
            "Set-Cookie": [
              `pl_access=${aTok}; Path=/; HttpOnly; SameSite=Lax`,
              `pl_refresh=${rTok}; Path=/api/v1/auth; HttpOnly; SameSite=Lax`,
            ],
          }
        );
      }

      if (url.pathname === "/api/v1/auth/me") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        return sendJson(200, {
          user: {
            ...session.user,
            sessionLocked: session.locked,
            reauthExpiresAt: session.locked ? null : session.reauthExpiresAt,
          },
        });
      }

      if (url.pathname === "/api/v1/auth/refresh" && method === "POST") {
        const rTok = cookies.get("pl_refresh") ?? "";
        const entry = rTok ? refreshSessions.get(rTok) ?? null : null;
        if (!entry) return sendJson(401, { error: "unauthorized" });
        const nextTok = `acc-${++tokenSeq}`;
        accessSessions.set(nextTok, entry);
        return sendJson(
          200,
          {
            user: {
              ...entry.user,
              sessionLocked: entry.locked,
              reauthExpiresAt: entry.locked ? null : entry.reauthExpiresAt,
            },
          },
          { "Set-Cookie": [`pl_access=${nextTok}; Path=/; HttpOnly; SameSite=Lax`] }
        );
      }

      if (url.pathname === "/api/v1/auth/lock" && method === "POST") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (session.user.role !== "PARENT") return sendJson(403, { detail: "parent role required" });
        session.locked = true;
        session.reauthExpiresAt = null;
        return sendJson(200, { locked: true });
      }

      if (url.pathname === "/api/v1/auth/reauthenticate" && method === "POST") {
        if (!session) return sendJson(401, { detail: "unauthenticated" });
        if (session.user.role !== "PARENT") return sendJson(403, { detail: "parent role required" });
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as {
          password?: string;
        };
        if (body.password !== "parentpw123") {
          return sendJson(401, { detail: "invalid password" });
        }
        session.locked = false;
        session.reauthExpiresAt = "2099-01-01T00:00:00Z";
        return sendJson(200, { verified: true, reauthExpiresAt: session.reauthExpiresAt });
      }

      if (url.pathname === "/api/v1/auth/logout" && method === "POST") {
        const rTok = cookies.get("pl_refresh") ?? "";
        if (accessTok) accessSessions.delete(accessTok);
        if (rTok) refreshSessions.delete(rTok);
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

      if (url.pathname === "/api/v1/auth/live-feed" || url.pathname === "/api/v1/notifications") {
        return sendJson(200, { items: [] });
      }
      if (url.pathname === "/api/v1/bonus-gift") {
        return sendJson(200, { available: false, rewardAc: 0 });
      }

      // Assignments (student solver + parent builder)
      if (url.pathname === "/api/v1/assignments") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        return sendJson(200, {
          assignments: [
            {
              id: "asg-1",
              title: "Fraction Warmup",
              assignedByRole: "PARENT",
              assignedByName: "Parent Pilot",
              dueDate: "2027-01-10",
              status: "INCOMPLETE",
              questionCount: 1,
              completedCount: 0,
              rewardAc: 10,
            },
          ],
        });
      }
      if (url.pathname === "/api/v1/assignments/asg-1") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        return sendJson(200, {
          summary: {
            id: "asg-1",
            title: "Fraction Warmup",
            assignedByRole: "PARENT",
            assignedByName: "Parent Pilot",
            dueDate: "2027-01-10",
            status: "INCOMPLETE",
            questionCount: 1,
            completedCount: 0,
            rewardAc: 10,
          },
          questions: [
            {
              index: 1,
              question: {
                id: "q-1",
                templateCode: "frac-compare",
                seed: 1,
                grade: 3,
                skillCode: "frac-compare",
                skillName: "Compare Fractions",
                curriculumCode: "KURIKULUM_MERDEKA",
                difficulty: 1,
                inputType: "single_numeric",
                locale: "en",
                stem: "What is 20 + 22?",
                ttsText: "What is 20 plus 22?",
                hints: [],
              },
            },
          ],
        });
      }

      if (url.pathname === "/api/v1/profile/children") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        return sendJson(200, { children: session.user.role === "PARENT" ? children : [] });
      }
      if (url.pathname === "/api/v1/profile/bundle") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        const childId = url.searchParams.get("childId") || "child-alya";
        const child = children.find((c) => c.studentId === childId);
        if (!child) return sendJson(404, { detail: "child not linked" });
        return sendJson(200, {
          child,
          settings: { otpEnabled: false, language: "en", brainGalaxyDailyCapMin: 25 },
        });
      }
      if (url.pathname === "/api/v1/profile/settings" && method === "PATCH") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (session.user.role !== "PARENT") return sendJson(403, { detail: "parent account required" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        if (origin && !allowedOrigins.has(origin)) return sendJson(403, { detail: "origin blocked" });
        return sendJson(200, { ok: true });
      }
      if (url.pathname === "/api/v1/parent/overview") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (session.user.role !== "PARENT") return sendJson(403, { detail: "parent account required" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        const childId = url.searchParams.get("childId") || "child-alya";
        const child = children.find((c) => c.studentId === childId);
        if (!child) return sendJson(404, { detail: "child not linked" });
        return sendJson(200, {
          child,
          streakDays: child.studentId === "child-bima" ? 9 : 4,
          cryoShields: 1,
          masteryCount: child.studentId === "child-bima" ? 5 : 2,
          competentCount: 1,
          beginningCount: 1,
          incompleteCount: 0,
          focusSkills: [],
          strengthSkills: [],
        });
      }
      if (url.pathname === "/api/v1/parent/insights" || url.pathname === "/api/v1/parent/skill-insights") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        const childId = url.searchParams.get("childId") || "child-alya";
        const child = children.find((c) => c.studentId === childId);
        if (!child) return sendJson(404, { detail: "child not linked" });
        return sendJson(200, {
          studentId: child.studentId,
          studentName: child.firstName,
          grade: child.grade,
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
        });
      }
      if (url.pathname === "/api/v1/profile/digest-preferences") {
        if (!session) return sendJson(401, { error: "unauthorized" });
        if (session.user.role !== "PARENT") return sendJson(403, { detail: "parent account required" });
        if (isParentLocked) return sendJson(403, { detail: "parent session locked; reauthentication required" });
        if (method === "PATCH") {
          digestEnabled = true;
        }
        return sendJson(200, {
          enabled: digestEnabled,
          channel: "email",
          locale: "en",
          dayOfWeek: 0,
          hourLocal: 9,
          timezone: "Asia/Jakarta",
        });
      }
      if (url.pathname === "/api/v1/training/skills") {
        return sendJson(200, {
          skills: [
            {
              code: "frac-compare",
              templateCode: "frac-compare",
              name: "Compare Fractions",
              proficiencyTier: "BEGINNING",
              proficiencyPct: 35,
            },
          ],
        });
      }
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
      if (url.pathname === "/api/v1/dashboard") {
        return sendJson(200, {
          student: { displayName: "Alya Student", grade: 3, starPoints: 10, astroCoins: 5, level: 2, xp: 40, xpNextLevel: 100 },
          dailyOrbit: { open: true, completedToday: false, streak: 4, cryoShields: 1 },
          highlights: [],
        });
      }
      if (url.pathname === "/api/v1/parent/digest/unsubscribe") {
        if (method === "GET") {
          lastUnsubGetCookie = req.headers.cookie;
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end('<!doctype html><html><body><form method="POST"><button type="submit">Unsubscribe</button></form></body></html>');
          return;
        }
        if (method === "POST") {
          lastUnsubPostCookie = req.headers.cookie;
          digestEnabled = false;
          return sendJson(200, { ok: true, alreadyUnsubscribed: false });
        }
      }
      return sendJson(200, {});
    });

    let apiOrigin = "";
    let studentOrigin = "";
    let parentOrigin = "";

    const studentServer = createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? "/", studentOrigin);
      if (reqUrl.pathname.startsWith("/api/")) {
        const body = await readBody(req);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v === undefined || k.toLowerCase() === "host") continue;
          if (Array.isArray(v)) v.forEach((item) => headers.append(k, item));
          else headers.set(k, v);
        }
        const upstream = await fetch(`${apiOrigin}${reqUrl.pathname}${reqUrl.search}`, {
          method: req.method,
          headers,
          body: req.method !== "GET" && req.method !== "HEAD" && body.length > 0 ? new Uint8Array(body) : undefined,
        });
        await writeWebResponse(upstream, res);
        return;
      }
      const candidate = resolve(combinedDist, "." + (reqUrl.pathname === "/" ? "/index.html" : reqUrl.pathname));
      const filePath =
        isContainedInDir(combinedDist, candidate) && existsSync(candidate) && statSync(candidate).isFile()
          ? candidate
          : join(combinedDist, "index.html");
      res.writeHead(200, { "Content-Type": MIME_TYPES[extname(filePath)] ?? "application/octet-stream" });
      res.end(readFileSync(filePath));
    });

    const parentServer = createServer(async (req, res) => {
      const body = await readBody(req);
      const webReq = toWebRequest(req, parentOrigin, body);
      const env = {
        ALLOW_LOOPBACK_UPSTREAM: "true",
        PARENT_API_UPSTREAM_ORIGIN: apiOrigin,
        PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "http://127.0.0.1:65432",
        PARENT_EXPECTED_ORIGIN: parentOrigin,
        ASSETS: {
          fetch: async (assetReq: Request) => {
            const pathname = new URL(assetReq.url).pathname;
            const candidate = resolve(parentDist, "." + (pathname === "/" ? "/index.html" : pathname));
            const filePath =
              isContainedInDir(parentDist, candidate) && existsSync(candidate) && statSync(candidate).isFile()
                ? candidate
                : join(parentDist, "index.html");
            return new Response(readFileSync(filePath), {
              status: 200,
              headers: { "Content-Type": MIME_TYPES[extname(filePath)] ?? "application/octet-stream" },
            });
          },
        },
      };
      await writeWebResponse(await parentWorker.handlePortalEdgeRequest(webReq, env), res);
    });

    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      apiOrigin = await listen(apiServer, "127.0.0.1");
      studentOrigin = await listen(studentServer, "localhost");
      parentOrigin = await listen(parentServer, "parent.localhost");
      allowedOrigins.add(studentOrigin);
      allowedOrigins.add(parentOrigin);

      // 1. Student logs in on combined host and starts an assignment draft ("42").
      const studentPage = await context.newPage();
      await studentPage.goto(`${studentOrigin}/en/login`);
      await studentPage.fill("#loginId", "alya3");
      await studentPage.fill("#password", "kidpw");
      await studentPage.locator('button[type="submit"]').click();
      await expect(studentPage).toHaveURL(/localhost:\d+\/en\/dashboard/);
      await studentPage.goto(`${studentOrigin}/en/assignments`);
      await studentPage.getByRole("button", { name: /Open/i }).first().click();
      const draftInput = studentPage.locator('input[type="text"], input[type="number"]').first();
      await draftInput.fill("42");
      await expect(draftInput).toHaveValue("42");

      // Wrong-role student mutation to parent settings fails with 403.
      const studentSettingsStatus = await studentPage.evaluate(async () => {
        const r = await fetch("/api/v1/profile/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language: "id" }),
        });
        return r.status;
      });
      expect(studentSettingsStatus).toBe(403);

      // 2. Parent logs in on parent.localhost with safe return-path check & two linked children.
      const parentPage = await context.newPage();
      await parentPage.goto(`${parentOrigin}/en/parent/assignments/new?skill=frac-compare&childId=child-bima`);
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/login\?next=/);
      await parentPage.fill("#loginId", "parent@pilot.test");
      await parentPage.fill("#password", "parentpw123");
      await parentPage.locator('button[type="submit"]').click();
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/parent\/assignments\/new\?skill=frac-compare&childId=child-bima/);
      await expect(parentPage.getByText(/Assigning to Bima \(Grade 5\)/i)).toBeVisible();
      await expect(parentPage.getByText("Compare Fractions")).toBeVisible();
      await expect(parentPage.locator('input[type="checkbox"]').first()).toBeChecked();

      // Switch to overview and verify both linked children & unlinked-child rejection.
      await parentPage.goto(`${parentOrigin}/en/parent`);
      const childSelect = parentPage.locator("#parent-portal-child");
      await expect(childSelect).toBeVisible();
      await childSelect.selectOption("child-bima");
      await expect(parentPage.getByText("9 days")).toBeVisible();

      const unlinkedStatus = await parentPage.evaluate(async () => {
        const r = await fetch("/api/v1/parent/overview?childId=child-other-family");
        return r.status;
      });
      expect(unlinkedStatus).toBe(404);

      // Sibling CORS headers are stripped by the parent proxy.
      const corsHeader = await parentPage.evaluate(async () => {
        const r = await fetch("/api/v1/parent/overview?childId=child-alya");
        return r.headers.get("access-control-allow-origin");
      });
      expect(corsHeader).toBeNull();

      // 3. Stale Tab 2 opens on parent.localhost; locking Tab 1 locks BOTH tabs & server.
      const parentTab2 = await context.newPage();
      await parentTab2.goto(`${parentOrigin}/en/parent`);
      await expect(parentTab2.locator("#parent-portal-child")).toBeVisible();

      const lockBtn = parentPage.getByRole("button", { name: /Lock Portal/i });
      if (await lockBtn.isVisible()) {
        await lockBtn.click();
      } else {
        await parentPage.getByRole("button", { name: /Open navigation menu/i }).click();
        await parentPage.getByRole("button", { name: /Lock Portal/i }).click();
      }

      await expect(parentPage.getByRole("heading", { name: /Parent Portal Locked/i })).toBeVisible();
      await expect(parentPage.locator("#parent-portal-child")).toHaveCount(0);
      await expect(parentTab2.getByRole("heading", { name: /Parent Portal Locked/i })).toBeVisible();
      await expect(parentTab2.locator("#parent-portal-child")).toHaveCount(0);

      // Server-side lock enforcement on direct API calls (403).
      const lockedApiStatuses = await parentPage.evaluate(async () => {
        const ov = await fetch("/api/v1/parent/overview?childId=child-alya");
        const st = await fetch("/api/v1/profile/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language: "id" }),
        });
        return { ov: ov.status, st: st.status };
      });
      expect(lockedApiStatuses).toEqual({ ov: 403, st: 403 });

      // Reload stays locked; student tab remains signed in with draft "42".
      await parentPage.reload();
      await expect(parentPage.getByRole("heading", { name: /Parent Portal Locked/i })).toBeVisible();
      await expect(draftInput).toHaveValue("42");

      // Wrong password fails (401); expired access token + valid refresh recovers seamlessly without reload.
      await parentPage.fill("#parent-lock-password", "wrongpw");
      await parentPage.getByRole("button", { name: /Unlock Parent Portal/i }).click();
      await expect(parentPage.getByRole("alert")).toBeVisible();
      // Drop access session server-side while keeping refresh session intact to simulate >15m access expiry.
      accessSessions.delete(parentAccessToken);
      await parentPage.fill("#parent-lock-password", "parentpw123");
      await parentPage.getByRole("button", { name: /Unlock Parent Portal/i }).click();
      await expect(parentPage.locator("#parent-portal-child")).toBeVisible();
      // Track latest parent access token minted by refresh for subsequent logout revocation check.
      for (const [tok, entry] of accessSessions.entries()) {
        if (entry.user.role === "PARENT") parentAccessToken = tok;
      }

      // Digest unsubscribe GET & POST through parent worker strip cookies.
      const unsubGet = await parentWorker.handlePortalEdgeRequest(
        new Request(`${parentOrigin}/api/v1/parent/digest/unsubscribe?token=demo-tok`, {
          headers: { "Sec-Fetch-Site": "cross-site", Cookie: `pl_access=${parentAccessToken}` },
        }),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: apiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "http://127.0.0.1:65432",
        }
      );
      expect(unsubGet.status).toBe(200);
      expect(await unsubGet.text()).toContain('<form method="POST">');
      expect(lastUnsubGetCookie).toBeUndefined();

      const unsubPost = await parentWorker.handlePortalEdgeRequest(
        new Request(`${parentOrigin}/api/v1/parent/digest/unsubscribe?token=demo-tok`, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: "null",
            Cookie: `pl_access=${parentAccessToken}`,
          },
          body: "List-Unsubscribe=One-Click",
        }),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: apiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "http://127.0.0.1:65432",
        }
      );
      expect(unsubPost.status).toBe(200);
      expect(lastUnsubPostCookie).toBeUndefined();

      // Cross-site read blocked at parent worker.
      const blockedRead = await parentWorker.handlePortalEdgeRequest(
        new Request(`${parentOrigin}/api/v1/parent/overview`, {
          headers: { "Sec-Fetch-Site": "same-site", Cookie: `pl_access=${parentAccessToken}` },
        }),
        {
          ALLOW_LOOPBACK_UPSTREAM: "true",
          PARENT_API_UPSTREAM_ORIGIN: apiOrigin,
          PARENT_PREVIEW_API_UPSTREAM_ORIGIN: "http://127.0.0.1:65432",
        }
      );
      expect(blockedRead.status).toBe(403);

      // 4. Parent signs out -> parent tokens revoked server-side, sibling tab cleared; student draft "42" intact.
      const signOutBtn = parentPage.getByRole("button", { name: /Sign Out/i });
      if (await signOutBtn.isVisible()) {
        await signOutBtn.click();
      } else {
        await parentPage.getByRole("button", { name: /Open navigation menu/i }).click();
        await parentPage.getByRole("button", { name: /Sign Out/i }).click();
      }
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/login/);
      await expect(parentTab2).toHaveURL(/parent\.localhost:\d+\/en\/login/);
      await expect(parentTab2.locator("#parent-portal-child")).toHaveCount(0);
      expect(accessSessions.has(parentAccessToken)).toBe(false);
      expect(refreshSessions.has(parentRefreshToken)).toBe(false);
      expect(accessSessions.has(studentAccessToken)).toBe(true);
      await expect(draftInput).toHaveValue("42");

      // 5. External ?next falls back safely to /en/parent.
      await parentPage.goto(`${parentOrigin}/en/login?next=https://evil.example/steal`);
      await parentPage.fill("#loginId", "parent@pilot.test");
      await parentPage.fill("#password", "parentpw123");
      await parentPage.locator('button[type="submit"]').click();
      await expect(parentPage).toHaveURL(/parent\.localhost:\d+\/en\/parent$/);

      // 6. Reverse check: student signs out; parent stays authenticated after reload.
      await studentPage.evaluate(() => fetch("/api/v1/auth/logout", { method: "POST" }));
      expect(accessSessions.has(studentAccessToken)).toBe(false);
      await parentPage.reload();
      await expect(parentPage.locator("#parent-portal-child")).toBeVisible();
    } finally {
      await context.close();
      await Promise.all([closeServer(parentServer), closeServer(studentServer), closeServer(apiServer)]);
    }
  });

  test("parent registration covers consent, with/without child, sessionIssued=false fallback, and ID locale", async ({
    page,
    baseURL,
  }) => {
    void baseURL;
    const parentDist = resolve(REPO_ROOT, "apps/web/dist-portals/parent");
    const parentOrigin = `http://parent.localhost:${process.env.E2E_PARENT_PORT ?? "5177"}`;
    let mode: "with-child" | "no-child" | "no-session" = "with-child";

    await page.route("**/api/v1/**", async (route) => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.pathname === "/api/v1/auth/me") {
        await route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"unauth"}' });
        return;
      }
      if (reqUrl.pathname === "/api/v1/auth/register") {
        if (mode === "no-session") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              user: { id: "par-ns", role: "PARENT", displayName: "New Parent", preferredLocale: "en", timezone: "Asia/Jakarta" },
              sessionIssued: false,
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            user: {
              id: "par-new",
              role: "PARENT",
              displayName: "New Parent",
              preferredLocale: mode === "no-child" ? "id" : "en",
              timezone: "Asia/Jakarta",
            },
            ...(mode === "with-child"
              ? {
                  child: {
                    id: "stu-new",
                    role: "STUDENT",
                    displayName: "Raka",
                    grade: 2,
                    preferredLocale: "en",
                    timezone: "Asia/Jakarta",
                  },
                }
              : {}),
            sessionIssued: true,
          }),
        });
        return;
      }
      if (reqUrl.pathname === "/api/v1/profile/bundle") {
        await route.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"no linked child"}' });
        return;
      }
      if (reqUrl.pathname === "/api/v1/profile/children") {
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"children":[]}' });
        return;
      }
      if (reqUrl.pathname === "/api/v1/parent/overview") {
        await route.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"no linked child"}' });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    expect(existsSync(join(parentDist, "index.html"))).toBe(true);

    // 1. sessionIssued=false fallback
    mode = "no-session";
    await page.goto(`${parentOrigin}/en/register`);
    await page.fill("#reg-display-name", "New Parent");
    await page.fill("#reg-email", "new@parent.test");
    await page.fill("#reg-password", "password123");
    await page.fill("#reg-child-name", "Raka");
    await page.fill("#reg-child-login", "raka2026");
    await page.fill("#reg-child-password", "kidpw123");
    await page.check("#reg-consent");
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("status")).toContainText(/couldn't sign you in automatically/i);

    // 2. Without optional child in Indonesian -> /id/profile-settings
    mode = "no-child";
    await page.goto(`${parentOrigin}/id/register`);
    await page.fill("#reg-display-name", "Orang Tua Baru");
    await page.fill("#reg-email", "ortu@parent.test");
    await page.fill("#reg-password", "password123");
    await page.locator('input[type="checkbox"]').first().uncheck();
    await page.check("#reg-consent");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/parent\.localhost:\d+\/id\/profile-settings/);
    await expect(page.getByText(/belum menambahkan profil anak/i)).toBeVisible({ timeout: 12_000 });

    // 3. With optional child in English -> /en/parent
    mode = "with-child";
    await page.goto(`${parentOrigin}/en/register`);
    await page.fill("#reg-display-name", "New Parent");
    await page.fill("#reg-email", "new2@parent.test");
    await page.fill("#reg-password", "password123");
    await page.fill("#reg-child-name", "Raka");
    await page.fill("#reg-child-login", "raka2026");
    await page.fill("#reg-child-password", "kidpw123");
    await page.check("#reg-consent");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/parent\.localhost:\d+\/en\/parent/);

    await page.unroute("**/api/v1/**");
  });
});
