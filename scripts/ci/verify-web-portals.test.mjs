import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import {
  buildRollbackManifest,
  findForbiddenModules,
  verifyPortalDist,
} from "./verify-web-portals.mjs";

const GOOD_HEADERS = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'
`;

const GOOD_WORKER = `// worker\nif (!requestUrl.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);\n// preview API upstream must be isolated from production\n`;
const GOOD_ROUTES = JSON.stringify({ version: 1, include: ["/api/*"], exclude: [] });

function createTempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "planetlogi-portal-verify-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
}

function landingHtml(locale) {
  return `<!doctype html><html lang="${locale}"><head><link rel="canonical" href="https://planetlogi.example/${locale}/landing" /><link rel="alternate" hreflang="en" href="https://planetlogi.example/en/landing" /><link rel="alternate" hreflang="id" href="https://planetlogi.example/id/landing" /><link rel="alternate" hreflang="x-default" href="https://planetlogi.example/en/landing" /></head><body><h1>PlanetLogi</h1><div id="root"></div></body></html>`;
}

test("reports a missing dist directory instead of throwing", (t) => {
  assert.equal(verifyPortalDist("student", join(createTempDir(t), "missing")).ok, false);
});

test("verifies valid public dist and rejects leaked PWA, missing worker, or scoped noindex", (t) => {
  const dir = createTempDir(t);
  writeFiles(dir, {
    "index.html": '<!doctype html><html><head><meta name="theme-color" content="#0B1026" /></head><body><div id="root"></div></body></html>',
    "_headers": GOOD_HEADERS,
    "_worker.js": GOOD_WORKER,
    "_routes.json": GOOD_ROUTES,
    "en.html": landingHtml("en"),
    "id.html": landingHtml("id"),
    "en/landing.html": landingHtml("en"),
    "id/landing.html": landingHtml("id"),
    "sw.js": "self.registration.unregister();",
  });
  assert.equal(verifyPortalDist("public", dir).ok, true);
  assert.equal(verifyPortalDist("public", dir, { allowPreviewNoindex: true }).ok, false);

  for (const badRoutes of [
    { version: 1, include: ["/api/*"], exclude: ["/api/*"] },
    { version: 1, include: ["/api/*"], exclude: ["/*"] },
    { version: 1, include: ["/api/*"], exclude: "/api/*" },
  ]) {
    writeFiles(dir, { "_routes.json": JSON.stringify(badRoutes) });
    const badRouteRes = verifyPortalDist("public", dir);
    assert.equal(badRouteRes.ok, false, `should reject ${JSON.stringify(badRoutes)}`);
    assert.ok(badRouteRes.errors.some((e) => e.includes("_routes.json")));
  }
  writeFiles(dir, {
    "_routes.json": JSON.stringify({
      version: 1,
      include: ["/api/*", "/en/admin", "/en/admin/*", "/id/admin", "/id/admin/*"],
      exclude: [],
    }),
  });
  assert.equal(verifyPortalDist("public", dir).ok, true);
  writeFiles(dir, { "_routes.json": GOOD_ROUTES });

  writeFiles(dir, {
    "_headers": `${GOOD_HEADERS}\n/private/*\n  X-Robots-Tag: noindex, nofollow\n`,
  });
  assert.equal(verifyPortalDist("public", dir, { allowPreviewNoindex: true }).ok, false);

  writeFiles(dir, {
    "_headers": `${GOOD_HEADERS}  X-Robots-Tag: noindex, nofollow\n`,
  });
  assert.equal(verifyPortalDist("public", dir).ok, false);
  assert.equal(verifyPortalDist("public", dir, { allowPreviewNoindex: true }).ok, true);

  for (const worker of ["// leaked", 'self.registration.unregister(); self.addEventListener("fetch", () => {});']) {
    writeFiles(dir, { "_headers": GOOD_HEADERS, "sw.js": worker });
    const leaked = verifyPortalDist("public", dir);
    assert.equal(leaked.ok, false);
    assert.ok(leaked.errors.some((e) => e.includes("only removes itself")));
  }
});

test("verifies valid student/parent PWA dist and rejects null/array manifests, cross-portal icons, and prerender leaks", (t) => {
  for (const [portal, name, id, cacheId, icon, siblingIcon] of [
    ["student", "PlanetLogi Learn", "/?portal=student", "planetlogi-student", "icons/planetlogi-student-icon.svg", "icons/planetlogi-parent-icon.svg"],
    ["parent", "PlanetLogi Parent", "/?portal=parent", "planetlogi-parent", "icons/planetlogi-parent-icon.svg", "icons/planetlogi-student-icon.svg"],
  ]) {
    const dir = createTempDir(t);
    const pngs = [180, 512].map((size) => `icons/planetlogi-${portal}-${size}.png`);
    const icons = [icon, ...pngs].map((path) => ({ src: `/${path}` }));
    writeFiles(dir, {
      "index.html": `<!doctype html><html><head><meta name="theme-color" content="#0B1026" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="apple-touch-icon" href="/${pngs[0]}" /></head><body><div id="root"></div></body></html>`,
      "_headers": `${GOOD_HEADERS}  X-Robots-Tag: noindex, nofollow\n`,
      "_worker.js": GOOD_WORKER,
      "_routes.json": GOOD_ROUTES,
      "manifest.webmanifest": JSON.stringify({
        id,
        name,
        short_name: name,
        start_url: "/",
        scope: "/",
        display: "standalone",
        icons,
      }),
      ...Object.fromEntries([icon, ...pngs].map((path) => [path, "icon"])),
      "sw.js": `const cacheId="${cacheId}"; new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\\/api\\//] });`,
    });
    assert.equal(verifyPortalDist(portal, dir).ok, true, portal);

    const ownIndex = readFileSync(join(dir, "index.html"), "utf8");
    writeFiles(dir, { "index.html": ownIndex.replace(pngs[0], "icons/apple-touch-icon.png") });
    assert.equal(verifyPortalDist(portal, dir).ok, false, `${portal} must not share a home-screen icon`);
    writeFiles(dir, { "index.html": ownIndex });

    for (const badManifest of ["null", "[]"]) {
      writeFiles(dir, { "manifest.webmanifest": badManifest });
      const badRes = verifyPortalDist(portal, dir);
      assert.equal(badRes.ok, false, `${portal} should reject manifest ${badManifest}`);
      assert.ok(badRes.errors.some((e) => e.includes("JSON object")));
    }

    writeFiles(dir, {
      "manifest.webmanifest": JSON.stringify({
        id,
        name,
        short_name: name,
        start_url: "/",
        scope: "/",
        display: "standalone",
        icons,
      }),
      [siblingIcon]: "<svg></svg>",
      "en/landing.html": landingHtml("en"),
      "sw.js": `const cacheId="${cacheId}"; precacheAndRoute([{url:"_worker.js"}]); new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\\/api\\//] });`,
    });
    const invalid = verifyPortalDist(portal, dir);
    assert.equal(invalid.ok, false);
    assert.ok(invalid.errors.some((e) => e.includes(siblingIcon)));
    assert.ok(invalid.errors.some((e) => e.includes("en/landing.html")));
    assert.ok(invalid.errors.some((e) => e.includes("_worker.js")));
  }
});

