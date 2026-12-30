import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { chromium, expect, test } from "@playwright/test";

const REPO_ROOT = resolve(__dirname, "../..");
const WEB_DIR = join(REPO_ROOT, "apps/web");
const WEB_DIST_DIR = join(WEB_DIR, "dist");
const ADMIN_ORIGIN = "https://admin.planetlogi.yaskur.net";
const SITE_ORIGIN = "https://planetlogi.yaskur.net";
const BUILD_LOCK_DIR = join(tmpdir(), "planetlogi-pwa-cutover-build-lock");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
};

function runPnpm(args: string[], env: NodeJS.ProcessEnv, cwd = REPO_ROOT): void {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && npmExecPath.toLowerCase().endsWith(".cjs")) {
    execFileSync(process.execPath, [npmExecPath, ...args], { cwd, env, stdio: "inherit" });
    return;
  }
  if (process.platform === "win32") {
    const cmdLine = ["pnpm", ...args]
      .map((part) => (/\s/.test(part) ? `"${part.replaceAll('"', '\\"')}"` : part))
      .join(" ");
    execFileSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", cmdLine], {
      cwd,
      env,
      stdio: "inherit",
    });
    return;
  }
  execFileSync("pnpm", args, { cwd, env, stdio: "inherit" });
}

