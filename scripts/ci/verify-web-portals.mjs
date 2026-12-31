#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  PORTAL_FORBIDDEN_MODULE_PATTERNS,
  WEB_PORTALS,
  resolvePortalBuildConfig,
} from "../../apps/web/scripts/portal-build-config.mjs";
import { measurePageSizes } from "./measure-page-sizes.mjs";
import {
  getHtmlLang,
  hasCanonicalLink,
  hasHreflangSet,
  hasManifestLinkInHead,
  hasRobotsNoindex,
  hasThemeColorMeta,
  isManifestObject,
  stripHtmlComments,
} from "./verify-pwa-dist.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..", "..");
const webDir = resolve(repoRoot, "apps", "web");

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function extractGlobalHeadersBlock(headersText) {
  const lines = headersText.replace(/\r\n/g, "\n").split("\n");
  const collected = [];
  let inGlobal = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (/^\//.test(line)) {
      inGlobal = trimmed === "/*";
      continue;
    }
    if (inGlobal) {
      collected.push(line);
    }
  }
  return collected.join("\n");
}

function collectFilesRecursive(dir, baseDir = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(full, baseDir, out);
    } else if (entry.isFile()) {
      out.push(relative(baseDir, full).replaceAll("\\", "/"));
    }
  }
  return out;
}

