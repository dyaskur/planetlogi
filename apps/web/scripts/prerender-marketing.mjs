import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import {
  validateHttpsOrigin,
  validateWebAdminRedirectConfig,
} from "../../../scripts/ci/validate-admin-deploy.mjs";
import {
  ADMIN_REDIRECT_ROUTES,
  buildAdminRedirectWorkerSource,
} from "./admin-redirect-worker.mjs";
import { resolvePortalBuildConfig } from "./portal-build-config.mjs";
import {
  buildPortalEdgeWorkerSource,
  buildPortalRoutesJson,
} from "./portal-edge-worker.mjs";

const portalConfig = resolvePortalBuildConfig(process.env.VITE_PORTAL);
if (!portalConfig.prerender) {
  throw new Error(
    `prerender-marketing: refusing to prerender private portal ${portalConfig.portal} (prerendering is public-only)`
  );
}

function readOutDirArg(argv) {
  const idx = argv.indexOf("--out-dir");
  if (idx !== -1 && argv[idx + 1]) {
    return argv[idx + 1];
  }
  return portalConfig.outDir;
}

const webDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = resolve(webDir, readOutDirArg(process.argv.slice(2)));
const baseHtml = readFileSync(resolve(distDir, "index.html"), "utf8");
const rawSiteOrigin = process.env.SITE_ORIGIN || "https://planetlogi.com";
const siteOrigin = validateHttpsOrigin(rawSiteOrigin, "SITE_ORIGIN");
const rawParentUrl = (process.env.VITE_PARENT_URL ?? "").trim();
let parentOrigin = "";
if (rawParentUrl !== "") {
  const validatedParent = validateHttpsOrigin(rawParentUrl, "VITE_PARENT_URL");
  if (validatedParent.toLowerCase() === siteOrigin.toLowerCase()) {
    throw new Error("prerender-marketing: VITE_PARENT_URL must differ from SITE_ORIGIN");
  }
  parentOrigin = validatedParent;
}
const rawAdminUrl = process.env.VITE_ADMIN_URL ?? "";
const redirectsPath = resolve(distDir, "_redirects");
const workerPath = resolve(distDir, "_worker.js");
const routesPath = resolve(distDir, "_routes.json");

// Static _redirects forwards incoming query strings on Cloudflare Pages and allows
// RFC 9110 §10.2.2 fragment inheritance; always remove it and use _worker.js instead.
rmSync(redirectsPath, { force: true });

