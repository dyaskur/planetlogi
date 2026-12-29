import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { handleAdminApiProxy } from "../../apps/admin/functions/_lib/proxy";

type Role = "STUDENT" | "CONTENT_EDITOR" | "ADMIN";

interface TestAccount {
  id: string;
  identifier: string;
  password: string;
  role: Role;
  displayName: string;
}

const ACCOUNTS: TestAccount[] = [
  { id: "stu-iso", identifier: "student@iso.test", password: "pw", role: "STUDENT", displayName: "Raka ISO" },
  { id: "edt-iso", identifier: "editor@iso.test", password: "pw", role: "CONTENT_EDITOR", displayName: "Editor ISO" },
  { id: "adm-iso", identifier: "admin@iso.test", password: "pw", role: "ADMIN", displayName: "Admin ISO" },
];

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

function isContainedInDir(baseDir: string, targetPath: string): boolean {
  const relPath = relative(baseDir, targetPath);
  return (
    relPath !== "" &&
    relPath !== ".." &&
    !relPath.startsWith(`..${sep}`) &&
    !isAbsolute(relPath)
  );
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
  const url = `${origin}${req.url ?? "/"}`;
  return new Request(url, {
    method,
    headers,
    ...(method !== "GET" && method !== "HEAD" && body.byteLength > 0 ? { body: new Uint8Array(body) } : {}),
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
  const buf = Buffer.from(await webRes.arrayBuffer());
  res.end(buf);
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
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
}

test.describe("Two-host session isolation (web localhost vs admin 127.0.0.1 via real Pages Function proxy)", () => {
  const adminDistDir = resolve(__dirname, "../../apps/admin/dist");
  let apiServer: Server;
  let webServer: Server;
  let adminServer: Server;
  let apiOrigin = "";
  let webOrigin = "";
  let adminOrigin = "";
  const allowedOrigins = new Set<string>();
  const accessTokens = new Map<string, TestAccount>();
  const refreshTokens = new Map<string, TestAccount>();
  let tokenSeq = 0;

  function issueCookies(account: TestAccount): string[] {
    tokenSeq += 1;
    const access = `acc-${tokenSeq}-${account.id}`;
    const refresh = `ref-${tokenSeq}-${account.id}`;
    accessTokens.set(access, account);
    refreshTokens.set(refresh, account);
    return [
      `pl_access=${access}; Path=/; HttpOnly; SameSite=Lax`,
      `pl_refresh=${refresh}; Path=/api/v1/auth; HttpOnly; SameSite=Lax`,
    ];
  }

  function clearCookies(): string[] {
    return [
      "pl_access=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
      "pl_refresh=; Path=/api/v1/auth; Max-Age=0; HttpOnly; SameSite=Lax",
    ];
  }

  function sendJson(res: ServerResponse, status: number, body: unknown, cookies?: string[]) {
    if (cookies) {
      res.setHeader("Set-Cookie", cookies);
    }
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  }

  test.beforeAll(async () => {
    if (!existsSync(join(adminDistDir, "index.html"))) {
      throw new Error(
        "apps/admin/dist/index.html is missing. Run `pnpm --filter @planetlogi/admin build` before running admin-session-isolation.spec.ts."
      );
    }

    apiServer = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", apiOrigin);
      const path = url.pathname;
      const method = (req.method ?? "GET").toUpperCase();
      const origin = typeof req.headers.origin === "string" ? req.headers.origin.toLowerCase() : "";
      const cookies = parseCookies(req.headers.cookie);

      // Simulate Go API CSRF origin enforcement on cookie-authenticated mutations.
      if (
        ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
        origin !== "" &&
        (cookies.has("pl_access") || cookies.has("pl_refresh")) &&
        !allowedOrigins.has(origin)
      ) {
        sendJson(res, 403, { detail: "cross-origin cookie request blocked" });
        return;
      }

      if (path === "/api/v1/auth/login" && method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as {
          identifier?: string;
          password?: string;
        };
        const account = ACCOUNTS.find(
          (a) => a.identifier === body.identifier && a.password === body.password
        );
        if (!account) {
          sendJson(res, 401, { detail: "invalid credentials" });
          return;
        }
        sendJson(
          res,
          200,
          {
            user: {
              id: account.id,
              role: account.role,
              displayName: account.displayName,
              grade: account.role === "STUDENT" ? 3 : 0,
              preferredLocale: "en",
              timezone: "Asia/Jakarta",
            },
          },
          issueCookies(account)
        );
        return;
      }

      if (path === "/api/v1/auth/me" && method === "GET") {
        const account = accessTokens.get(cookies.get("pl_access") ?? "");
        if (!account) {
          sendJson(res, 401, { detail: "unauthenticated" });
          return;
        }
        sendJson(res, 200, {
          user: {
            id: account.id,
            role: account.role,
            displayName: account.displayName,
            grade: account.role === "STUDENT" ? 3 : 0,
            preferredLocale: "en",
            timezone: "Asia/Jakarta",
          },
        });
        return;
      }

      if (path === "/api/v1/auth/refresh" && method === "POST") {
        const oldRefresh = cookies.get("pl_refresh") ?? "";
        const account = refreshTokens.get(oldRefresh);
        if (!account) {
          sendJson(res, 401, { detail: "unauthenticated" });
          return;
        }
        refreshTokens.delete(oldRefresh);
        sendJson(
          res,
          200,
          {
            user: {
              id: account.id,
              role: account.role,
              displayName: account.displayName,
              grade: account.role === "STUDENT" ? 3 : 0,
              preferredLocale: "en",
              timezone: "Asia/Jakarta",
            },
          },
          issueCookies(account)
        );
        return;
      }

      if (path === "/api/v1/auth/logout" && method === "POST") {
        const acc = cookies.get("pl_access");
        const ref = cookies.get("pl_refresh");
        if (acc) accessTokens.delete(acc);
        if (ref) refreshTokens.delete(ref);
        sendJson(res, 200, { ok: true }, clearCookies());
        return;
      }

      if (path === "/api/v1/admin/cms/overview" && method === "GET") {
        const account = accessTokens.get(cookies.get("pl_access") ?? "");
        if (!account) {
          sendJson(res, 401, { detail: "unauthenticated" });
          return;
        }
        if (account.role !== "ADMIN" && account.role !== "CONTENT_EDITOR") {
          sendJson(res, 403, { detail: "forbidden" });
          return;
        }
        sendJson(res, 200, { questions: [], templates: [], feedback: [], auditLogs: [] });
        return;
      }

      if (path === "/api/v1/admin/schools") {
        const account = accessTokens.get(cookies.get("pl_access") ?? "");
        if (!account) {
          sendJson(res, 401, { detail: "unauthenticated" });
          return;
        }
        if (account.role !== "ADMIN") {
          sendJson(res, 403, { detail: "forbidden" });
          return;
        }
        if (method === "GET") {
          sendJson(res, 200, {
            schools: [
              {
                id: "sch-iso",
                name: "SDN Isolasi 01",
                countryCode: "ID",
                timezone: "Asia/Jakarta",
                rolloverMonth: 7,
                rolloverDay: 1,
                licenseSeats: 100,
                classroomCount: 1,
                studentCount: 25,
                staffCount: 0,
                staff: [],
                createdAt: "2026-12-01T00:00:00Z",
              },
            ],
          });
          return;
        }
        if (method === "POST") {
          sendJson(res, 201, {
            id: "sch-new",
            name: "SDN Baru",
            countryCode: "ID",
            timezone: "Asia/Jakarta",
            rolloverMonth: 7,
            rolloverDay: 1,
            licenseSeats: 50,
            classroomCount: 0,
            studentCount: 0,
            staffCount: 0,
            staff: [],
            createdAt: "2026-12-29T00:00:00Z",
          });
          return;
        }
      }

      sendJson(res, 404, { detail: "not found" });
    });

    webServer = createServer(async (req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (reqPath.startsWith("/api/")) {
        const body = await readBody(req);
        const target = new URL(req.url ?? "/", apiOrigin);
        const fwdHeaders = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v === undefined || k.toLowerCase() === "host" || k.toLowerCase() === "content-length") continue;
          fwdHeaders.set(k, Array.isArray(v) ? v.join(", ") : v);
        }
        const upstream = await fetch(target.toString(), {
          method: req.method ?? "GET",
          headers: fwdHeaders,
          ...(req.method !== "GET" && req.method !== "HEAD" && body.byteLength > 0
            ? { body: new Uint8Array(body) }
            : {}),
        });
        await writeWebResponse(upstream, res);
        return;
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end("<!doctype html><html lang='en'><head><title>Web Harness</title></head><body><h1>Web Host</h1></body></html>");
    });

    adminServer = createServer(async (req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (reqPath.startsWith("/api/")) {
        const body = await readBody(req);
        const webReq = toWebRequest(req, adminOrigin, body);
        const proxyRes = await handleAdminApiProxy(webReq, {
          ADMIN_API_UPSTREAM_ORIGIN: apiOrigin,
          ALLOW_LOOPBACK_UPSTREAM: "true",
          CF_PAGES_BRANCH: "main",
        });
        await writeWebResponse(proxyRes, res);
        return;
      }

      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const candidate = resolve(adminDistDir, rel);
      const isSafe =
        isContainedInDir(adminDistDir, candidate) && existsSync(candidate) && statSync(candidate).isFile();
      const targetFile = isSafe ? candidate : join(adminDistDir, "index.html");
      const ext = extname(targetFile);
      res.statusCode = 200;
      res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
      res.end(readFileSync(targetFile));
    });

    apiOrigin = await listen(apiServer, "127.0.0.1");
    webOrigin = await listen(webServer, "localhost");
    adminOrigin = await listen(adminServer, "127.0.0.1");
    allowedOrigins.add(webOrigin.toLowerCase());
    allowedOrigins.add(adminOrigin.toLowerCase());
  });

  test.afterAll(async () => {
    await Promise.all([closeServer(adminServer), closeServer(webServer), closeServer(apiServer)]);
  });

  test("isolates cookies, enforces RBAC, blocks cross-origin reads/writes, and survives independent refresh and logout", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const webPage = await context.newPage();
    const adminPage = await context.newPage();

    try {
      // 1. Sign in as STUDENT on web (localhost).
      await webPage.goto(`${webOrigin}/`);
      const webLoginStatus = await webPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: "student@iso.test", password: "pw" }),
        });
        return r.status;
      });
      expect(webLoginStatus).toBe(200);

      // 2. Opening admin (127.0.0.1) in the SAME browser context must still require login.
      await adminPage.goto(`${adminOrigin}/en`);
      await expect(adminPage).toHaveURL(new RegExp(`${adminOrigin}/en/login$`));

      // 3. Sign in as STUDENT on admin -> Access Denied and 403 on direct protected API calls.
      await adminPage.fill("#admin-identifier", "student@iso.test");
      await adminPage.fill("#admin-password", "pw");
      await adminPage.getByRole("button", { name: "Sign In to Admin" }).click();
      await expect(adminPage.getByRole("heading", { name: "Access Denied" })).toBeVisible();

      const studentStatuses = await adminPage.evaluate(async () => {
        const [cms, schools] = await Promise.all([
          fetch("/api/v1/admin/cms/overview").then((r) => r.status),
          fetch("/api/v1/admin/schools").then((r) => r.status),
        ]);
        return { cms, schools };
      });
      expect(studentStatuses).toEqual({ cms: 403, schools: 403 });

      // Sign out on admin; web student session remains active after reload.
      await adminPage.getByRole("button", { name: "Sign Out & Switch Account" }).click();
      await expect(adminPage).toHaveURL(new RegExp(`${adminOrigin}/en/login$`));
      await webPage.reload();
      const webStillStudent = await webPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, role: (await r.json()).user?.role };
      });
      expect(webStillStudent).toEqual({ status: 200, role: "STUDENT" });

      // 4. Sign in as CONTENT_EDITOR on admin -> CMS loads without Schools tab, POST /admin/schools is 403.
      await adminPage.fill("#admin-identifier", "editor@iso.test");
      await adminPage.fill("#admin-password", "pw");
      await adminPage.getByRole("button", { name: "Sign In to Admin" }).click();
      await expect(adminPage.getByText("Editor ISO")).toBeVisible();
      await expect(adminPage.getByRole("button", { name: "Schools Onboarding" })).toHaveCount(0);

      const editorSchoolPost = await adminPage.evaluate(async () => {
        const r = await fetch("/api/v1/admin/schools", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Denied School" }),
        });
        return r.status;
      });
      expect(editorSchoolPost).toBe(403);
      await adminPage.getByRole("button", { name: "Sign Out" }).click();
      await expect(adminPage).toHaveURL(new RegExp(`${adminOrigin}/en/login$`));

      // 5. Sign in as ADMIN on admin -> verify no-store private headers and no CORS headers.
      await adminPage.fill("#admin-identifier", "admin@iso.test");
      await adminPage.fill("#admin-password", "pw");
      await adminPage.getByRole("button", { name: "Sign In to Admin" }).click();
      await expect(adminPage.getByRole("button", { name: "Schools Onboarding" })).toBeVisible();

      const adminHeaders = await adminPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return {
          status: r.status,
          role: (await r.json()).user?.role,
          cacheControl: r.headers.get("cache-control"),
          acao: r.headers.get("access-control-allow-origin"),
          robots: r.headers.get("x-robots-tag"),
        };
      });
      expect(adminHeaders).toEqual({
        status: 200,
        role: "ADMIN",
        cacheControl: "no-store, private",
        acao: null,
        robots: "noindex, nofollow",
      });

      // Cross-origin request from web (localhost) to admin proxy (127.0.0.1) is blocked with 403.
      const crossOriginBlocked = await webPage.evaluate(async (targetOrigin) => {
        const results: number[] = [];
        for (const method of ["GET", "POST"]) {
          try {
            const r = await fetch(`${targetOrigin}/api/v1/admin/schools`, {
              method,
              credentials: "include",
              ...(method === "POST"
                ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Cross" }) }
                : {}),
            });
            results.push(r.status);
          } catch {
            // Browser rejects CORS-less 403 responses from cross-origin fetch; verify server-side below too.
            results.push(-1);
          }
        }
        return results;
      }, adminOrigin);
      expect(crossOriginBlocked).toEqual([-1, -1]);

      const directCrossOriginGet = await fetch(`${adminOrigin}/api/v1/admin/schools`, {
        method: "GET",
        headers: { Origin: webOrigin },
      });
      expect(directCrossOriginGet.status).toBe(403);
      expect(directCrossOriginGet.headers.get("access-control-allow-origin")).toBeNull();

      // 6. Refresh both sessions independently and reload both tabs.
      const [webRefresh, adminRefresh] = await Promise.all([
        webPage.evaluate(() => fetch("/api/v1/auth/refresh", { method: "POST" }).then((r) => r.status)),
        adminPage.evaluate(() => fetch("/api/v1/auth/refresh", { method: "POST" }).then((r) => r.status)),
      ]);
      expect(webRefresh).toBe(200);
      expect(adminRefresh).toBe(200);

      await Promise.all([webPage.reload(), adminPage.reload()]);
      await expect(adminPage.getByText("Admin ISO")).toBeVisible();
      const webAfterRefresh = await webPage.evaluate(async () => (await fetch("/api/v1/auth/me")).json());
      expect(webAfterRefresh.user?.role).toBe("STUDENT");

      // 7. Logging out admin leaves web student intact.
      await adminPage.getByRole("button", { name: "Sign Out" }).click();
      await expect(adminPage).toHaveURL(new RegExp(`${adminOrigin}/en/login$`));
      await webPage.reload();
      const webAfterAdminLogout = await webPage.evaluate(async () => {
        const r = await fetch("/api/v1/auth/me");
        return { status: r.status, role: (await r.json()).user?.role };
      });
      expect(webAfterAdminLogout).toEqual({ status: 200, role: "STUDENT" });

      // 8. Re-login admin, then log out web -> admin remains signed in after reload.
      await adminPage.fill("#admin-identifier", "admin@iso.test");
      await adminPage.fill("#admin-password", "pw");
      await adminPage.getByRole("button", { name: "Sign In to Admin" }).click();
      await expect(adminPage.getByText("Admin ISO")).toBeVisible();

      const webLogout = await webPage.evaluate(() =>
        fetch("/api/v1/auth/logout", { method: "POST" }).then((r) => r.status)
      );
      expect(webLogout).toBe(200);
      const webAfterLogout = await webPage.evaluate(() => fetch("/api/v1/auth/me").then((r) => r.status));
      expect(webAfterLogout).toBe(401);

      await adminPage.reload();
      await expect(adminPage.getByText("Admin ISO")).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
