import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PROJECT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function hasWhitespaceOrControlChar(value) {
  if (/\s/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function validateHttpsOrigin(raw, label) {
  if (typeof raw !== "string") {
    throw new Error(`${label} must be a non-empty https:// origin`);
  }
  if (!raw || hasWhitespaceOrControlChar(raw)) {
    throw new Error(`${label} must not be empty or contain whitespace or control characters`);
  }
  if (!/^https:\/\//i.test(raw)) {
    throw new Error(`${label} must be an https:// origin`);
  }
  const afterScheme = raw.slice("https://".length);
  const authority = afterScheme.endsWith("/") ? afterScheme.slice(0, -1) : afterScheme;
  if (!authority || /[/?#@\\%]/.test(authority) || authority.endsWith(":")) {
    throw new Error(`${label} must be an exact https:// origin without path, credentials, or trailing delimiters`);
  }
  let rawHost = authority;
  if (authority.startsWith("[")) {
    const closeIdx = authority.indexOf("]");
    if (closeIdx === -1) {
      throw new Error(`${label} has an unterminated IPv6 literal`);
    }
    rawHost = authority.slice(0, closeIdx + 1);
    const remainder = authority.slice(closeIdx + 1);
    if (remainder !== "" && !/^:[1-9]\d*$/.test(remainder)) {
      throw new Error(`${label} has an invalid port`);
    }
  } else {
    const colonIdx = authority.indexOf(":");
    if (colonIdx !== -1) {
      rawHost = authority.slice(0, colonIdx);
      const rawPort = authority.slice(colonIdx + 1);
      if (!/^[1-9]\d*$/.test(rawPort)) {
        throw new Error(`${label} has an invalid port`);
      }
    }
  }
  if (!rawHost) {
    throw new Error(`${label} must include a hostname`);
  }
  if (!rawHost.startsWith("[")) {
    if (
      /[\u3002\uff0e\uff61]/.test(rawHost) ||
      rawHost.startsWith(".") ||
      rawHost.endsWith(".") ||
      rawHost.includes("..")
    ) {
      throw new Error(`${label} hostname must not contain empty labels, leading/trailing dots, or non-ASCII dot separators`);
    }
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${label} is not a valid URL`);
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw new Error(`${label} must be an https:// origin`);
  }
  if (
    parsed.hostname.startsWith(".") ||
    parsed.hostname.endsWith(".") ||
    parsed.hostname.includes("..")
  ) {
    throw new Error(`${label} hostname must not contain empty labels or start/end with a dot`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(`${label} must not contain credentials`);
  }
  if (parsed.pathname !== "" && parsed.pathname !== "/") {
    throw new Error(`${label} must not include a path`);
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new Error(`${label} must not include query or hash components`);
  }
  return parsed.origin;
}

export function validateAdminDeployConfig({
  mode,
  project,
  webProject = "planetlogi",
  siteOrigin,
  apiUpstreamOrigin,
  previewApiUpstreamOrigin,
}) {
  if (typeof project !== "string" || !PROJECT_SLUG_RE.test(project)) {
    throw new Error(`Invalid admin Pages project slug: ${String(project)}`);
  }
  if (typeof webProject !== "string" || !PROJECT_SLUG_RE.test(webProject)) {
    throw new Error(`Invalid web Pages project slug: ${String(webProject)}`);
  }
  if (project.toLowerCase() === webProject.toLowerCase()) {
    throw new Error(
      `Admin Pages project "${project}" must not collide with web Pages project "${webProject}"`
    );
  }
  if (mode !== "production" && mode !== "preview") {
    throw new Error(`Invalid deploy mode: ${String(mode)}`);
  }

  const normalizedSiteOrigin = validateHttpsOrigin(siteOrigin, "ADMIN_SITE_ORIGIN");

  if (mode === "preview") {
    const normalizedProdUpstream = validateHttpsOrigin(
      apiUpstreamOrigin,
      "ADMIN_API_UPSTREAM_ORIGIN"
    );
    const normalizedPreviewUpstream = validateHttpsOrigin(
      previewApiUpstreamOrigin,
      "ADMIN_PREVIEW_API_UPSTREAM_ORIGIN"
    );
    if (normalizedPreviewUpstream.toLowerCase() === normalizedProdUpstream.toLowerCase()) {
      throw new Error(
        "ADMIN_PREVIEW_API_UPSTREAM_ORIGIN must differ from ADMIN_API_UPSTREAM_ORIGIN"
      );
    }
    return {
      mode,
      project,
      webProject,
      siteOrigin: normalizedSiteOrigin,
      previewApiUpstreamOrigin: normalizedPreviewUpstream,
      apiUpstreamOrigin: normalizedProdUpstream,
    };
  }

  const normalizedProdUpstream = validateHttpsOrigin(
    apiUpstreamOrigin,
    "ADMIN_API_UPSTREAM_ORIGIN"
  );
  return {
    mode,
    project,
    webProject,
    siteOrigin: normalizedSiteOrigin,
    apiUpstreamOrigin: normalizedProdUpstream,
    previewApiUpstreamOrigin: null,
  };
}

export function validateWebAdminRedirectConfig({ mode, siteOrigin, adminUrl }) {
  if (mode !== "production" && mode !== "preview") {
    throw new Error(`Invalid deploy mode: ${String(mode)}`);
  }
  const normalizedSiteOrigin = validateHttpsOrigin(siteOrigin, "SITE_ORIGIN");
  if (adminUrl === undefined || adminUrl === "") {
    if (mode === "production") {
      throw new Error(
        "Missing required VITE_ADMIN_URL (or ADMIN_SITE_ORIGIN) for production web deploy."
      );
    }
    return { mode, siteOrigin: normalizedSiteOrigin, adminUrl: "" };
  }
  const normalizedAdminUrl = validateHttpsOrigin(adminUrl, "VITE_ADMIN_URL");
  if (normalizedAdminUrl.toLowerCase() === normalizedSiteOrigin.toLowerCase()) {
    throw new Error("VITE_ADMIN_URL must differ from SITE_ORIGIN to prevent redirect loops.");
  }
  return { mode, siteOrigin: normalizedSiteOrigin, adminUrl: normalizedAdminUrl };
}

export function validateAdminDistAndFunctions(rootDir = process.cwd()) {
  const distDir = resolve(rootDir, "apps/admin/dist");
  const requiredFiles = [
    "index.html",
    "_headers",
    "_routes.json",
    "icons/planetlogi-icon.svg",
    "icons/apple-touch-icon.png",
  ];
  for (const rel of requiredFiles) {
    const full = resolve(distDir, rel);
    if (!existsSync(full)) {
      throw new Error(`Missing required admin dist artifact: apps/admin/dist/${rel}`);
    }
  }

  const headersText = readFileSync(resolve(distDir, "_headers"), "utf8");
  if (!headersText.toLowerCase().includes("x-robots-tag: noindex, nofollow")) {
    throw new Error("apps/admin/dist/_headers must set X-Robots-Tag: noindex, nofollow");
  }

  const routesJson = JSON.parse(readFileSync(resolve(distDir, "_routes.json"), "utf8"));
  if (
    routesJson?.version !== 1 ||
    !Array.isArray(routesJson?.include) ||
    !routesJson.include.includes("/api/*")
  ) {
    throw new Error('apps/admin/dist/_routes.json must include "/api/*"');
  }

  for (const forbidden of ["sw.js", "manifest.webmanifest", "registerSW.js"]) {
    if (existsSync(resolve(distDir, forbidden))) {
      throw new Error(`Forbidden PWA artifact emitted in admin dist: ${forbidden}`);
    }
  }

  const proxyFnPath = resolve(rootDir, "apps/admin/functions/api/[[path]].ts");
  if (!existsSync(proxyFnPath)) {
    throw new Error("Missing Cloudflare Pages Function: apps/admin/functions/api/[[path]].ts");
  }

  return true;
}

function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--check-dist")) {
    validateAdminDistAndFunctions(process.cwd());
    console.log("Admin dist, headers, routes, and Pages Function verified.");
    return;
  }

  const result = validateAdminDeployConfig({
    mode: process.env.DEPLOY_MODE,
    project: process.env.CF_PROJECT,
    webProject: process.env.CF_WEB_PAGES_PROJECT || "planetlogi",
    siteOrigin: process.env.ADMIN_SITE_ORIGIN,
    apiUpstreamOrigin: process.env.ADMIN_API_UPSTREAM_ORIGIN,
    previewApiUpstreamOrigin: process.env.ADMIN_PREVIEW_API_UPSTREAM_ORIGIN,
  });
  console.log(JSON.stringify(result, null, 2));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main();
}
