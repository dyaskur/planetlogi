import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Build localized static SEO HTML (metadata + full landing copy) for Cloudflare Pages.
const distDir = resolve(process.cwd(), "dist");
const baseHtml = readFileSync(resolve(distDir, "index.html"), "utf8");
const localesDir = resolve(process.cwd(), "../../packages/i18n/locales");

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const PAGES = [
  {
    locale: "en",
    title: "PlanetLogi — Elementary Math Galaxy Adventure (Grades 1–6)",
    description:
      "Bilingual English & Indonesian elementary math platform for Grades 1–6 with Daily Orbit, Space Academy, HOTS Bar Models, Planet Stories, and Brain Galaxy.",
  },
  {
    locale: "id",
    title: "PlanetLogi — Petualangan Galaksi Matematika SD Kelas 1–6",
    description:
      "Platform belajar matematika SD Kelas 1–6 bilingual (Indonesia & Inggris) dengan Orbit Harian, Space Academy, Bar Model HOTS, Cerita Planet, dan Brain Galaxy.",
  },
];

for (const page of PAGES) {
  const copy = JSON.parse(
    readFileSync(resolve(localesDir, page.locale, "marketing.json"), "utf8")
  ).landing;

  const seoTags = `
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:site_name" content="PlanetLogi" />
    <link rel="alternate" hreflang="en" href="https://planetlogi.com/en/landing" />
    <link rel="alternate" hreflang="id" href="https://planetlogi.com/id/landing" />
    <link rel="alternate" hreflang="x-default" href="https://planetlogi.com/en/landing" />
  `;

  const staticMarkup = `
    <div class="min-h-screen planetlogi-galaxy-bg text-slate-100">
      <main class="mx-auto max-w-6xl space-y-12 px-4 py-12">
        <section class="text-center space-y-5 max-w-3xl mx-auto">
          <p>${escapeHtml(copy.badge)}</p>
          <h1>${escapeHtml(copy.heroTitle)}</h1>
          <p>${escapeHtml(copy.heroSubtitle)}</p>
          <div>
            <a href="/${page.locale}/login">${escapeHtml(copy.ctaStart)}</a>
            <a href="/${page.locale}/pricing">${escapeHtml(copy.ctaPricing)}</a>
          </div>
        </section>
        <section>
          <h2>${escapeHtml(copy.curriculumTitle)}</h2>
          <p>${escapeHtml(copy.curriculumBody)}</p>
        </section>
        <section>
          <h2>${escapeHtml(copy.faqTitle)}</h2>
          <h3>${escapeHtml(copy.faq1Q)}</h3>
          <p>${escapeHtml(copy.faq1A)}</p>
          <h3>${escapeHtml(copy.faq2Q)}</h3>
          <p>${escapeHtml(copy.faq2A)}</p>
        </section>
        <section>
          <h2>${escapeHtml(copy.legalTitle)}</h2>
          <p>${escapeHtml(copy.privacyBody)}</p>
          <p>${escapeHtml(copy.termsBody)}</p>
        </section>
      </main>
    </div>
  `.trim();

  const rendered = baseHtml
    .replace(/<html lang="[^"]*">/, `<html lang="${page.locale}">`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/>/, "")
    .replace(/<title>.*?<\/title>/s, seoTags.trim())
    .replace(/<div id="root"><\/div>/, `<div id="root">${staticMarkup}</div>`);

  for (const outDir of [
    resolve(distDir, page.locale, "landing"),
    resolve(distDir, page.locale),
  ]) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(resolve(outDir, "index.html"), rendered, "utf8");
  }
}

console.log(
  "Generated prerendered SEO landing pages: dist/en/landing/index.html, dist/id/landing/index.html, dist/en/index.html, dist/id/index.html"
);
