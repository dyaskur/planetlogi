#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ADMIN_REDIRECT_ROUTES } from "../../apps/web/scripts/admin-redirect-worker.mjs";
import { validateHttpsOrigin } from "./validate-admin-deploy.mjs";

export function stripHtmlComments(html) {
  return String(html).replace(/<!--[\s\S]*?-->/g, "");
}

export function parseHtmlAttributes(source) {
  const attrs = {};
  const attrRe = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRe.exec(String(source))) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    if (!(name in attrs)) attrs[name] = value;
  }
  return attrs;
}

export function extractHtmlTags(html, tagName) {
  const clean = stripHtmlComments(html);
  const tagRe = new RegExp(`<${tagName}\\b([^>]*)>`, "gi");
  const tags = [];
  let match;
  while ((match = tagRe.exec(clean)) !== null) {
    tags.push(parseHtmlAttributes(match[1]));
  }
  return tags;
}

export function extractHeadContent(html) {
  const clean = stripHtmlComments(html);
  const match = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(clean);
  return match ? match[1] : "";
}

function hasRelToken(attrs, token) {
  return String(attrs.rel || "")
    .toLowerCase()
    .split(/\s+/)
    .includes(token);
}

export function isManifestObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function hasManifestLinkInHead(html) {
  const head = extractHeadContent(html);
  return extractHtmlTags(head, "link").some(
    (attrs) => hasRelToken(attrs, "manifest") && String(attrs.href || "").trim() === "/manifest.webmanifest"
  );
}

export function hasThemeColorMeta(html) {
  return extractHtmlTags(html, "meta").some((attrs) => String(attrs.name || "").toLowerCase() === "theme-color");
}

export function hasRobotsNoindex(html) {
  return extractHtmlTags(html, "meta").some(
    (attrs) => String(attrs.name || "").toLowerCase() === "robots" && /\bnoindex\b/i.test(String(attrs.content || ""))
  );
}

export function hasCanonicalLink(html) {
  return extractHtmlTags(html, "link").some(
    (attrs) => hasRelToken(attrs, "canonical") && /^https?:\/\//i.test(String(attrs.href || ""))
  );
}

export function hasHreflangSet(html) {
  const langs = new Set(
    extractHtmlTags(html, "link")
      .map((attrs) => String(attrs.hreflang || "").toLowerCase())
      .filter(Boolean)
  );
  return langs.has("en") && langs.has("id") && langs.has("x-default");
}

export function getHtmlLang(html) {
  const root = extractHtmlTags(html, "html")[0];
  return String(root?.lang || "").toLowerCase();
}

