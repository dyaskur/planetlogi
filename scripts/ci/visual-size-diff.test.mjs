import test from "node:test";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import {
  discoverRouteHtmlFiles,
  extractReferencedAssets,
  gzipSize,
  measurePageSizes,
} from "./measure-page-sizes.mjs";
import {
  comparePageSizes,
  escapeMarkdown,
  formatBytes,
  formatDelta,
  formatPercent,
  renderSizeMarkdown,
} from "./compare-page-sizes.mjs";
import {
  buildShotGallery,
  escapeHtml,
  renderGalleryHtml,
  renderShotsMarkdown,
  sanitizeGalleryUrl,
} from "./build-shot-gallery.mjs";
import { MOVIE_SHOTS } from "./movie-shots.mjs";
import { startStaticServer } from "./capture-and-compare-shots.mjs";
import {
  hasManifestLinkInHead,
  hasRobotsNoindex,
  isManifestObject,
} from "./verify-pwa-dist.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

function makeTempDir(t, prefix = "planetlogi-visual-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeFiles(root, files) {
  for (const [relativePath, content] of Object.entries(files)) {
    const absolute = join(root, relativePath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, "utf8");
  }
}

function makeDistFixture(t) {
  const dist = makeTempDir(t, "planetlogi-dist-");
  const htmlIndex = `<!doctype html><html><head>
    <link rel="stylesheet" href="/assets/app-abc123.css">
    <link rel="icon" href="/icons/planet.svg">
    <link rel="manifest" href="/manifest.webmanifest">
    <script type="module" src="/assets/app-abc123.js"></script>
  </head><body><div id="root"></div></body></html>`;
  const htmlEn = `<!doctype html><html lang="en"><head>
    <link rel="stylesheet" href="/assets/app-abc123.css">
    <script type="module" src="/assets/app-abc123.js"></script>
    <script type="module" src="/assets/en-extra.js"></script>
  </head><body><div id="root">Landing EN</div></body></html>`;
  const htmlId = htmlEn.replace('lang="en"', 'lang="id"').replace("Landing EN", "Landing ID");
  const appJs = `console.log("${"planetlogi".repeat(200)}");\n`;
  const enExtraJs = `export const locale = "en";\n`;
  const appCss = `.galaxy { color: #22d3ee; }\n${".star { opacity: 0.9; }\n".repeat(30)}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>`;

  writeFiles(dist, {
    "index.html": htmlIndex,
    "en.html": htmlEn,
    "id.html": htmlId,
    "en/landing.html": htmlEn.replace("Landing EN", "Landing EN Prerender"),
    "id/landing.html": htmlId.replace("Landing ID", "Landing ID Prerender"),
    "assets/app-abc123.js": appJs,
    "assets/app-abc123.css": appCss,
    "assets/en-extra.js": enExtraJs,
    "icons/planet.svg": svg,
    "manifest.webmanifest": JSON.stringify({ name: "PlanetLogi" }),
    "sw.js": "self.addEventListener('install', () => {});\n",
    "_redirects": "/* /index.html 200\n",
    "_headers": "/*\n  X-Frame-Options: DENY\n",
    ".DS_Store": "dotfile",
    ".well-known/secret.txt": "ignored dot directory",
  });

  const contents = Object.fromEntries(
    Object.entries({
      "index.html": htmlIndex,
      "en.html": htmlEn,
      "id.html": htmlId,
      "en/landing.html": htmlEn.replace("Landing EN", "Landing EN Prerender"),
      "id/landing.html": htmlId.replace("Landing ID", "Landing ID Prerender"),
      "assets/app-abc123.js": appJs,
      "assets/app-abc123.css": appCss,
      "assets/en-extra.js": enExtraJs,
      "icons/planet.svg": svg,
      "manifest.webmanifest": JSON.stringify({ name: "PlanetLogi" }),
      "sw.js": "self.addEventListener('install', () => {});\n",
    }).map(([path, text]) => [path, Buffer.from(text, "utf8")])
  );

  return { dist, contents };
}