export function verifyPortalDist(portal, distDir, options = {}) {
  const config = resolvePortalBuildConfig(portal);
  if (config.portal === "all") {
    throw new Error("verifyPortalDist expects a specific portal (public, student, parent, teacher)");
  }

  const errors = [];
  const checks = [];
  const record = (label, passed, detail = "") => {
    checks.push({ label, passed });
    if (!passed) {
      errors.push(detail ? `${label}: ${detail}` : label);
    }
  };
  const filePath = (rel) => join(distDir, rel);
  const readRequired = (rel) => {
    const path = filePath(rel);
    if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) {
      record(`exists ${rel}`, false, `missing or empty ${path}`);
      return null;
    }
    return readFileSync(path, "utf8");
  };

  record("dist directory exists", existsSync(distDir), `missing ${distDir}`);
  record("dist/_redirects is absent", !existsSync(filePath("_redirects")));

  const indexHtml = readRequired("index.html");
  if (indexHtml) {
    record("index.html has app root", /<div id=["']root["']><\/div>/i.test(stripHtmlComments(indexHtml)));
    record("index.html has theme-color", hasThemeColorMeta(indexHtml));
    record("index.html is not noindex", !hasRobotsNoindex(indexHtml));
    if (config.pwa) {
      record("index.html links manifest.webmanifest", hasManifestLinkInHead(indexHtml));
    } else {
      record("index.html does not link manifest.webmanifest", !hasManifestLinkInHead(indexHtml));
    }
  }

  // Static headers check (strictly inside the global /* rule block)
  const headers = readRequired("_headers");
  if (headers) {
    const globalHeaders = extractGlobalHeadersBlock(headers);
    record("_headers defines a global /* block", globalHeaders.length > 0);
    for (const [label, regex] of [
      ["X-Content-Type-Options: nosniff", /^\s*X-Content-Type-Options:\s*nosniff\s*$/im],
      ["X-Frame-Options: DENY", /^\s*X-Frame-Options:\s*DENY\s*$/im],
      ["Referrer-Policy", /^\s*Referrer-Policy:\s*strict-origin-when-cross-origin\s*$/im],
      ["Strict-Transport-Security", /^\s*Strict-Transport-Security:\s*max-age=/im],
      ["CSP frame-ancestors 'none'", /^\s*Content-Security-Policy:.*frame-ancestors\s+'none'/im],
    ]) {
      record(`_headers /* ${label}`, regex.test(globalHeaders));
    }
    const hasGlobalNoindex = /^\s*X-Robots-Tag:\s*noindex,\s*nofollow\s*$/im.test(globalHeaders);
    if (config.noindex) {
      record("_headers /* sets X-Robots-Tag: noindex, nofollow", hasGlobalNoindex);
    } else if (options.allowPreviewNoindex) {
      record("_headers /* sets X-Robots-Tag: noindex, nofollow for public preview", hasGlobalNoindex);
    } else {
      record("_headers does not set noindex for public portal", !/^\s*X-Robots-Tag:\s*noindex/im.test(headers));
    }
  }

  // First-party /api/* edge proxy worker & route scoping checks (all 4 portals)
  const workerSource = readRequired("_worker.js");
  if (workerSource) {
    record("_worker.js proxies /api/ requests", workerSource.includes('startsWith("/api/")'));
    record(
      "_worker.js enforces preview upstream isolation",
      workerSource.includes("preview API upstream must be isolated from production")
    );
  }
  const routesRaw = readRequired("_routes.json");
  if (routesRaw) {
    let routesJson = null;
    try {
      routesJson = JSON.parse(routesRaw);
    } catch (err) {
      record("_routes.json parses as JSON", false, String(err));
    }
    const isPlainRoutesObject =
      routesJson !== null && typeof routesJson === "object" && !Array.isArray(routesJson);
    const includeList = isPlainRoutesObject && Array.isArray(routesJson.include) ? routesJson.include : null;
    const excludeList = isPlainRoutesObject && Array.isArray(routesJson.exclude) ? routesJson.exclude : null;
    const allStrings = (list) => list !== null && list.every((item) => typeof item === "string");
    const matchesExactSet = (list, expected) =>
      list !== null &&
      allStrings(list) &&
      list.length === expected.length &&
      new Set(list).size === expected.length &&
      expected.every((entry) => list.includes(entry));

    const validInclude =
      portal === "public"
        ? matchesExactSet(includeList, ["/api/*"]) ||
          matchesExactSet(includeList, ["/api/*", "/en/admin", "/en/admin/*", "/id/admin", "/id/admin/*"])
        : matchesExactSet(includeList, ["/api/*"]);

    record(
      '_routes.json version 1 has expected include rules and empty exclude',
      Boolean(
        isPlainRoutesObject &&
          routesJson.version === 1 &&
          validInclude &&
          allStrings(excludeList) &&
          excludeList.length === 0
      ),
      `got ${JSON.stringify(routesJson)}`
    );
  }

  // The demo login is a development aid. A printed password that is out of date turned visitors away once (#314).
  const demoLeaks = (existsSync(distDir) ? collectFilesRecursive(distDir) : []).filter(
    (rel) => /\.(?:js|html|json)$/.test(rel) && readFileSync(filePath(rel), "utf8").includes("planet123")
  );
  record("no file contains the demo password", demoLeaks.length === 0, demoLeaks.join(", "));

  // Prerendering check (public only)
  const prerenderFiles = ["en.html", "id.html", "en/landing.html", "id/landing.html"];
  if (config.prerender) {
    for (const rel of prerenderFiles) {
      const html = readRequired(rel);
      if (!html) continue;
      const locale = rel.startsWith("id") ? "id" : "en";
      record(`${rel} has lang="${locale}"`, getHtmlLang(html) === locale);
      record(`${rel} has canonical URL`, hasCanonicalLink(html));
      record(`${rel} has en/id/x-default hreflang`, hasHreflangSet(html));
      record(`${rel} has h1`, /<h1\b/i.test(stripHtmlComments(html)));
      record(`${rel} is not noindex`, !hasRobotsNoindex(html));
    }
  } else {
    for (const rel of prerenderFiles) {
      record(`private portal omits prerendered ${rel}`, !existsSync(filePath(rel)));
    }
  }

  // PWA & service worker isolation checks
  if (config.pwa && config.manifest && config.cacheId && config.customIcon) {
    const manifestRaw = readRequired("manifest.webmanifest");
    if (manifestRaw) {
      let manifest = null;
      try {
        manifest = JSON.parse(manifestRaw);
      } catch (err) {
        record("manifest.webmanifest parses as JSON", false, String(err));
      }
      const validManifestObject = isManifestObject(manifest);
      record("manifest.webmanifest is a JSON object", validManifestObject, `got ${JSON.stringify(manifest)}`);
      if (validManifestObject) {
        record("manifest.id matches portal identity", manifest.id === config.manifest.id, `got ${JSON.stringify(manifest.id)}`);
        record("manifest.name matches portal name", manifest.name === config.manifest.name, `got ${JSON.stringify(manifest.name)}`);
        record("manifest.short_name matches portal short_name", manifest.short_name === config.manifest.short_name, `got ${JSON.stringify(manifest.short_name)}`);
        record("manifest.start_url is /", manifest.start_url === "/", `got ${JSON.stringify(manifest.start_url)}`);
        record("manifest.scope is /", manifest.scope === "/", `got ${JSON.stringify(manifest.scope)}`);
        record("manifest.display is standalone", manifest.display === "standalone", `got ${JSON.stringify(manifest.display)}`);
        const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
        for (const icon of [config.customIcon, ...config.customIcon.pngs]) {
          record(`manifest references portal icon /${icon.dest}`, icons.some(({ src } = {}) => src === `/${icon.dest}`));
          record(
            `portal icon ${icon.dest} exists`,
            existsSync(filePath(icon.dest)) && statSync(filePath(icon.dest)).size > 0
          );
        }
        const touchIcon = `href="/${config.customIcon.pngs[0].dest}"`;
        record(`index.html uses its own home-screen icon ${touchIcon}`, Boolean(indexHtml?.includes(touchIcon)));
      }
    }

    const siblingIcon =
      portal === "student" ? "icons/planetlogi-parent-icon.svg" : "icons/planetlogi-student-icon.svg";
    record(`sibling portal icon ${siblingIcon} is absent`, !existsSync(filePath(siblingIcon)));

    const swJs = readRequired("sw.js");
    if (swJs) {
      record(
        `sw.js sets cacheId "${config.cacheId}"`,
        swJs.includes(config.cacheId),
        `expected cacheId ${config.cacheId} in sw.js`
      );
      record("sw.js uses NavigationRoute", /NavigationRoute/.test(swJs));
      record("sw.js fallback targets /index.html", /createHandlerBoundToURL\(["']\/index\.html["']\)/.test(swJs) || /directoryIndex:\s*["']index\.html["']/.test(swJs));
      record("sw.js denylist excludes /api/", swJs.includes("\\/api\\/") || swJs.includes("/api/"));
      record("sw.js does not runtime-cache /api/", !/registerRoute\([^)]*\/api\//.test(swJs));
      record("sw.js excludes sibling default icon", !/planetlogi-icon\.svg|apple-touch-icon\.png/.test(swJs));
      record("sw.js excludes _worker.js", !swJs.includes("_worker.js"));
    }
  } else {
    for (const forbidden of ["manifest.webmanifest", "registerSW.js"]) {
      record(`${portal} omits ${forbidden}`, !existsSync(filePath(forbidden)));
    }
    if (portal === "public") {
      // Removes the old combined site's worker from browsers that still have it.
      const swJs = readRequired("sw.js");
      record("public sw.js only removes itself", Boolean(swJs?.includes("registration.unregister()")) && !/precache|addEventListener\(["']fetch/.test(swJs ?? ""));
    } else {
      record(`${portal} omits sw.js`, !existsSync(filePath("sw.js")));
    }
  }

  return {
    portal,
    distDir,
    ok: errors.length === 0,
    passed: checks.filter((c) => c.passed).length,
    total: checks.length,
    errors,
  };
}

export function findForbiddenModules(chunks, portal) {
  const patterns = PORTAL_FORBIDDEN_MODULE_PATTERNS[portal] ?? [];
  const hits = [];
  for (const chunk of chunks) {
    for (const id of Object.keys(chunk.modules ?? {})) {
      const normalized = id.replaceAll("\\", "/");
      for (const pattern of patterns) {
        if (normalized.includes(pattern)) {
          hits.push({ module: relative(webDir, id) || normalized, chunk: chunk.fileName, pattern });
        }
      }
    }
  }
  return hits;
}

export async function auditPortalBundle(portal) {
  const config = resolvePortalBuildConfig(portal);
  if (config.portal === "all") {
    throw new Error("auditPortalBundle expects a specific portal");
  }

  const outDir = mkdtempSync(join(tmpdir(), `planetlogi-portal-${portal}-`));
  const previousPortal = process.env.VITE_PORTAL;
  process.env.VITE_PORTAL = portal;

  try {
    // Resolve Vite from apps/web so verify-web-portals.mjs works under strict pnpm isolation.
    const requireFromWeb = createRequire(join(webDir, "package.json"));
    const { build } = await import(pathToFileURL(requireFromWeb.resolve("vite")).href);
    const result = await build({
      root: webDir,
      configFile: join(webDir, "vite.config.ts"),
      build: { outDir },
      logLevel: "error",
    });
    const chunks = [result]
      .flat()
      .flatMap((bundle) => bundle.output ?? [])
      .filter((item) => item.type === "chunk");

    const forbiddenModules = findForbiddenModules(chunks, portal);
    const { site } = measurePageSizes(outDir);
    const entry = chunks.find((item) => item.isEntry && item.facadeModuleId?.endsWith("/index.html"));
    const entrySize = site.allChunks.find((item) => item.path === entry?.fileName) ?? null;
    const clientJsChunks = site.allChunks.filter((item) => item.type === "js" && item.path !== "_worker.js");
    const allJs = {
      raw: clientJsChunks.reduce((sum, item) => sum + item.raw, 0),
      gzip: clientJsChunks.reduce((sum, item) => sum + item.gzip, 0),
    };

    let precache = null;
    if (config.pwa) {
      const worker = readFileSync(join(outDir, "sw.js"), "utf8");
      const manifestBlock = worker.match(/\.precacheAndRoute\(\s*\[([^\]]+)\]/)?.[1];
      const urls = new Set([...(manifestBlock?.matchAll(/\burl:\s*"([^"]+)"/g) ?? [])].map((m) => m[1]));
      const bytes = [...urls].reduce((sum, url) => sum + statSync(join(outDir, url)).size, 0);
      precache = { files: urls.size, bytes };
    }

    return {
      portal,
      entry: entrySize,
      allJs,
      allCss: { raw: site.raw.css, gzip: site.gzip.css },
      precache,
      forbiddenModules,
    };
  } finally {
    if (previousPortal === undefined) {
      delete process.env.VITE_PORTAL;
    } else {
      process.env.VITE_PORTAL = previousPortal;
    }
    rmSync(outDir, { recursive: true, force: true });
  }
}

export function buildRollbackManifest(portal, distDir, metrics = null, options = {}) {
  const config = resolvePortalBuildConfig(portal);
  const files = {};
  if (existsSync(distDir) && statSync(distDir).isDirectory()) {
    for (const rel of collectFilesRecursive(distDir).sort()) {
      const full = join(distDir, rel);
      files[rel] = {
        bytes: statSync(full).size,
        sha256: sha256File(full),
      };
    }
  }

  return {
    schemaVersion: 1,
    portal: config.portal,
    commitSha: options.commitSha ?? process.env.GITHUB_SHA ?? "local",
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    outDir: config.outDir,
    manifestId: config.manifest?.id ?? null,
    cacheId: config.cacheId ?? null,
    prerendered: config.prerender,
    metrics,
    files,
  };
}

function parseArgValue(argv, flag) {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
}

async function main() {
  const argv = process.argv.slice(2);
  const portalArg = parseArgValue(argv, "--portal") ?? "all";
  const distDirOverride = parseArgValue(argv, "--dist-dir");
  const writeManifestPath = parseArgValue(argv, "--write-manifest");
  const shouldAuditModules = argv.includes("--audit-modules");
  const allowPreviewNoindex = argv.includes("--allow-preview-noindex");
  const portals = portalArg === "all" ? [...WEB_PORTALS] : [portalArg];

  if (portals.length > 1 && (distDirOverride || writeManifestPath)) {
    throw new Error("--dist-dir and --write-manifest require a single --portal");
  }

  const summaries = [];
  let failed = false;

  for (const portal of portals) {
    const config = resolvePortalBuildConfig(portal);
    if (config.portal === "all") {
      throw new Error(`Invalid --portal "${portal}". Expected all or one of ${WEB_PORTALS.join(", ")}`);
    }
    const distDir = resolve(distDirOverride ?? join(webDir, config.outDir));
    const distResult = verifyPortalDist(portal, distDir, { allowPreviewNoindex });
    let metrics = null;
    if (shouldAuditModules) {
      // Run module audit in a fresh Node subprocess when verifying multiple portals so
      // Vite config cache always evaluates the exact VITE_PORTAL env var.
      const { execFileSync } = await import("node:child_process");
      const out = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { auditPortalBundle } from ${JSON.stringify(import.meta.url)}; console.log(JSON.stringify(await auditPortalBundle(${JSON.stringify(portal)})));`,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, VITE_PORTAL: portal },
        }
      );
      metrics = JSON.parse(out.trim());
    }

    if (writeManifestPath) {
      const targetPath = resolve(writeManifestPath);
      mkdirSync(dirname(targetPath), { recursive: true });
      const manifest = buildRollbackManifest(portal, distDir, metrics);
      writeFileSync(targetPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    }

    const forbiddenCount = metrics?.forbiddenModules?.length ?? 0;
    const ok = distResult.ok && forbiddenCount === 0;
    if (!ok) failed = true;

    summaries.push({
      portal,
      ok,
      checks: `${distResult.passed}/${distResult.total}`,
      errors: distResult.errors,
      metrics,
    });
  }

  console.log(JSON.stringify({ portals: summaries }, null, 2));
  if (failed) {
    process.exit(1);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  await main();
}