if (portalConfig.portal === "public") {
  let adminRedirectOrigin = "";
  if (rawAdminUrl !== "") {
    adminRedirectOrigin = validateWebAdminRedirectConfig({
      mode: "production",
      siteOrigin: rawSiteOrigin,
      adminUrl: rawAdminUrl,
    }).adminUrl;
  }
  writeFileSync(
    workerPath,
    buildPortalEdgeWorkerSource({
      portal: "public",
      prodApiUpstreamOrigin: process.env.PORTAL_API_UPSTREAM_ORIGIN ?? "",
      previewApiUpstreamOrigin: process.env.PORTAL_PREVIEW_API_UPSTREAM_ORIGIN ?? "",
      adminRedirectOrigin,
      expectedOrigin: process.env.PORTAL_SITE_ORIGIN || rawSiteOrigin,
    }),
    "utf8"
  );
  writeFileSync(
    routesPath,
    `${JSON.stringify(
      buildPortalRoutesJson({
        portal: "public",
        includeAdminRedirects: Boolean(adminRedirectOrigin),
      }),
      null,
      2
    )}\n`,
    "utf8"
  );
} else if (rawAdminUrl !== "") {
  const { adminUrl } = validateWebAdminRedirectConfig({
    mode: "production",
    siteOrigin: rawSiteOrigin,
    adminUrl: rawAdminUrl,
  });
  writeFileSync(workerPath, buildAdminRedirectWorkerSource(adminUrl), "utf8");
  writeFileSync(routesPath, `${JSON.stringify(ADMIN_REDIRECT_ROUTES, null, 2)}\n`, "utf8");
} else {
  rmSync(workerPath, { force: true });
  rmSync(routesPath, { force: true });
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function replaceRequired(source, pattern, replacer, label) {
  let matched = false;
  const result = source.replace(pattern, (...args) => {
    matched = true;
    return replacer(...args);
  });
  if (!matched) {
    throw new Error(`prerender-marketing: expected template pattern not found for ${label}`);
  }
  return result;
}

const LOCALES = ["en", "id"];

const vite = await createServer({
  root: webDir,
  configFile: false,
  logLevel: "error",
  appType: "custom",
  plugins: [react()],
  optimizeDeps: { noDiscovery: true },
  ssr: {
    noExternal: ["@planetlogi/ui", "@planetlogi/i18n"],
  },
  server: {
    middlewareMode: true,
    hmr: false,
    ws: false,
    watch: null,
  },
});

try {
  const { renderLandingStatic } = await vite.ssrLoadModule(
    "/src/routes/$locale/(marketing)/renderLandingStatic.tsx"
  );

  for (const locale of LOCALES) {
    const registerHref = parentOrigin ? `${parentOrigin}/${locale}/register` : undefined;
    const { html: staticMarkup, title, description, ogLocale, ogAlternateLocale } =
      renderLandingStatic(locale, { registerHref });

    const canonicalUrl = `${siteOrigin}/${locale}/landing`;
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "PlanetLogi",
      url: canonicalUrl,
      inLanguage: locale,
      applicationCategory: "EducationalApplication",
      description,
    }).replaceAll("<", "\\u003c");

    const seoTags = [
      `<title>${escapeHtml(title)}</title>`,
      `<meta name="description" content="${escapeHtml(description)}" />`,
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
      `<link rel="alternate" hreflang="en" href="${escapeHtml(`${siteOrigin}/en/landing`)}" />`,
      `<link rel="alternate" hreflang="id" href="${escapeHtml(`${siteOrigin}/id/landing`)}" />`,
      `<link rel="alternate" hreflang="x-default" href="${escapeHtml(`${siteOrigin}/en/landing`)}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
      `<meta property="og:title" content="${escapeHtml(title)}" />`,
      `<meta property="og:description" content="${escapeHtml(description)}" />`,
      `<meta property="og:site_name" content="PlanetLogi" />`,
      `<meta property="og:locale" content="${escapeHtml(ogLocale)}" />`,
      `<meta property="og:locale:alternate" content="${escapeHtml(ogAlternateLocale)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
      `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ].join("\n    ");

    let rendered = baseHtml.replace(
      /<meta\b[^>]*\bname=["']description["'][^>]*>\s*/gi,
      ""
    );
    rendered = replaceRequired(
      rendered,
      /<html lang="[^"]*">/,
      () => `<html lang="${locale}">`,
      `<html lang> (${locale})`
    );
    rendered = replaceRequired(
      rendered,
      /<title>[\s\S]*?<\/title>/,
      () => seoTags,
      `<title> (${locale})`
    );
    rendered = replaceRequired(
      rendered,
      /<div id="root"><\/div>/,
      () => `<div id="root">${staticMarkup}</div>`,
      `<div id="root"> (${locale})`
    );

    for (const requiredSnippet of [
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
      `hreflang="en"`,
      `hreflang="id"`,
      `hreflang="x-default"`,
      `<h1`,
    ]) {
      if (!rendered.includes(requiredSnippet)) {
        throw new Error(
          `prerender-marketing: generated HTML for ${locale} is missing ${requiredSnippet}`
        );
      }
    }

    mkdirSync(resolve(distDir, locale), { recursive: true });
    writeFileSync(resolve(distDir, locale, "landing.html"), rendered, "utf8");
    writeFileSync(resolve(distDir, `${locale}.html`), rendered, "utf8");
  }
} finally {
  await vite.close();
}

const loggedOutDir = readOutDirArg(process.argv.slice(2));
console.log(
  `Generated prerendered SEO landing pages: ${loggedOutDir}/en/landing.html, ${loggedOutDir}/id/landing.html, ${loggedOutDir}/en.html, ${loggedOutDir}/id.html`
);