test("verify-pwa-dist rejects non-object manifests, commented head links, and reversed robots meta", (t) => {
  assert.equal(isManifestObject(null), false);
  assert.equal(isManifestObject([]), false);
  assert.equal(isManifestObject(true), false);
  assert.equal(isManifestObject(123), false);
  assert.equal(isManifestObject("manifest"), false);
  assert.equal(isManifestObject({ name: "PlanetLogi" }), true);

  const commentedManifest = `<!doctype html><html><head>
    <!-- <link rel="manifest" href="/manifest.webmanifest"> -->
  </head><body><div id="root"></div></body></html>`;
  assert.equal(hasManifestLinkInHead(commentedManifest), false);
  assert.equal(
    hasManifestLinkInHead(`<html><body><link rel="manifest" href="/manifest.webmanifest"></body></html>`),
    false
  );
  assert.equal(
    hasManifestLinkInHead(`<html><head><link href="/manifest.webmanifest" rel="manifest"></head></html>`),
    true
  );

  const reversedRobots = `<html><head><meta content="noindex" name="robots"></head></html>`;
  assert.equal(hasRobotsNoindex(reversedRobots), true);
  assert.equal(
    hasRobotsNoindex(`<html><head><!-- <meta name="robots" content="noindex"> --></head></html>`),
    false
  );

  const dist = makeTempDir(t, "planetlogi-pwa-");
  writeFiles(dist, {
    "manifest.webmanifest": "null",
    "index.html": `<html><head><!-- <link rel="manifest" href="/manifest.webmanifest"> --><meta content="noindex" name="robots"></head><body><div id="root"></div></body></html>`,
  });
  const result = spawnSync(process.execPath, [join(SCRIPT_DIR, "verify-pwa-dist.mjs"), dist], {
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /manifest\.webmanifest is a JSON object/);
  assert.match(result.stderr, /index\.html links manifest\.webmanifest/);
  assert.match(result.stderr, /index\.html is not noindex/);
});

test("measure-page-sizes computes raw and gzip sizes and discovers static routes", (t) => {
  const { dist, contents } = makeDistFixture(t);

  assert.deepEqual(
    discoverRouteHtmlFiles(dist).map((route) => route.url),
    ["/", "/en", "/id", "/en/landing", "/id/landing"]
  );

  const measured = measurePageSizes(dist, { commit: "abc1234" });
  assert.equal(measured.commit, "abc1234");
  assert.deepEqual(Object.keys(measured.routes), [
    "/",
    "/en",
    "/id",
    "/en/landing",
    "/id/landing",
  ]);
  assert.equal(measured.routes["/en"].htmlFile, "en.html");

  const gz = (path) => gzipSync(contents[path], { level: 9 }).length;
  const enRoute = measured.routes["/en"];
  assert.deepEqual(enRoute.files.js, ["assets/app-abc123.js", "assets/en-extra.js"]);
  assert.deepEqual(enRoute.files.css, ["assets/app-abc123.css"]);
  assert.deepEqual(enRoute.files.assets, []);

  const enHtmlRaw = contents["en.html"].byteLength;
  const appJsRaw = contents["assets/app-abc123.js"].byteLength;
  const enExtraRaw = contents["assets/en-extra.js"].byteLength;
  const appCssRaw = contents["assets/app-abc123.css"].byteLength;
  assert.equal(enRoute.raw.html, enHtmlRaw);
  assert.equal(enRoute.raw.js, appJsRaw + enExtraRaw);
  assert.equal(enRoute.raw.css, appCssRaw);
  assert.equal(enRoute.raw.total, enHtmlRaw + appJsRaw + enExtraRaw + appCssRaw);
  assert.equal(enRoute.gzip.html, gz("en.html"));
  assert.equal(enRoute.gzip.js, gz("assets/app-abc123.js") + gz("assets/en-extra.js"));
  assert.equal(enRoute.gzip.css, gz("assets/app-abc123.css"));
  assert.equal(
    enRoute.gzip.total,
    enRoute.gzip.html + enRoute.gzip.js + enRoute.gzip.css + enRoute.gzip.assets
  );

  const rootRoute = measured.routes["/"];
  assert.deepEqual(rootRoute.files.assets, ["icons/planet.svg", "manifest.webmanifest"]);
  assert.equal(
    rootRoute.raw.assets,
    contents["icons/planet.svg"].byteLength + contents["manifest.webmanifest"].byteLength
  );
  assert.equal(rootRoute.gzip.assets, gz("icons/planet.svg") + gz("manifest.webmanifest"));
  assert.equal(gzipSize(contents["assets/app-abc123.css"]), gz("assets/app-abc123.css"));

  const site = measured.site;
  const expectedFiles = Object.keys(contents).sort();
  assert.equal(site.fileCount, expectedFiles.length);
  const expectedRawTotal = expectedFiles.reduce((sum, path) => sum + contents[path].byteLength, 0);
  const expectedGzipTotal = expectedFiles.reduce((sum, path) => sum + gz(path), 0);
  assert.equal(site.raw.total, expectedRawTotal);
  assert.equal(site.gzip.total, expectedGzipTotal);
  assert.equal(
    site.raw.total,
    site.raw.html + site.raw.js + site.raw.css + site.raw.assets
  );
  assert.equal(
    site.gzip.total,
    site.gzip.html + site.gzip.js + site.gzip.css + site.gzip.assets
  );
  const expectedHtmlRaw = Object.keys(contents)
    .filter((path) => path.endsWith(".html"))
    .reduce((sum, path) => sum + contents[path].byteLength, 0);
  assert.equal(site.raw.html, expectedHtmlRaw);
  assert.ok(site.topChunks.length > 0 && site.topChunks.length <= 10);
  assert.ok(site.topChunks.every((chunk) => chunk.type === "js" || chunk.type === "css"));
  for (let i = 1; i < site.topChunks.length; i += 1) {
    assert.ok(site.topChunks[i - 1].raw >= site.topChunks[i].raw);
  }
});

test("measure-page-sizes only reports routes present in dist and ignores dotfiles", (t) => {
  const dist = makeTempDir(t, "planetlogi-minimal-");
  writeFiles(dist, {
    "index.html": "<html></html>",
    "en/landing.html": '<html><script src="/assets/a.js"></script></html>',
    "assets/a.js": "console.log(1);",
    ".hidden": "nope",
    "_redirects": "/* /index.html 200",
  });

  assert.deepEqual(discoverRouteHtmlFiles(dist), [
    { url: "/", htmlFile: "index.html" },
    { url: "/en/landing", htmlFile: "en/landing.html" },
  ]);
  const measured = measurePageSizes(dist);
  assert.deepEqual(Object.keys(measured.routes), ["/", "/en/landing"]);
  assert.equal(measured.site.fileCount, 3);
  assert.equal(measured.routes["/en/landing"].raw.js, Buffer.byteLength("console.log(1);"));
  assert.equal(measured.commit, null);
});

function sampleSizeDoc({ commit, routeTotal, routeGzip, chunkRaw, chunkGzip }) {
  return {
    schemaVersion: 1,
    commit,
    routes: {
      "/en": {
        url: "/en",
        htmlFile: "en.html",
        raw: {
          html: 1000,
          js: routeTotal - 1000,
          css: 0,
          assets: 0,
          total: routeTotal,
        },
        gzip: {
          html: 500,
          js: routeGzip - 500,
          css: 0,
          assets: 0,
          total: routeGzip,
        },
      },
    },
    site: {
      fileCount: 2,
      raw: { html: 1000, js: routeTotal - 1000, css: 0, assets: 0, total: routeTotal },
      gzip: { html: 500, js: routeGzip - 500, css: 0, assets: 0, total: routeGzip },
      topChunks: [
        {
          path: "assets/app.js",
          type: "js",
          raw: chunkRaw,
          gzip: chunkGzip,
        },
      ],
    },
  };
}

test("format helpers produce readable bytes, deltas, and percentages", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KiB");
  assert.equal(formatBytes(1024 * 1024 * 2.5), "2.5 MiB");
  assert.equal(formatDelta(0), "0 B");
  assert.equal(formatDelta(1234), "+1.2 KiB");
  assert.equal(formatDelta(-450), "-450 B");
  assert.equal(formatPercent(0), "0.0%");
  assert.equal(formatPercent(12.34), "+12.3%");
  assert.equal(formatPercent(-5.55), "-5.5%");
  assert.equal(formatPercent(null), "n/a");
});

