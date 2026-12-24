import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, posix, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

/**
 * Static SEO routes emitted by apps/web/scripts/prerender-marketing.mjs plus the
 * SPA shell. Route discovery only reports files that actually exist in `dist`.
 */
export const ROUTE_CANDIDATES = [
  { url: "/", candidates: ["index.html"] },
  { url: "/en", candidates: ["en.html", "en/index.html"] },
  { url: "/id", candidates: ["id.html", "id/index.html"] },
  { url: "/en/landing", candidates: ["en/landing.html", "en/landing/index.html"] },
  { url: "/id/landing", candidates: ["id/landing.html", "id/landing/index.html"] },
];

const IGNORED_FILES = new Set(["_redirects", "_headers"]);
const ASSET_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".css",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".avif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".json",
  ".webmanifest",
  ".wasm",
  ".map",
  ".txt",
]);
const SCRIPT_EXTENSIONS = new Set([".js", ".mjs", ".cjs"]);
const STYLE_EXTENSIONS = new Set([".css"]);

function toPosix(path) {
  return path.split(sep).join("/");
}

export function gzipSize(buffer) {
  return gzipSync(buffer, { level: 9 }).length;
}

export function classifyFile(relativePath) {
  const ext = extname(relativePath).toLowerCase();
  if (ext === ".html" || ext === ".htm") return "html";
  if (SCRIPT_EXTENSIONS.has(ext)) return "js";
  if (STYLE_EXTENSIONS.has(ext)) return "css";
  return "assets";
}

export function emptySizeBucket() {
  return { html: 0, js: 0, css: 0, assets: 0, total: 0 };
}

/**
 * Lists every emitted file in `dist`, excluding dotfiles/dot-directories and
 * Cloudflare Pages control files (`_redirects`, `_headers`).
 */
export function listDistFiles(distDir) {
  const root = resolve(distDir);
  const files = [];

  function walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (IGNORED_FILES.has(entry.name)) continue;
      const absolute = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile()) {
        files.push(toPosix(relative(root, absolute)));
      }
    }
  }

  walk(root);
  return files.sort();
}

export function discoverRouteHtmlFiles(distDir) {
  const root = resolve(distDir);
  const routes = [];
  for (const route of ROUTE_CANDIDATES) {
    const found = route.candidates.find((candidate) => {
      const absolute = resolve(root, candidate);
      return existsSync(absolute) && statSync(absolute).isFile();
    });
    if (found) {
      routes.push({ url: route.url, htmlFile: toPosix(found) });
    }
  }
  return routes;
}

function resolveDistReference(distDir, htmlFile, rawRef) {
  const ref = rawRef.trim();
  if (
    !ref ||
    ref.startsWith("#") ||
    ref.startsWith("//") ||
    /^(?:[a-z][a-z0-9+.-]*:)/i.test(ref)
  ) {
    return null;
  }

  let pathname = ref.split("#")[0].split("?")[0];
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Keep the undecoded reference if malformed.
  }
  if (!pathname) return null;

  const root = resolve(distDir);
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch {
    return null;
  }
  const candidates = pathname.startsWith("/")
    ? [resolve(root, "." + pathname)]
    : [
        resolve(root, posix.dirname(htmlFile), pathname),
        resolve(root, pathname),
      ];

  for (const candidate of candidates) {
    const rel = toPosix(relative(root, candidate));
    if (
      !rel ||
      rel === ".." ||
      rel.startsWith("../") ||
      !ASSET_EXTENSIONS.has(extname(rel).toLowerCase())
    ) {
      continue;
    }
    if (!existsSync(candidate) || !statSync(candidate).isFile()) continue;
    let realCandidate;
    try {
      realCandidate = realpathSync(candidate);
    } catch {
      continue;
    }
    if (realCandidate !== realRoot && !realCandidate.startsWith(realRoot + sep)) continue;
    return rel;
  }
  return null;
}

function parseSrcsetCandidates(value) {
  return value
    .split(",")
    .map((candidate) => candidate.trim().split(/\s+/)[0])
    .filter(Boolean);
}

export function extractReferencedAssets(distDir, htmlFile, html) {
  const found = new Set();
  const attributePattern = /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi;
  const srcsetPattern = /\bsrcset\s*=\s*["']([^"']+)["']/gi;

  let match;
  while ((match = attributePattern.exec(html)) !== null) {
    const resolved = resolveDistReference(distDir, htmlFile, match[1].trim());
    if (resolved && resolved !== htmlFile) found.add(resolved);
  }
  while ((match = srcsetPattern.exec(html)) !== null) {
    for (const candidate of parseSrcsetCandidates(match[1])) {
      const resolved = resolveDistReference(distDir, htmlFile, candidate);
      if (resolved && resolved !== htmlFile) found.add(resolved);
    }
  }

  return [...found].sort();
}

