import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { validateHttpsOrigin } from "../../../scripts/ci/validate-admin-deploy.mjs";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = resolve(webDir, "dist");
const baseHtml = readFileSync(resolve(distDir, "index.html"), "utf8");
const siteOrigin = (process.env.SITE_ORIGIN || "https://planetlogi.com").replace(/\/+$/, "");
const rawAdminUrl = process.env.VITE_ADMIN_URL ?? "";
const redirectsPath = resolve(distDir, "_redirects");

if (rawAdminUrl !== "") {
  const adminOrigin = validateHttpsOrigin(rawAdminUrl, "VITE_ADMIN_URL");
  if (adminOrigin.toLowerCase() === siteOrigin.toLowerCase()) {
    throw new Error("prerender-marketing: VITE_ADMIN_URL must differ from SITE_ORIGIN");
  }
  const redirects = [
    `/en/admin ${adminOrigin}/en 302`,
    `/en/admin/* ${adminOrigin}/en 302`,
    `/id/admin ${adminOrigin}/id 302`,
    `/id/admin/* ${adminOrigin}/id 302`,
    "",
  ].join("\n");
  writeFileSync(redirectsPath, redirects, "utf8");
} else {
  rmSync(redirectsPath, { force: true });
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
    const { html: staticMarkup, title, description, ogLocale, ogAlternateLocale } =
      renderLandingStatic(locale);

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

console.log(
  "Generated prerendered SEO landing pages: dist/en/landing.html, dist/id/landing.html, dist/en.html, dist/id.html"
);