function describeJsonValue(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export async function main() {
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
    let manifest;
    let parsed = false;
    try {
      manifest = JSON.parse(manifestRaw);
      parsed = true;
    } catch (err) {
      record("manifest.webmanifest parses as JSON", false, String(err));
    }
    if (parsed) {
      const manifestIsObject = isManifestObject(manifest);
      record(
        "manifest.webmanifest is a JSON object",
        manifestIsObject,
        `got ${describeJsonValue(manifest)}`
      );
      if (manifestIsObject) {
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
  }
  record("icon icons/planetlogi-icon.svg exists", existsSync(filePath("icons/planetlogi-icon.svg")));
  record(
    "icon icons/apple-touch-icon.png exists",
    existsSync(filePath("icons/apple-touch-icon.png")) && statSync(filePath("icons/apple-touch-icon.png")).size > 0
  );

  // 2. Root app shell + offline fallback shell + manifest wiring.
  const indexHtml = readRequired("index.html");
  if (indexHtml) {
    const cleanIndex = stripHtmlComments(indexHtml);
    record("index.html links manifest.webmanifest", hasManifestLinkInHead(indexHtml));
    record("index.html has theme-color", hasThemeColorMeta(indexHtml));
    record("index.html has app root", /<div id=["']root["']><\/div>/i.test(cleanIndex));
    record("index.html registers service worker", /registerSW|serviceWorker/i.test(cleanIndex));
    record("index.html is not noindex", !hasRobotsNoindex(indexHtml));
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
    record(
      "sw.js excludes retired AdminCmsPage and AdminSchoolsOnboarding modules",
      !/AdminCmsPage|AdminSchoolsOnboarding/.test(swJs),
      "retired admin CMS modules must not appear in sw.js precache"
    );
    record(
      "sw.js excludes _worker.js and _routes.json",
      !/_worker\.js|_routes\.json/.test(swJs),
      "Cloudflare Pages worker artifacts must not appear in sw.js precache"
    );
  }

  // 3b. Ensure legacy static _redirects is never emitted; verify _worker.js + _routes.json when VITE_ADMIN_URL is set.
  record(
    "dist/_redirects is absent (edge redirects use _worker.js)",
    !existsSync(filePath("_redirects")),
    "static _redirects forwards query strings on Cloudflare Pages and must not be emitted"
  );

  const rawAdminUrl = process.env.VITE_ADMIN_URL ?? "";
  if (rawAdminUrl !== "") {
    let normalizedAdmin = "";
    try {
      normalizedAdmin = validateHttpsOrigin(rawAdminUrl, "VITE_ADMIN_URL");
      record("VITE_ADMIN_URL is a valid HTTPS origin", true);
    } catch (err) {
      record("VITE_ADMIN_URL is a valid HTTPS origin", false, err instanceof Error ? err.message : String(err));
    }

    const routesRaw = readRequired("_routes.json");
    if (routesRaw) {
      try {
        const parsedRoutes = JSON.parse(routesRaw);
        const matchesExpected =
          parsedRoutes?.version === ADMIN_REDIRECT_ROUTES.version &&
          Array.isArray(parsedRoutes?.include) &&
          parsedRoutes.include.length === ADMIN_REDIRECT_ROUTES.include.length &&
          parsedRoutes.include.every((item, idx) => item === ADMIN_REDIRECT_ROUTES.include[idx]) &&
          Array.isArray(parsedRoutes?.exclude) &&
          parsedRoutes.exclude.length === 0;
        record(
          "_routes.json scopes _worker.js to exact and nested EN/ID /admin routes",
          matchesExpected,
          `got ${routesRaw.trim()}`
        );
      } catch (err) {
        record("_routes.json parses as JSON", false, String(err));
      }
    }

    const workerSource = readRequired("_worker.js");
    if (workerSource && normalizedAdmin) {
      try {
        const workerHref = `${pathToFileURL(filePath("_worker.js")).href}?v=${Date.now()}`;
        const workerMod = await import(workerHref);
        const worker = workerMod?.default;
        const assetUrls = [];
        const env = {
          ASSETS: {
            async fetch(req) {
              assetUrls.push(req.url);
              return new Response("asset-ok", { status: 200 });
            },
          },
        };
        for (const [path, locale] of [
          ["/en/admin?review=round1&token=secret", "en"],
          ["/en/admin/schools?review=round1&token=secret", "en"],
          ["/id/admin?review=round1&token=secret", "id"],
          ["/id/admin/schools?review=round1&token=secret", "id"],
        ]) {
          const res = await worker.fetch(new Request(`https://planetlogi.example${path}`), env);
          record(
            `_worker.js redirects ${path.split("?")[0]} without query/fragment`,
            res.status === 302 && res.headers.get("location") === `${normalizedAdmin}/${locale}#`,
            `status=${res.status} location=${res.headers.get("location")}`
          );
        }
        const headRes = await worker.fetch(
          new Request("https://planetlogi.example/en/admin?x=1", { method: "HEAD" }),
          env
        );
        record(
          "_worker.js supports HEAD redirect",
          headRes.status === 302 && headRes.headers.get("location") === `${normalizedAdmin}/en#`,
          `status=${headRes.status} location=${headRes.headers.get("location")}`
        );
        const postRes = await worker.fetch(
          new Request("https://planetlogi.example/en/admin?x=1", { method: "POST" }),
          env
        );
        record(
          "_worker.js rejects POST with 405",
          postRes.status === 405,
          `status=${postRes.status}`
        );
        const nonAdminRes = await worker.fetch(
          new Request("https://planetlogi.example/en/administrator"),
          env
        );
        const selfOriginRes = await worker.fetch(
          new Request(`${normalizedAdmin}/en/admin`),
          env
        );
        record(
          "_worker.js passes non-admin and self-origin requests to ASSETS",
          nonAdminRes.status === 200 && selfOriginRes.status === 200 && assetUrls.length === 2,
          `statuses=${nonAdminRes.status},${selfOriginRes.status} assetCalls=${assetUrls.length}`
        );
      } catch (err) {
        record("_worker.js executes cleanly", false, err instanceof Error ? err.message : String(err));
      }
    }
  }

  // 4. Prerendered localized marketing HTML is crawlable and never accidentally noindex.
  for (const locale of ["en", "id"]) {
    for (const relative of [`${locale}.html`, `${locale}/landing.html`]) {
      const html = readRequired(relative);
      if (!html) continue;
      const cleanHtml = stripHtmlComments(html);
      record(`${relative} has lang="${locale}"`, getHtmlLang(html) === locale);
      record(`${relative} has canonical URL`, hasCanonicalLink(html));
      record(`${relative} has en/id/x-default hreflang`, hasHreflangSet(html));
      record(`${relative} has h1`, /<h1\b/i.test(cleanHtml));
      record(`${relative} is not noindex`, !hasRobotsNoindex(html));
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
}

const isDirectRun =
  scriptEntryIsThisFile();

function scriptEntryIsThisFile() {
  const entry = process.argv[1];
  if (!entry) return false;
  return pathToFileURL(resolve(entry)).href === import.meta.url;
}

if (isDirectRun) {
  await main();
}