function measureRoute(distDir, route, fileCache) {
  const root = resolve(distDir);
  const htmlAbsolute = resolve(root, route.htmlFile);
  const htmlBuffer = readFileSync(htmlAbsolute);
  const referenced = extractReferencedAssets(
    distDir,
    route.htmlFile,
    htmlBuffer.toString("utf8")
  );

  const raw = emptySizeBucket();
  const gzip = emptySizeBucket();
  const files = { js: [], css: [], assets: [] };

  const htmlRaw = htmlBuffer.byteLength;
  const htmlGzip = gzipSize(htmlBuffer);
  raw.html += htmlRaw;
  raw.total += htmlRaw;
  gzip.html += htmlGzip;
  gzip.total += htmlGzip;

  for (const rel of referenced) {
    const category = classifyFile(rel);
    if (category === "html") continue;
    let cached = fileCache.get(rel);
    if (!cached) {
      const buffer = readFileSync(resolve(root, rel));
      cached = { raw: buffer.byteLength, gzip: gzipSize(buffer) };
      fileCache.set(rel, cached);
    }
    raw[category] += cached.raw;
    raw.total += cached.raw;
    gzip[category] += cached.gzip;
    gzip.total += cached.gzip;
    files[category].push(rel);
  }

  files.js.sort();
  files.css.sort();
  files.assets.sort();

  return {
    url: route.url,
    htmlFile: route.htmlFile,
    files,
    raw,
    gzip,
  };
}

export function measurePageSizes(distDir, options = {}) {
  const root = resolve(distDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error(`measure-page-sizes: dist directory not found: ${root}`);
  }

  const fileCache = new Map();
  const allFiles = listDistFiles(root);
  const routeFiles = discoverRouteHtmlFiles(root);
  const routes = {};
  for (const route of routeFiles) {
    routes[route.url] = measureRoute(root, route, fileCache);
  }

  const siteRaw = emptySizeBucket();
  const siteGzip = emptySizeBucket();
  const chunkSizes = [];

  for (const rel of allFiles) {
    let cached = fileCache.get(rel);
    if (!cached) {
      const buffer = readFileSync(resolve(root, rel));
      cached = { raw: buffer.byteLength, gzip: gzipSize(buffer) };
      fileCache.set(rel, cached);
    }
    const category = classifyFile(rel);
    siteRaw[category] += cached.raw;
    siteRaw.total += cached.raw;
    siteGzip[category] += cached.gzip;
    siteGzip.total += cached.gzip;
    if (category === "js" || category === "css") {
      chunkSizes.push({
        path: rel,
        type: category,
        raw: cached.raw,
        gzip: cached.gzip,
      });
    }
  }

  chunkSizes.sort((a, b) => b.raw - a.raw || a.path.localeCompare(b.path));

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    commit: options.commit ?? null,
    routes: Object.keys(routes).length > 0 ? routes : {},
    site: {
      fileCount: allFiles.length,
      raw: siteRaw,
      gzip: siteGzip,
      allChunks: chunkSizes,
      topChunks: chunkSizes.slice(0, 10),
    },
  };
}

function parseArgs(argv) {
  const options = { distDir: null, outPath: null, commit: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" || arg === "--output" || arg === "--output-json") {
      options.outPath = argv[++i];
      if (!options.outPath) throw new Error("Missing value for --out");
    } else if (arg === "--commit") {
      options.commit = argv[++i];
      if (!options.commit) throw new Error("Missing value for --commit");
    } else if (arg === "--dist") {
      options.distDir = argv[++i];
      if (!options.distDir) throw new Error("Missing value for --dist");
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!options.distDir) {
      options.distDir = arg;
    } else if (!options.outPath) {
      options.outPath = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return options;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMainModule()) {
  const options = parseArgs(process.argv.slice(2));
  const distDir = options.distDir ?? "apps/web/dist";
  const result = measurePageSizes(distDir, { commit: options.commit });
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (options.outPath) {
    mkdirSync(dirname(resolve(options.outPath)), { recursive: true });
    writeFileSync(options.outPath, json, "utf8");
    console.log(
      `Measured ${Object.keys(result.routes).length} routes and ${result.site.fileCount} dist files -> ${options.outPath}`
    );
  } else {
    process.stdout.write(json);
  }
}