test("compare-page-sizes computes byte and percent deltas with markdown table", () => {
  const base = sampleSizeDoc({
    commit: "base111",
    routeTotal: 4500,
    routeGzip: 2000,
    chunkRaw: 3500,
    chunkGzip: 1500,
  });
  const head = sampleSizeDoc({
    commit: "head222",
    routeTotal: 4500 + 1234,
    routeGzip: 2000 + 234,
    chunkRaw: 3500 + 1234,
    chunkGzip: 1500 + 234,
  });

  const compared = comparePageSizes(head, base);
  assert.equal(compared.baseAvailable, true);
  assert.equal(compared.headCommit, "head222");
  assert.equal(compared.baseCommit, "base111");
  assert.equal(compared.routes["/en"].status, "larger");
  assert.equal(compared.routes["/en"].raw.base, 4500);
  assert.equal(compared.routes["/en"].raw.head, 5734);
  assert.equal(compared.routes["/en"].raw.delta, 1234);
  assert.ok(Math.abs(compared.routes["/en"].raw.percent - (1234 / 4500) * 100) < 1e-9);
  assert.equal(compared.routes["/en"].gzip.delta, 234);
  assert.equal(compared.site.status, "larger");
  assert.equal(compared.site.raw.delta, 1234);
  assert.equal(compared.site.gzip.delta, 234);
  assert.equal(compared.chunks[0].status, "larger");
  assert.equal(compared.chunks[0].raw.delta, 1234);

  const markdown = renderSizeMarkdown(compared);
  assert.match(markdown, /## Frontend Bundle Size Diff/);
  assert.match(markdown, /\| Route \| Raw base \| Raw head \| Raw delta \| Raw % \|/);
  assert.match(markdown, /\| `\/en` \| 4\.4 KiB \| 5\.6 KiB \| \+1\.2 KiB \| \+27\.4% \|/);
  assert.match(markdown, /\+234 B/);
  assert.match(markdown, /\+11\.7%/);
  assert.match(markdown, /larger/);
  assert.match(markdown, /\*\*Site total\*\*/);
  assert.match(markdown, /Largest JS\/CSS Chunks/);
  assert.match(markdown, /`base111`/);
  assert.match(markdown, /`head222`/);
});

test("compare-page-sizes handles missing or invalid baseline gracefully", () => {
  const head = sampleSizeDoc({
    commit: "head333",
    routeTotal: 5000,
    routeGzip: 2200,
    chunkRaw: 4000,
    chunkGzip: 1700,
  });

  const noBase = comparePageSizes(head, null);
  assert.equal(noBase.baseAvailable, false);
  assert.equal(noBase.routes["/en"].status, "baseline unavailable");
  assert.equal(noBase.routes["/en"].raw.base, null);
  assert.equal(noBase.routes["/en"].raw.delta, null);
  assert.equal(noBase.routes["/en"].raw.head, 5000);
  assert.equal(noBase.site.raw.delta, null);
  assert.equal(noBase.chunks[0].status, "baseline unavailable");

  const markdown = renderSizeMarkdown(noBase);
  assert.match(markdown, /Baseline unavailable/);
  assert.match(markdown, /n\/a/);
  assert.match(markdown, /5\.0 KiB|4\.9 KiB/);
  assert.match(markdown, /baseline unavailable/);

  const invalidBase = comparePageSizes(head, {});
  assert.equal(invalidBase.baseAvailable, false);
  assert.equal(invalidBase.baseError, "invalid base page-sizes document");

  const shrunk = comparePageSizes(
    head,
    sampleSizeDoc({ commit: "b", routeTotal: 6000, routeGzip: 2800, chunkRaw: 5000, chunkGzip: 2100 })
  );
  assert.equal(shrunk.routes["/en"].status, "smaller");
  assert.ok(shrunk.routes["/en"].raw.delta < 0);

  const temp = makeTempDirViaTest();
  const headPath = join(temp, "head.json");
  const outPath = join(temp, "out.json");
  const markdownPath = join(temp, "out.md");
  const basePath = join(temp, "missing-base.json");
  writeFileSync(headPath, JSON.stringify(head), "utf8");
  const cli = spawnSync(
    process.execPath,
    [
      resolve(SCRIPT_DIR, "compare-page-sizes.mjs"),
      "--head",
      headPath,
      "--base",
      basePath,
      "--out",
      outPath,
      "--markdown",
      markdownPath,
    ],
    { encoding: "utf8" }
  );
  assert.equal(cli.status, 0, cli.stderr);
  const written = JSON.parse(readFileSync(outPath, "utf8"));
  assert.equal(written.baseAvailable, false);
  assert.match(readFileSync(markdownPath, "utf8"), /Baseline unavailable/);
  rmSync(temp, { recursive: true, force: true });
});

test("compare-page-sizes writes only JSON to stdout when --out is omitted", (t) => {
  const temp = makeTempDir(t, "planetlogi-compare-stdout-");
  const headPath = join(temp, "head.json");
  const head = sampleSizeDoc({
    commit: "head444",
    routeTotal: 5000,
    routeGzip: 2200,
    chunkRaw: 4000,
    chunkGzip: 1700,
  });
  writeFileSync(headPath, JSON.stringify(head), "utf8");
  const cli = spawnSync(
    process.execPath,
    [resolve(SCRIPT_DIR, "compare-page-sizes.mjs"), "--head", headPath],
    { encoding: "utf8" }
  );
  assert.equal(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.baseAvailable, false);
  assert.equal(parsed.headCommit, "head444");
  assert.match(cli.stderr, /Compared page sizes/);
});

let tempCounter = 0;
function makeTempDirViaTest() {
  const dir = mkdtempSync(join(tmpdir(), `planetlogi-compare-cli-${tempCounter}-`));
  tempCounter += 1;
  return dir;
}

function sampleCompare() {
  return {
    schemaVersion: 1,
    headCommit: `head"><img src=x onerror=alert(1)>`,
    baseCommit: "base-<script>alert('base')</script>",
    baseAvailable: true,
    generatedAt: "2026-01-15T00:00:00.000Z",
    shots: [
      {
        id: `change"><script>alert("xss")</script>`,
        route: `/en"><svg onload=alert(1)>`,
        locale: "en",
        viewport: { name: "desktop", width: 1440, height: 900 },
        status: "changed",
        diffPercent: 1.2345,
        changedPixels: 1234,
        totalPixels: 100000,
        sizeMismatch: false,
        withinNoiseFloor: false,
        baseImage: "base/changed.png",
        headImage: "head/changed.png",
        diffImage: "diff/changed.png",
        baseDimensions: { width: 1440, height: 900 },
        headDimensions: { width: 1440, height: 900 },
      },
      {
        id: "same-mobile",
        route: "/id",
        viewport: { name: "mobile", width: 375, height: 812 },
        status: "unchanged",
        diffPercent: 0,
        changedPixels: 0,
        totalPixels: 304500,
        sizeMismatch: false,
        withinNoiseFloor: true,
        baseImage: "base/same-mobile.png",
        headImage: "head/same-mobile.png",
        diffImage: "diff/same-mobile.png",
        baseDimensions: { width: 375, height: 812 },
        headDimensions: { width: 375, height: 812 },
      },
      {
        id: "new-tablet",
        route: "/en/login",
        viewport: { name: "tablet", width: 768, height: 1024 },
        status: "added",
        diffPercent: null,
        changedPixels: null,
        totalPixels: null,
        baseImage: null,
        headImage: "head/new-tablet.png",
        diffImage: null,
        baseDimensions: null,
        headDimensions: { width: 768, height: 1024 },
      },
      {
        id: "gone-desktop",
        route: "/en/landing",
        viewport: { name: "desktop", width: 1440, height: 900 },
        status: "removed",
        diffPercent: null,
        baseImage: "base/gone-desktop.png",
        headImage: null,
        diffImage: null,
        baseDimensions: { width: 1440, height: 900 },
        headDimensions: null,
      },
    ],
    summary: { total: 4, changed: 1, unchanged: 1, added: 1, removed: 1 },
  };
}

test("escapeHtml escapes all unsafe markup characters", () => {
  assert.equal(
    escapeHtml(`<script attr="x">'&</script>`),
    "&lt;script attr=&quot;x&quot;&gt;&#39;&amp;&lt;/script&gt;"
  );
});

test("renderGalleryHtml includes safe escaped summary, filters, and diff cards", () => {
  const compare = sampleCompare();
  const html = renderGalleryHtml(compare, {
    runUrl: "https://github.com/example/planetlogi/actions/runs/123",
  });

  assert.match(html, /data-filter="all"/);
  assert.match(html, /data-filter="changed"/);
  assert.match(html, /data-filter="added"/);
  assert.match(html, /data-filter="unchanged"/);
  assert.match(html, /data-status="changed"/);
  assert.match(html, /data-status="unchanged"/);
  assert.match(html, /data-status="added"/);
  assert.match(html, /data-status="removed"/);
  assert.match(html, /applyFilter/);
  assert.match(html, /is-hidden/);

  assert.match(html, /<span class="summary-count">1<\/span>\s*<span class="summary-label">changed<\/span>/);
  assert.match(html, /<span class="summary-count">1<\/span>\s*<span class="summary-label">unchanged<\/span>/);
  assert.match(html, /<span class="summary-count">1<\/span>\s*<span class="summary-label">added<\/span>/);
  assert.match(html, /<span class="summary-count">1<\/span>\s*<span class="summary-label">removed<\/span>/);

  assert.match(html, /1\.23%/);
  assert.match(html, /0\.00%/);
  assert.match(html, /src="base\/changed\.png"/);
  assert.match(html, /src="head\/changed\.png"/);
  assert.match(html, /src="diff\/changed\.png"/);
  assert.match(html, /1440×900/);
  assert.match(html, /Baseline unavailable/);
  assert.match(html, /planetlogi-preview-screenshots/);

  assert.equal(html.includes("<script>alert(\"xss\")</script>"), false);
  assert.equal(html.includes("<img src=x onerror=alert(1)>"), false);
  assert.equal(html.includes("<svg onload=alert(1)>"), false);
  assert.equal(html.includes("<script>alert('base')</script>"), false);
  assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
});

test("renderShotsMarkdown lists every shot with viewport, status, and diff", () => {
  const compare = sampleCompare();
  const markdown = renderShotsMarkdown(compare, {
    runUrl: "https://github.com/example/planetlogi/actions/runs/123",
  });

  assert.match(markdown, /## Preview Screenshots & Diff/);
  assert.match(markdown, /\*\*4 shots\*\*/);
  assert.match(markdown, /1 changed · 1 unchanged · 1 added · 1 removed/);
  assert.match(markdown, /desktop \(1440×900\)/);
  assert.match(markdown, /mobile \(375×812\)/);
  assert.match(markdown, /tablet \(768×1024\)/);
  assert.match(markdown, /\*\*changed\*\*/);
  assert.match(markdown, /\*\*unchanged\*\*/);
  assert.match(markdown, /\*\*added\*\*/);
  assert.match(markdown, /\*\*removed\*\*/);
  assert.match(markdown, /1\.23%/);
  assert.match(markdown, /0\.00%/);
  assert.match(markdown, /`base\/changed\.png`/);
  assert.match(markdown, /`diff\/changed\.png`/);
  assert.match(markdown, /actions\/runs\/123/);
  assert.equal(markdown.includes("[base]("), false);
  assert.equal(markdown.includes("(base/"), false);
  assert.equal(markdown.includes("<script>"), false);
  assert.match(markdown, /&lt;script&gt;/);
});

test("renderShotsMarkdown uses code filenames and escapes runUrl parentheses", () => {
  const markdown = renderShotsMarkdown(sampleCompare(), {
    runUrl: "https://example.test/run/(1)",
  });

  assert.equal(/\]\((?:base|head|diff)\//.test(markdown), false);
  assert.equal(markdown.includes("(base/"), false);
  assert.match(markdown, /`base\/changed\.png`/);
  assert.match(markdown, /`head\/changed\.png`/);
  assert.match(markdown, /`diff\/changed\.png`/);
  assert.match(markdown, /https:\/\/example\.test\/run\/%281%29/);
  assert.equal(markdown.includes("(https://example.test/run/(1))"), false);
});

test("buildShotGallery writes index.html and shots-comment.md", (t) => {
  const outDir = makeTempDir(t, "planetlogi-gallery-");
  const compare = sampleCompare();
  const result = buildShotGallery(compare, { outDir, runUrl: "https://example.test/run/1" });

  assert.equal(result.summary.total, 4);
  assert.equal(result.summary.changed, 1);
  assert.equal(result.summary.unchanged, 1);
  assert.equal(result.summary.added, 1);
  assert.equal(result.summary.removed, 1);
  assert.ok(existsSync(join(outDir, "index.html")));
  assert.ok(existsSync(join(outDir, "shots-comment.md")));
  assert.match(readFileSync(join(outDir, "index.html"), "utf8"), /PlanetLogi Preview Screenshots/);
  assert.match(readFileSync(join(outDir, "shots-comment.md"), "utf8"), /## Preview Screenshots & Diff/);
});

test("build-shot-gallery marks baseline-unavailable gallery cleanly", () => {
  const compare = {
    headCommit: "head-only",
    baseAvailable: false,
    baseNote: "base dist not provided",
    shots: [
      {
        id: "en-landing-desktop",
        route: "/en",
        viewport: { name: "desktop", width: 1440, height: 900 },
        status: "added",
        diffPercent: null,
        baseImage: null,
        headImage: "head/en-landing-desktop.png",
        diffImage: null,
        baseDimensions: null,
        headDimensions: { width: 1440, height: 900 },
      },
    ],
  };
  const html = renderGalleryHtml(compare);
  assert.match(html, /Baseline screenshots are unavailable/);
  assert.match(html, /base dist not provided/);
  assert.match(html, /data-status="added"/);
  assert.match(html, /src="head\/en-landing-desktop\.png"/);

  const markdown = renderShotsMarkdown(compare);
  assert.match(markdown, /Baseline unavailable/);
  assert.match(markdown, /\*\*added\*\*/);
  assert.match(markdown, /1 added/);
});

function makeZeroDoc({ commit, routeTotal, chunkRaw, chunkGzip }) {
  const route = {
    url: "/",
    htmlFile: "index.html",
    raw: { html: 0, js: routeTotal, css: 0, assets: 0, total: routeTotal },
    gzip: { html: 0, js: chunkGzip, css: 0, assets: 0, total: chunkGzip },
  };
  return {
    schemaVersion: 1,
    commit,
    routes: { "/": route },
    site: {
      fileCount: 1,
      raw: { html: 0, js: routeTotal, css: 0, assets: 0, total: routeTotal },
      gzip: { html: 0, js: chunkGzip, css: 0, assets: 0, total: chunkGzip },
      topChunks: [
        { path: "assets/app.js", type: "js", raw: chunkRaw, gzip: chunkGzip },
      ],
    },
  };
}

test("compare-page-sizes handles zero-byte route and chunk deltas", () => {
  const zero = comparePageSizes(
    makeZeroDoc({ commit: "zero", routeTotal: 0, chunkRaw: 0, chunkGzip: 0 }),
    makeZeroDoc({ commit: "zero", routeTotal: 0, chunkRaw: 0, chunkGzip: 0 })
  );
  assert.equal(zero.routes["/"].status, "unchanged");
  assert.equal(zero.routes["/"].raw.delta, 0);
  assert.equal(zero.routes["/"].raw.percent, 0);
  assert.equal(zero.routes["/"].gzip.delta, 0);
  assert.equal(zero.site.raw.delta, 0);
  assert.equal(zero.chunks[0].status, "unchanged");
  assert.equal(zero.chunks[0].raw.delta, 0);
  assert.equal(formatDelta(zero.routes["/"].raw.delta), "0 B");
  const zeroMarkdown = renderSizeMarkdown(zero);
  assert.match(zeroMarkdown, /\| 0 B \| 0 B \| 0 B \| 0\.0% \|/);

  const created = comparePageSizes(
    makeZeroDoc({ commit: "created", routeTotal: 100, chunkRaw: 100, chunkGzip: 80 }),
    makeZeroDoc({ commit: "zero", routeTotal: 0, chunkRaw: 0, chunkGzip: 0 })
  );
  assert.equal(created.routes["/"].status, "new");
  assert.equal(created.routes["/"].raw.delta, 100);
  assert.equal(created.routes["/"].raw.percent, null);
  const createdMarkdown = renderSizeMarkdown(created);
  assert.match(createdMarkdown, /\+100 B/);
  assert.match(createdMarkdown, /\| new \|/);
});

test("escapeMarkdown neutralizes table, code, HTML, and link syntax", () => {
  assert.equal(
    escapeMarkdown("a|b`c<script>[link]"),
    "a\\|b\\`c&lt;script&gt;\\[link\\]"
  );
  assert.equal(escapeMarkdown("line1\nline2\r\nline3"), "line1 line2 line3");

  const compare = {
    baseAvailable: true,
    headCommit: "head|`<script>alert(1)</script>[x]",
    baseCommit: "base|`[link](javascript:alert(1))<b>",
    routes: {
      "/en|route`<img>[x]": {
        status: "unchanged",
        raw: { base: 0, head: 0, delta: 0, percent: 0 },
        gzip: { base: 0, head: 0, delta: 0, percent: 0 },
      },
    },
    site: {
      status: "unchanged",
      raw: { base: 0, head: 0, delta: 0, percent: 0 },
      gzip: { base: 0, head: 0, delta: 0, percent: 0 },
    },
    chunks: [
      {
        path: "assets/app`<script>[x].js",
        type: "js",
        raw: { base: 0, head: 0, delta: 0, percent: 0 },
        gzip: { base: 0, head: 0, delta: 0, percent: 0 },
        status: "unchanged",
      },
    ],
  };
  const markdown = renderSizeMarkdown(compare);
  assert.match(markdown, /head\\\|\\`&lt;script&gt;alert\(1\)&lt;\/script&gt;\\\[x\\\]/);
  assert.match(markdown, /base\\\|\\`\\\[link\\\]\(javascript:alert\(1\)\)&lt;b&gt;/);
  assert.ok(markdown.includes("`/en\\|route\\`&lt;img&gt;\\[x\\]`"));
  assert.match(markdown, /assets\/app\\`&lt;script&gt;\\\[x\\\]\.js/);
  assert.equal(markdown.includes("<script>"), false);
  assert.equal(markdown.includes("[link](javascript:alert(1))"), false);
});

test("compare-page-sizes matches base chunks indexed beyond top 10", () => {
  const baseChunks = Array.from({ length: 11 }, (_, index) => ({
    path: `assets/chunk-${index + 1}.js`,
    type: "js",
    raw: 1000 - index * 10,
    gzip: 500 - index * 5,
  }));
  const headChunks = baseChunks.slice(0, 10).map((chunk) => ({ ...chunk }));
  headChunks[9] = {
    ...baseChunks[10],
    raw: baseChunks[10].raw + 250,
    gzip: baseChunks[10].gzip + 100,
  };
  const makeDoc = (commit, chunks) => ({
    schemaVersion: 1,
    commit,
    routes: {},
    site: {
      fileCount: chunks.length,
      raw: { html: 0, js: 0, css: 0, assets: 0, total: 0 },
      gzip: { html: 0, js: 0, css: 0, assets: 0, total: 0 },
      allChunks: chunks,
      topChunks: chunks.slice(0, 10),
    },
  });
  const compared = comparePageSizes(makeDoc("head", headChunks), makeDoc("base", baseChunks));
  const promoted = compared.chunks.find((chunk) => chunk.path === "assets/chunk-11.js");
  assert.ok(promoted);
  assert.equal(promoted.raw.base, baseChunks[10].raw);
  assert.equal(promoted.raw.delta, 250);
  assert.equal(promoted.status, "larger");
});

test("gallery rejects unsafe run URLs and image paths in HTML and Markdown", () => {
  const compare = {
    headCommit: "head-safe",
    baseCommit: "base-safe",
    baseAvailable: true,
    shots: [
      {
        id: "unsafe-shot",
        route: "/en",
        viewport: { name: "desktop", width: 1440, height: 900 },
        status: "changed",
        diffPercent: 1,
        baseImage: "javascript:alert(1)",
        headImage: "data:image/png;base64,AAAA",
        diffImage: "../escape.png",
        baseDimensions: { width: 1440, height: 900 },
        headDimensions: { width: 1440, height: 900 },
        sizeMismatch: true,
        unionWidth: 1440,
        unionHeight: 901,
      },
    ],
    summary: { total: 1, changed: 1, unchanged: 0, added: 0, removed: 0, error: 0 },
  };
  const html = renderGalleryHtml(compare, { runUrl: "javascript:alert(1)//" });
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes("data:image"), false);
  assert.equal(html.includes("../escape.png"), false);
  assert.equal(html.includes("<img src=\"javascript"), false);
  assert.match(html, /Baseline unavailable/);
  assert.match(html, /Artifact: <code>planetlogi-preview-screenshots<\/code>/);
  assert.match(html, /1440×901 union canvas/);
  assert.match(html, /data-status="changed"/);
  assert.match(html, /data-filter="removed"/);
  assert.equal(html.includes('data-filter="error"'), false);

  const markdown = renderShotsMarkdown(compare, { runUrl: "data:text/html,alert(1)" });
  assert.equal(markdown.includes("javascript:"), false);
  assert.equal(markdown.includes("data:text/html"), false);
  assert.equal(markdown.includes("../escape.png"), false);
  assert.equal(markdown.includes("[base]("), false);
  assert.equal(markdown.includes("[head]("), false);
  assert.equal(markdown.includes("[diff]("), false);

  const errorHtml = renderGalleryHtml({
    headCommit: "h",
    shots: [{ id: "err", route: "/", status: "error", viewport: { width: 1, height: 1 } }],
  });
  assert.match(errorHtml, /data-filter="error"/);
});

test("measure-page-sizes rejects traversal references and symlinks escaping dist", (t) => {
  const parent = makeTempDir(t, "planetlogi-measure-traversal-");
  const dist = join(parent, "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(parent, "outside.js"), "console.log('outside secret');", "utf8");
  writeFileSync(
    join(dist, "index.html"),
    `<!doctype html><html><head>
      <script src="/../outside.js"></script>
      <script src="/assets/../../outside.js"></script>
      <script src="/leak.js"></script>
      <script src="/assets/inside.js"></script>
    </head></html>`,
    "utf8"
  );
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "assets/inside.js"), "console.log('inside');", "utf8");
  symlinkSync(join(parent, "outside.js"), join(dist, "leak.js"));

  const measured = measurePageSizes(dist, { commit: "c" });
  assert.deepEqual(measured.routes["/"].files.js, ["assets/inside.js"]);
  assert.equal(measured.routes["/"].raw.js, Buffer.byteLength("console.log('inside');"));
  assert.equal(measured.site.raw.js, Buffer.byteLength("console.log('inside');"));
});

test("measure-page-sizes strips descriptors from single-candidate srcset", (t) => {
  const dist = makeTempDir(t, "planetlogi-srcset-");
  const indexHtml = `<!doctype html><html><body>
    <img src="/assets/fallback.png" srcset="/assets/hero.png 1x" poster="/assets/poster.png">
  </body></html>`;
  writeFiles(dist, {
    "index.html": indexHtml,
    "assets/fallback.png": "fallback",
    "assets/hero.png": "hero",
    "assets/poster.png": "poster",
  });

  assert.deepEqual(extractReferencedAssets(dist, "index.html", indexHtml), [
    "assets/fallback.png",
    "assets/hero.png",
    "assets/poster.png",
  ]);
  const measured = measurePageSizes(dist, { commit: "srcset" });
  assert.deepEqual(measured.routes["/"].files.assets, [
    "assets/fallback.png",
    "assets/hero.png",
    "assets/poster.png",
  ]);
});

test("startStaticServer blocks traversal, supports HEAD, and rejects unsupported methods", async (t) => {
  const parent = makeTempDir(t, "planetlogi-server-");
  const dist = join(parent, "dist");
  mkdirSync(dist, { recursive: true });
  const indexHtml = "<!doctype html><html><body>planetlogi</body></html>";
  writeFileSync(join(dist, "index.html"), indexHtml, "utf8");
  writeFileSync(join(parent, "secret.txt"), "top secret", "utf8");
  symlinkSync(join(parent, "secret.txt"), join(dist, "leak.txt"));

  const srv = await startStaticServer(dist);
  const request = (path, method = "GET") =>
    new Promise((resolveRequest, rejectRequest) => {
      const req = http.request(
        { host: "127.0.0.1", port: srv.port, path, method },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolveRequest({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks).toString("utf8"),
            })
          );
        }
      );
      req.on("error", rejectRequest);
      req.end();
    });

  try {
    const traversal = await request("/../secret.txt");
    assert.equal(traversal.status, 403);
    assert.equal(traversal.body.includes("top secret"), false);

    const bareTraversal = await request("/..");
    assert.equal(bareTraversal.status, 403);

    const encodedTraversal = await request("/%2e%2e/secret.txt");
    assert.equal(encodedTraversal.status, 403);

    const symlinkEscape = await request("/leak.txt");
    assert.equal(symlinkEscape.status, 404);
    assert.equal(symlinkEscape.body.includes("top secret"), false);

    const fallback = await request("/en/unknown-route");
    assert.equal(fallback.status, 200);
    assert.equal(fallback.body, indexHtml);

    const head = await request("/", "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, "");
    assert.equal(Number(head.headers["content-length"]), Buffer.byteLength(indexHtml));

    const post = await request("/", "POST");
    assert.equal(post.status, 405);
  } finally {
    await srv.close();
  }
});

test("sanitizeGalleryUrl accepts clean https URLs and rejects unsafe schemes or credentials", () => {
  assert.equal(
    sanitizeGalleryUrl("https://shots-pr-42.example.pages.dev/"),
    "https://shots-pr-42.example.pages.dev"
  );
  assert.equal(sanitizeGalleryUrl("http://shots.example.com"), null);
  assert.equal(sanitizeGalleryUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeGalleryUrl("https://user:pass@shots.example.com"), null);
  assert.equal(sanitizeGalleryUrl("https://shots.example.com/?x=1"), null);
  assert.equal(sanitizeGalleryUrl("https://shots.example.com/?"), null);
  assert.equal(sanitizeGalleryUrl("https://shots.example.com/#frag"), null);
  assert.equal(sanitizeGalleryUrl("https://shots.example.com/#"), null);
  assert.equal(sanitizeGalleryUrl("https://shots.example.com/path with space"), null);
  assert.equal(sanitizeGalleryUrl(""), null);
});

test("renderShotsMarkdown embeds inline before/after/diff images and gallery link when galleryUrl is provided", (t) => {
  const compare = {
    headCommit: "abc1234",
    baseCommit: "def5678",
    baseAvailable: true,
    shots: [
      {
        id: "en-daily-orbit-desktop",
        route: "/en/daily-orbit",
        viewport: { name: "desktop", width: 1440, height: 900 },
        status: "changed",
        diffPercent: 2.5,
        changedPixels: 1200,
        sizeMismatch: false,
        baseDimensions: { width: 1440, height: 900 },
        headDimensions: { width: 1440, height: 900 },
        baseImage: "base/en-daily-orbit-desktop.png",
        headImage: "head/en-daily-orbit-desktop.png",
        diffImage: "diff/en-daily-orbit-desktop.png",
      },
      {
        id: "en-landing-mobile",
        route: "/en",
        viewport: { name: "mobile", width: 375, height: 812 },
        status: "unchanged",
        diffPercent: 0,
        changedPixels: 0,
        sizeMismatch: false,
        baseDimensions: { width: 375, height: 812 },
        headDimensions: { width: 375, height: 812 },
        baseImage: "base/en-landing-mobile.png",
        headImage: "head/en-landing-mobile.png",
        diffImage: "diff/en-landing-mobile.png",
      },
      {
        id: "unsafe-path",
        route: "/en/bad",
        viewport: { name: "mobile", width: 375, height: 812 },
        status: "added",
        diffPercent: null,
        changedPixels: null,
        baseImage: "../secret.png",
        headImage: "head/ok-mobile.png",
        diffImage: null,
      },
    ],
  };

  const md = renderShotsMarkdown(compare, {
    galleryUrl: "https://shots-pr-99.example.pages.dev/",
    runUrl: "https://github.com/org/repo/actions/runs/123",
  });

  assert.match(md, /\[View all screenshots \(interactive gallery\)\]\(https:\/\/shots-pr-99\.example\.pages\.dev\/\)/);
  assert.match(md, /<details open>\n<summary><b>Changed from base<\/b> \(2\)<\/summary>/);
  assert.match(md, /src="https:\/\/shots-pr-99\.example\.pages\.dev\/base\/en-daily-orbit-desktop\.png" width="280"/);
  assert.match(md, /src="https:\/\/shots-pr-99\.example\.pages\.dev\/head\/en-daily-orbit-desktop\.png" width="280"/);
  assert.match(md, /src="https:\/\/shots-pr-99\.example\.pages\.dev\/diff\/en-daily-orbit-desktop\.png" width="280"/);
  assert.match(md, /<details>\n<summary><b>All screenshots<\/b> \(3\)<\/summary>/);
  assert.match(md, /src="https:\/\/shots-pr-99\.example\.pages\.dev\/head\/en-landing-mobile\.png" width="180"/);
  assert.doesNotMatch(md, /secret\.png/);

  const outDir = makeTempDir(t, "planetlogi-mdonly-");
  writeFileSync(join(outDir, "index.html"), "KEEP", "utf8");
  buildShotGallery(compare, {
    outDir,
    markdownOnly: true,
    galleryUrl: "https://shots-pr-99.example.pages.dev",
  });
  assert.equal(readFileSync(join(outDir, "index.html"), "utf8"), "KEEP");
  assert.match(
    readFileSync(join(outDir, "shots-comment.md"), "utf8"),
    /View all screenshots/
  );
});

test("movie captures hold the challenge through gestures and settle independently of refresh timing", async () => {
  const callbacks = [];
  const window = { requestAnimationFrame: (fn) => callbacks.push(fn) };
  const dialog = { textContent: "" };
  const document = { querySelector: () => dialog };
  // Playwright serializes the init script into a fresh page.
  runInNewContext(`(${MOVIE_SHOTS[0].init})()`, { window, document });
  let time = 0;
  function refresh(delay) {
    const times = [];
    window.requestAnimationFrame((t) => times.push(t));
    window.requestAnimationFrame((t) => times.push(t));
    time += delay;
    for (const fn of callbacks.splice(0)) fn(time);
    assert.equal(times[0], times[1]);
    return times[0];
  }

  const start = refresh(16);
  const turn = refresh(300);
  assert.equal(turn - start, 100);
  dialog.textContent = "Giliranmu!";
  assert.equal(refresh(20), turn);
  dialog.textContent = "";
  assert.equal(refresh(900), turn);
  const settled = window.advanceMovie(60);
  let end;
  for (let i = 0; i < 60; i++) end = refresh(i + 1);
  await settled;
  assert.equal(end - turn, 6000);
  assert.equal(refresh(300), end);
});