test("verifies valid teacher dist without PWA and rejects missing or scoped noindex", (t) => {
  const dir = createTempDir(t);
  writeFiles(dir, {
    "index.html": '<!doctype html><html><head><meta name="theme-color" content="#0B1026" /></head><body><div id="root"></div></body></html>',
    "_headers": `${GOOD_HEADERS}  X-Robots-Tag: noindex, nofollow\n`,
    "_worker.js": GOOD_WORKER,
    "_routes.json": GOOD_ROUTES,
  });
  assert.equal(verifyPortalDist("teacher", dir).ok, true);

  writeFiles(dir, { "_headers": GOOD_HEADERS });
  assert.equal(verifyPortalDist("teacher", dir).ok, false);

  writeFiles(dir, { "_headers": `${GOOD_HEADERS}\n/private/*\n  X-Robots-Tag: noindex, nofollow\n` });
  assert.equal(verifyPortalDist("teacher", dir).ok, false);
});

test("detects forbidden modules in portal chunk graph and recursively hashes rollback manifest", (t) => {
  const hits = findForbiddenModules(
    [{ fileName: "assets/index.js", modules: { "/repo/apps/web/src/routes/$locale/brain-galaxy/BrainGalaxyPage.tsx": {} } }],
    "parent"
  );
  assert.equal(hits.length, 1);

  const dir = createTempDir(t);
  writeFiles(dir, {
    "index.html": "<html></html>",
    "_headers": GOOD_HEADERS,
    "registerSW.js": "// sw",
    "workbox-abc123.js": "// wb",
    "icons/planetlogi-parent-icon.svg": "<svg/>",
  });
  const manifest = buildRollbackManifest("public", dir, { allJs: { raw: 100, gzip: 50 } }, { commitSha: "abc1234", generatedAt: "2026-12-30T00:00:00.000Z" });
  assert.equal(manifest.portal, "public");
  assert.equal(manifest.commitSha, "abc1234");
  assert.match(manifest.files["index.html"].sha256, /^[0-9a-f]{64}$/);
  assert.match(manifest.files["registerSW.js"].sha256, /^[0-9a-f]{64}$/);
  assert.match(manifest.files["workbox-abc123.js"].sha256, /^[0-9a-f]{64}$/);
  assert.match(manifest.files["icons/planetlogi-parent-icon.svg"].sha256, /^[0-9a-f]{64}$/);
});

test("prerender-marketing refuses private portals", () => {
  const script = resolve("apps/web/scripts/prerender-marketing.mjs");
  for (const portal of ["student", "parent", "teacher"]) {
    assert.throws(
      () =>
        execFileSync(process.execPath, [script], {
          env: { ...process.env, VITE_PORTAL: portal },
          stdio: "pipe",
        }),
      /refusing to prerender private portal/
    );
  }
});

test("isolated portal Vite build ignores exported VITE_API_BASE_URL", async (t) => {
  const outDir = createTempDir(t);
  const webDir = resolve("apps/web");
  const prevPortal = process.env.VITE_PORTAL;
  const prevApiBase = process.env.VITE_API_BASE_URL;
  process.env.VITE_PORTAL = "teacher";
  process.env.VITE_API_BASE_URL = "https://leaked-shared-api.example.test";
  try {
    const requireFromWeb = createRequire(join(webDir, "package.json"));
    const { build } = await import(pathToFileURL(requireFromWeb.resolve("vite")).href);
    await build({
      root: webDir,
      configFile: join(webDir, "vite.config.ts"),
      build: { outDir },
      logLevel: "error",
    });
    const collectJs = (dir) => {
      const files = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collectJs(full));
        else if (entry.name.endsWith(".js")) files.push(full);
      }
      return files;
    };
    const jsFiles = collectJs(outDir);
    assert.ok(jsFiles.length > 0, "expected emitted JS files");
    for (const file of jsFiles) {
      const content = readFileSync(file, "utf8");
      assert.equal(
        content.includes("leaked-shared-api.example.test"),
        false,
        `VITE_API_BASE_URL leaked into ${file}`
      );
    }
  } finally {
    if (prevPortal === undefined) delete process.env.VITE_PORTAL;
    else process.env.VITE_PORTAL = prevPortal;
    if (prevApiBase === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = prevApiBase;
  }
});
