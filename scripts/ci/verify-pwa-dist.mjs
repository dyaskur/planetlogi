#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..", "..");
const distDir = resolve(process.argv[2] || join(repoRoot, "apps", "web", "dist"));

const errors = [];
const checks = [];

function record(label, passed, detail = "") {
  checks.push({ label, passed });
  if (!passed) {
    errors.push(detail ? `${label}: ${detail}` : label);
  }
}

function filePath(relative) {
  return join(distDir, relative);
}

function readRequired(relative) {
  const path = filePath(relative);
  if (!existsSync(path)) {
    record(`exists ${relative}`, false, `missing ${path}`);
    return null;
  }
  const stats = statSync(path);
  if (!stats.isFile() || stats.size === 0) {
    record(`exists ${relative}`, false, `${relative} is empty or not a file`);
    return null;
  }
  return readFileSync(path, "utf8");
}

record("dist directory exists", existsSync(distDir), `missing ${distDir}`);

// 1. PWA web manifest fields + installed icons actually present in dist/.
const manifestRaw = readRequired("manifest.webmanifest");
if (manifestRaw) {
  let manifest = null;
  try {
    manifest = JSON.parse(manifestRaw);
  } catch (err) {
    record("manifest.webmanifest parses as JSON", false, String(err));
  }
  if (manifest) {
    const requiredStrings = ["name", "short_name", "description", "start_url", "scope", "display", "theme_color", "background_color"];
    for (const field of requiredStrings) {
      record(
        `manifest.${field} present`,
        typeof manifest[field] === "string" && manifest[field].trim().length > 0,
        `got ${JSON.stringify(manifest[field])}`
      );
    }
    record("manifest.display is standalone", manifest.display === "standalone", `got ${manifest.display}`);
    record("manifest.start_url is /", manifest.start_url === "/", `got ${manifest.start_url}`);
    record("manifest.scope is /", manifest.scope === "/", `got ${manifest.scope}`);
    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    record("manifest.icons has at least two entries", icons.length >= 2, `got ${icons.length}`);
    let anyMaskable = false;
    for (const icon of icons) {
      const src = typeof icon?.src === "string" ? icon.src.replace(/^\/+/, "") : "";
      record(`manifest icon ${icon?.src || "<missing>"} declared`, Boolean(src) && typeof icon.type === "string" && typeof icon.sizes === "string");
      if (src) {
        record(`manifest icon file ${src} exists`, existsSync(filePath(src)) && statSync(filePath(src)).size > 0);
      }
      if (typeof icon?.purpose === "string" && icon.purpose.split(/\s+/).includes("maskable")) {
        anyMaskable = true;
      }
    }
    record("manifest has a maskable icon", anyMaskable);
    record("manifest name is PlanetLogi branded", /PlanetLogi/.test(manifest.name || "") && /PlanetLogi/.test(manifest.short_name || ""));
  }
}
record("icon icons/planetlogi-icon.svg exists", existsSync(filePath("icons/planetlogi-icon.svg")));
record(
  "icon icons/apple-touch-icon.png exists",
  existsSync(filePath("icons/apple-touch-icon.png")) && statSync(filePath("icons/apple-touch-icon.png")).size > 0
);

// 2. Root app shell + offline fallback shell + manifest wiring.
const indexHtml = readRequired("index.html");
if (indexHtml) {
  record("index.html links manifest.webmanifest", /<link[^>]+rel=["']manifest["'][^>]+href=["']\/manifest\.webmanifest["']/i.test(indexHtml) || /<link[^>]+href=["']\/manifest\.webmanifest["'][^>]+rel=["']manifest["']/i.test(indexHtml));
  record("index.html has theme-color", /<meta[^>]+name=["']theme-color["']/i.test(indexHtml));
  record("index.html has app root", /<div id=["']root["']><\/div>/i.test(indexHtml));
  record("index.html registers service worker", /registerSW|serviceWorker/i.test(indexHtml));
  record("index.html is not noindex", !/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(indexHtml));
}

// 3. Service worker emitted with precache + navigation fallback + localized landing denylist.
const swJs = readRequired("sw.js");
if (swJs) {
  record("sw.js contains Workbox/precache runtime", /precacheAndRoute|workbox/i.test(swJs));
  record("sw.js precaches root index.html shell", /["'](?:\.\/)?index\.html["']/.test(swJs));
  record("sw.js navigation fallback targets /index.html", /createHandlerBoundToURL\(["']\/index\.html["']\)/.test(swJs) || /directoryIndex:\s*["']index\.html["']/.test(swJs));
  record("sw.js uses NavigationRoute", /NavigationRoute/.test(swJs));
  record("sw.js denylist excludes /api/", swJs.includes("\\/api\\/") || swJs.includes("/api/"));
  record(
    "sw.js denylist excludes localized landing documents",
    swJs.includes("(?:en|id)") && swJs.includes("landing"),
    "expected localized landing navigateFallbackDenylist regex in sw.js"
  );
  record("sw.js has a Workbox runtime chunk or inlined precache manifest", /workbox-[A-Za-z0-9_-]+\.js|precacheAndRoute/.test(swJs));
}

// 4. Prerendered localized marketing HTML is crawlable and never accidentally noindex.
for (const locale of ["en", "id"]) {
  for (const relative of [`${locale}.html`, `${locale}/landing.html`]) {
    const html = readRequired(relative);
    if (!html) continue;
    record(`${relative} has lang="${locale}"`, new RegExp(`<html[^>]+lang=["']${locale}["']`, "i").test(html));
    record(`${relative} has canonical URL`, /<link[^>]+rel=["']canonical["'][^>]+href=["']https?:\/\//i.test(html));
    record(
      `${relative} has en/id/x-default hreflang`,
      /hreflang=["']en["']/i.test(html) && /hreflang=["']id["']/i.test(html) && /hreflang=["']x-default["']/i.test(html)
    );
    record(`${relative} has h1`, /<h1\b/i.test(html));
    record(`${relative} is not noindex`, !/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html));
  }
}

// 5. Cloudflare Pages static security headers if configured.
const headers = readRequired("_headers");
if (headers) {
  for (const required of [
    ["X-Content-Type-Options: nosniff", /X-Content-Type-Options:\s*nosniff/i],
    ["X-Frame-Options: DENY", /X-Frame-Options:\s*DENY/i],
    ["Referrer-Policy", /Referrer-Policy:\s*strict-origin-when-cross-origin/i],
    ["Permissions-Policy", /Permissions-Policy:/i],
    ["Strict-Transport-Security", /Strict-Transport-Security:\s*max-age=/i],
    ["CSP frame-ancestors 'none'", /Content-Security-Policy:.*frame-ancestors\s+'none'/i],
  ]) {
    record(`_headers ${required[0]}`, required[1].test(headers));
  }
}

const passed = checks.filter((check) => check.passed).length;
for (const check of checks) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.label}`);
}
if (errors.length > 0) {
  console.error(`\nPWA dist verification failed (${errors.length} issue(s)) for ${distDir}:`);
  for (const error of errors) {
    console.error(` - ${error}`);
  }
  process.exit(1);
}
console.log(`\nPWA dist verification passed: ${passed}/${checks.length} checks for ${distDir}`);
console.log("Note: full Lighthouse scoring and real-device installability still require a dedicated staging run.");