function withBuildLock<T>(fn: () => T): T {
  const deadline = Date.now() + 180_000;
  for (;;) {
    try {
      mkdirSync(BUILD_LOCK_DIR);
      break;
    } catch {
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for build lock ${BUILD_LOCK_DIR}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(BUILD_LOCK_DIR, { recursive: true, force: true });
  }
}

function isContainedInDir(baseDir: string, targetPath: string): boolean {
  const relPath = relative(baseDir, targetPath);
  return (
    relPath !== "" &&
    relPath !== ".." &&
    !relPath.startsWith(`..${sep}`) &&
    !isAbsolute(relPath)
  );
}

function serveStaticDist(distDir: string, reqPath: string, res: import("node:http").ServerResponse) {
  const cleanRel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const candidate = resolve(distDir, cleanRel);
  const isFile =
    isContainedInDir(distDir, candidate) && existsSync(candidate) && statSync(candidate).isFile();
  const targetFile = isFile ? candidate : join(distDir, "index.html");
  const ext = extname(targetFile);
  res.statusCode = 200;
  res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
  if (cleanRel === "sw.js" || cleanRel === "index.html" || !isFile) {
    res.setHeader("Cache-Control", "no-store");
  }
  res.end(readFileSync(targetFile));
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

function readCommonLocale(locale: "en" | "id") {
  return JSON.parse(
    readFileSync(join(REPO_ROOT, `packages/i18n/locales/${locale}/common.json`), "utf8")
  ) as {
    adminRedirect: {
      offlineNotice: string;
      unavailable: string;
    };
  };
}

test.describe("Phase 5 PWA upgrade, edge worker redirect, and unconfigured prod dist", () => {
  test.describe.configure({ timeout: 180_000 });

  let workDir = "";
  let configuredDist = "";
  let unconfiguredDist = "";

  test.beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "pl-pwa-cutover-"));
    configuredDist = join(workDir, "configured");
    unconfiguredDist = join(workDir, "unconfigured");

    withBuildLock(() => {
      runPnpm(["--filter", "@planetlogi/web", "build"], {
        ...process.env,
        SITE_ORIGIN,
        VITE_API_BASE_URL: "https://api.yaskur.net",
        VITE_APP_NAME: "PlanetLogi",
        VITE_ADMIN_URL: ADMIN_ORIGIN,
      });
      cpSync(WEB_DIST_DIR, configuredDist, { recursive: true });

      runPnpm(
        ["--filter", "@planetlogi/web", "exec", "vite", "build", "--outDir", unconfiguredDist],
        {
          ...process.env,
          SITE_ORIGIN,
          VITE_API_BASE_URL: "https://api.yaskur.net",
          VITE_APP_NAME: "PlanetLogi",
          VITE_ADMIN_URL: "",
        }
      );
    });
  });

  test.afterAll(() => {
    if (workDir) {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  test("upgraded installed PWA clears legacy CMS from precache and handles offline/online transitions", async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Service worker upgrade + offline control test runs on Chromium");

    let mode: "legacy" | "cutover" = "legacy";
    const legacySw = `
      self.addEventListener("install", (event) => {
        const v2Cache = "workbox-precache-v2-" + self.registration.scope;
        const v1Cache = "workbox-precache-v1-" + self.registration.scope;
        event.waitUntil(
          Promise.all([
            caches.open(v2Cache).then((c) => c.addAll(["/index.html", "/assets/AdminCmsPage-legacy.js"])),
            caches.open(v1Cache).then((c) => c.addAll(["/index.html", "/assets/AdminCmsPage-legacy.js"])),
          ]).then(() => self.skipWaiting())
        );
      });
      self.addEventListener("activate", (event) => {
        event.waitUntil(self.clients.claim());
      });
      self.addEventListener("fetch", (event) => {
        if (event.request.mode === "navigate") {
          event.respondWith(caches.match("/index.html"));
        }
      });
    `;

    const server = createServer((req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (mode === "legacy") {
        if (reqPath === "/sw.js") {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(legacySw);
          return;
        }
        if (reqPath === "/assets/AdminCmsPage-legacy.js") {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.end("window.__LEGACY_CMS__ = true;");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end(
          "<!doctype html><html><body><h1>Legacy Web CMS</h1><script>navigator.serviceWorker.register('/sw.js');</script></body></html>"
        );
        return;
      }
      serveStaticDist(configuredDist, reqPath, res);
    });

    const origin = await listen(server, "localhost");
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      await page.goto(`${origin}/en/admin`);
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
          await new Promise<void>((res) => {
            navigator.serviceWorker.addEventListener("controllerchange", () => res(), { once: true });
          });
        }
        return reg.active?.scriptURL;
      });

      const legacyCacheKeys = await page.evaluate(async () => {
        const names = await caches.keys();
        const urls: string[] = [];
        for (const name of names) {
          const cache = await caches.open(name);
          const reqs = await cache.keys();
          urls.push(...reqs.map((r) => `${name}:${new URL(r.url).pathname}`));
        }
        return urls;
      });
      expect(legacyCacheKeys.some((entry) => entry.includes("AdminCmsPage-legacy.js"))).toBe(true);
      expect(legacyCacheKeys.some((entry) => entry.startsWith("workbox-precache-v1-"))).toBe(true);

      // Flip server to real Phase 5 production dist and trigger SW update takeover.
      mode = "cutover";
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) throw new Error("Expected registered legacy service worker");
        const controllerChanged = new Promise<void>((res) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => res(), { once: true });
        });
        await reg.update();
        await controllerChanged;
        if (reg.active && reg.active.state !== "activated") {
          await new Promise<void>((res) => {
            reg.active!.addEventListener("statechange", () => {
              if (reg.active?.state === "activated") res();
            });
          });
        }
      });

      // Wait for Workbox outdated-cache cleanup & stale entry pruning across ALL caches.
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              const names = await caches.keys();
              const allUrls: string[] = [];
              for (const name of names) {
                const cache = await caches.open(name);
                const reqs = await cache.keys();
                allUrls.push(...reqs.map((r) => new URL(r.url).pathname));
              }
              return {
                hasV1: names.some((n) => n.startsWith("workbox-precache-v1-")),
                hasV2: names.some((n) => n.startsWith("workbox-precache-v2-")),
                stale: allUrls.filter((u) =>
                  /AdminCmsPage|AdminSchoolsOnboarding|legacy/i.test(u)
                ),
              };
            }),
          { timeout: 10_000 }
        )
        .toEqual({ hasV1: false, hasV2: true, stale: [] });

      // Enable real browser offline mode and confirm updated SW serves transition card cleanly.
      await context.setOffline(true);
      for (const locale of ["en", "id"] as const) {
        const copy = readCommonLocale(locale);
        for (const path of [`/${locale}/admin`, `/${locale}/admin/schools`]) {
          for (const viewport of [
            { width: 375, height: 812 },
            { width: 768, height: 1024 },
            { width: 1440, height: 900 },
          ]) {
            await page.setViewportSize(viewport);
            await page.goto(`${origin}${path}`);
            const card = page.getByTestId("admin-portal-redirect");
            await expect(card).toBeVisible();
            await expect(card).toContainText(copy.adminRedirect.offlineNotice);
            await expect(card.locator(`a[href="${ADMIN_ORIGIN}/${locale}"]`)).toBeVisible();
            await expect(card.locator(`a[href="/${locale}"]`)).toBeVisible();

            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            );
            expect(overflow, `${path} @ ${viewport.width}px overflow`).toBeLessThanOrEqual(0);

            const boxes = await card.locator("a").evaluateAll((els) =>
              els.map((el) => {
                const r = el.getBoundingClientRect();
                return { width: r.width, height: r.height };
              })
            );
            for (const box of boxes) {
              expect(box.width, `${path} @ ${viewport.width}px width`).toBeGreaterThanOrEqual(44);
              expect(box.height, `${path} @ ${viewport.width}px height`).toBeGreaterThanOrEqual(44);
            }
          }
        }
      }

      // Register admin stub before restoring networking so the automatic reconnect redirect cannot race it.
      await page.route(`${ADMIN_ORIGIN}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body><h1>Admin Stub</h1></body></html>",
        })
      );
      await context.setOffline(false);
      await expect(page).toHaveURL(`${ADMIN_ORIGIN}/id`);

      for (const [path, locale] of [
        ["/en/admin/schools?secret=1#frag", "en"],
        ["/id/admin?secret=2#frag", "id"],
      ] as const) {
        await page.goto(`${origin}${path}`);
        await expect(page).toHaveURL(`${ADMIN_ORIGIN}/${locale}`);
        const parsed = new URL(page.url());
        expect(parsed.search).toBe("");
        expect(parsed.hash).toBe("");
      }
    } finally {
      await context.close();
      await closeServer(server);
    }
  });

  test("generated dist/_worker.js edge redirect strips query strings, fragments, and referrers", async ({
    page,
  }) => {
    const workerPath = join(configuredDist, "_worker.js");
    const workerSource = readFileSync(workerPath, "utf8");
    const workerDataUrl = `data:text/javascript;base64,${Buffer.from(workerSource, "utf8").toString("base64")}`;
    // Load via data URL so Playwright's .js loader hook does not double-wrap the ES module export.
    const nativeImport = new Function("u", "return import(u)") as (url: string) => Promise<{
      default?: {
        fetch?: (
          request: Request,
          env: { ASSETS: { fetch: (req: Request) => Promise<Response> } }
        ) => Promise<Response>;
        default?: {
          fetch?: (
            request: Request,
            env: { ASSETS: { fetch: (req: Request) => Promise<Response> } }
          ) => Promise<Response>;
        };
      };
    }>;
    const workerMod = await nativeImport(workerDataUrl);
    const worker =
      typeof workerMod.default?.fetch === "function"
        ? workerMod.default
        : workerMod.default?.default;
    expect(typeof worker?.fetch).toBe("function");

    const server = createServer(async (req, res) => {
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const webReq = new Request(`${origin}${req.url ?? "/"}`, { method: req.method ?? "GET" });
      const workerRes = await worker!.fetch!(webReq, {
        ASSETS: {
          async fetch(assetReq) {
            return new Response(`asset:${new URL(assetReq.url).pathname}`, { status: 200 });
          },
        },
      });
      res.statusCode = workerRes.status;
      workerRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await workerRes.arrayBuffer()));
    });

    const origin = await listen(server, "127.0.0.1");
    try {
      // Raw HTTP header verification for GET & POST.
      for (const [path, locale] of [
        ["/en/admin?review=r2&token=secret", "en"],
        ["/en/admin/schools?review=r2&next=/evil", "en"],
        ["/id/admin?review=r2&token=secret", "id"],
        ["/id/admin/schools?review=r2&next=/evil", "id"],
      ] as const) {
        const res = await fetch(`${origin}${path}`, { redirect: "manual" });
        expect(res.status, path).toBe(302);
        expect(res.headers.get("location"), path).toBe(`${ADMIN_ORIGIN}/${locale}#`);
        expect(res.headers.get("cache-control"), path).toContain("no-store");
        expect(res.headers.get("referrer-policy"), path).toContain("no-referrer");
        expect(res.headers.get("x-robots-tag"), path).toContain("noindex");
      }
      const postRes = await fetch(`${origin}/en/admin?review=r2`, {
        method: "POST",
        redirect: "manual",
      });
      expect(postRes.status).toBe(405);

      // Browser navigation verification across Chromium & WebKit.
      await page.route(`${ADMIN_ORIGIN}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body><p id="ref">${route.request().headers()["referer"] ?? ""}</p></body></html>`,
        })
      );
      for (const [path, locale] of [
        ["/en/admin?review=r2&token=secret#secret-frag", "en"],
        ["/en/admin/schools?review=r2#secret-frag", "en"],
        ["/id/admin?review=r2&token=secret#secret-frag", "id"],
        ["/id/admin/schools?review=r2#secret-frag", "id"],
      ] as const) {
        await page.goto(`${origin}${path}`);
        const nav = await page.evaluate(() => ({
          pathname: location.pathname,
          search: location.search,
          hash: location.hash,
          docRef: document.referrer,
          reqRef: document.getElementById("ref")?.textContent ?? "",
        }));
        expect(nav.pathname, path).toBe(`/${locale}`);
        expect(nav.search, path).toBe("");
        expect(nav.hash, path).toBe("");
        expect(nav.docRef, path).toBe("");
        expect(nav.reqRef, path).toBe("");
      }
    } finally {
      await closeServer(server);
    }
  });

  test("login replaces history so Back skips /en/login across cross-portal handoff", async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "History replacement SW test runs on Chromium");

    const webServer = createServer((req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      serveStaticDist(configuredDist, reqPath, res);
    });
    const webOrigin = await listen(webServer, "localhost");

    try {
      for (const revealed of [false, true]) {
        const context = await browser.newContext();
        const page = await context.newPage();
        try {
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
                  id: "adm-bf",
                  role: "ADMIN",
                  displayName: "Admin BF",
                  preferredLocale: "en",
                  timezone: "Asia/Jakarta",
                },
              },
            })
          );
          await page.route(`${ADMIN_ORIGIN}/**`, (route) =>
            route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: "<!doctype html><html><body><h1>Admin Portal Stub</h1></body></html>",
            })
          );

          await page.goto(`${webOrigin}/en/landing`);
          await page.goto(`${webOrigin}/en/login`);
          await page.evaluate(() => navigator.serviceWorker.ready);
          await page.locator("#loginId").fill("admin@planetlogi.local");
          await page.locator("#password").fill("BfCacheStaffSecret!42");
          if (revealed) {
            await page.getByRole("button", { name: "Show" }).click();
            await expect(page.locator("#password")).toHaveAttribute("type", "text");
          }
          await page.locator('button[type="submit"]').click();
          await expect(page).toHaveURL(`${ADMIN_ORIGIN}/en`);

          await page.goBack();
          await expect(page).toHaveURL(`${webOrigin}/en/landing`);
          await page.goto(`${webOrigin}/en/login`);
          await expect(page.locator("#password")).toHaveValue("");
          await expect(page.locator("#password")).toHaveAttribute("type", "password");
        } finally {
          await context.close();
        }
      }
    } finally {
      await closeServer(webServer);
    }
  });

  test("Chrome bfcache restores /en/login with password wiped and hidden", async ({
    browserName: _browserName,
  }, testInfo) => {
    void _browserName;
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "Direct Chrome bfcache test runs once on chromium-desktop"
    );

    let bfcacheBrowser;
    try {
      bfcacheBrowser = await chromium.launch({
        channel: "chrome",
        headless: true,
        ignoreDefaultArgs: ["--disable-back-forward-cache", "--disable-features=BackForwardCache"],
        args: ["--enable-features=BackForwardCache"],
      });
    } catch (err) {
      test.skip(true, `Google Chrome channel unavailable for bfcache test: ${String(err)}`);
      return;
    }

    const webServer = createServer((req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (reqPath.startsWith("/api/v1/auth/live-feed")) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ items: [] }));
        return;
      }
      if (reqPath.startsWith("/api/")) {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ detail: "unauthenticated" }));
        return;
      }
      const cleanRel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const candidate = resolve(configuredDist, cleanRel);
      const isFile =
        isContainedInDir(configuredDist, candidate) &&
        existsSync(candidate) &&
        statSync(candidate).isFile();
      const targetFile = isFile ? candidate : join(configuredDist, "index.html");
      const ext = extname(targetFile);
      res.statusCode = 200;
      res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
      // Use no-cache (not no-store) so Chrome allows bfcache eligibility on cross-origin navigation.
      if (cleanRel === "sw.js" || cleanRel === "index.html" || !isFile) {
        res.setHeader("Cache-Control", "no-cache");
      }
      res.end(readFileSync(targetFile));
    });
    const otherServer = createServer((_req, res) => {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end("<!doctype html><html><body><h1>External Origin</h1></body></html>");
    });

    const webOrigin = await listen(webServer, "localhost");
    const otherOrigin = await listen(otherServer, "127.0.0.1");

    try {
      for (const revealed of [false, true]) {
        const context = await bfcacheBrowser.newContext();
        const page = await context.newPage();
        try {
          await page.addInitScript(() => {
            const w = window as Window & { __bfcacheEvents?: boolean[] };
            w.__bfcacheEvents = [];
            window.addEventListener("pageshow", (event) => {
              w.__bfcacheEvents!.push(event.persisted);
            });
          });
          await page.goto(`${webOrigin}/en/login`, { waitUntil: "networkidle" });
          await page.evaluate(async () => {
            await navigator.serviceWorker.ready;
            if (!navigator.serviceWorker.controller) {
              await new Promise<void>((res) => {
                navigator.serviceWorker.addEventListener("controllerchange", () => res(), {
                  once: true,
                });
              });
            }
          });
          // Reload under the active SW controller so no install/claim work blocks bfcache.
          await page.reload({ waitUntil: "networkidle" });
          await page.locator("#loginId").fill("admin@planetlogi.local");
          await page.locator("#password").fill("BfCacheDirectSecret!99");
          if (revealed) {
            await page.getByRole("button", { name: "Show" }).click();
            await expect(page.locator("#password")).toHaveAttribute("type", "text");
          }
          await page.evaluate((target) => {
            window.location.assign(target);
          }, otherOrigin);
          await expect(page.getByRole("heading", { name: "External Origin" })).toBeVisible();

          // Use commit because bfcache restoration emits pageshow (not load).
          await page.goBack({ waitUntil: "commit" });
          await expect(page).toHaveURL(`${webOrigin}/en/login`);
          await expect
            .poll(() =>
              page.evaluate(
                () => (window as Window & { __bfcacheEvents?: boolean[] }).__bfcacheEvents ?? []
              )
            )
            .toContain(true);
          await expect(page.locator("#password")).toHaveValue("");
          await expect(page.locator("#password")).toHaveAttribute("type", "password");
          await page.getByRole("button", { name: "Show" }).click();
          await expect(page.locator("#password")).toHaveValue("");
        } finally {
          await context.close();
        }
      }
    } finally {
      await bfcacheBrowser.close();
      await Promise.all([closeServer(webServer), closeServer(otherServer)]);
    }
  });

  test("unconfigured production build renders localized fail-closed alert in EN and ID", async ({
    page,
  }) => {
    const server = createServer((req, res) => {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      serveStaticDist(unconfiguredDist, reqPath, res);
    });
    const origin = await listen(server, "127.0.0.1");

    try {
      await page.route("**/api/v1/auth/me", (route) =>
        route.fulfill({ status: 401, json: { detail: "unauthenticated" } })
      );
      for (const locale of ["en", "id"] as const) {
        const copy = readCommonLocale(locale);
        for (const viewport of [
          { width: 375, height: 812 },
          { width: 768, height: 1024 },
          { width: 1440, height: 900 },
        ]) {
          await page.setViewportSize(viewport);
          await page.goto(`${origin}/${locale}/admin`);
          const card = page.getByTestId("admin-portal-redirect");
          await expect(card).toBeVisible();
          await expect(card.locator('[role="alert"]')).toHaveText(copy.adminRedirect.unavailable);
          await expect(card.locator("a[href^='http']")).toHaveCount(0);
          expect(new URL(page.url()).origin).toBe(origin);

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
            expect(box.width, `${locale} @ ${viewport.width}px width`).toBeGreaterThanOrEqual(44);
            expect(box.height, `${locale} @ ${viewport.width}px height`).toBeGreaterThanOrEqual(44);
          }
        }
      }
    } finally {
      await closeServer(server);
    }
  });
});
