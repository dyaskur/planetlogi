// Run with a local PlanetLogi dev server and Playwright Chromium installed.
// node scripts/capture-changelog.mjs update-2026-12-27 http://127.0.0.1:5193
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { buildApiFixtureResponse } from "./ci/capture-and-compare-shots.mjs";
import { MOVIE_SHOTS } from "./ci/movie-shots.mjs";

const [, , slug, base = "http://localhost:5173"] = process.argv;
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug ?? "")) throw new Error("Provide a changelog slug");
const { hostname, origin, protocol } = new URL(base);
if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname) || protocol !== "http:") {
  throw new Error("Use a local HTTP dev server");
}
const directory = new URL(`../apps/web/public/changelog/${slug}/`, import.meta.url);
const movie = MOVIE_SHOTS.find((shot) => shot.lesson === "g1-wn-l1");
const clock = MOVIE_SHOTS.find((shot) => shot.lesson === "g2-tm-l1");
const scenes = {
  report: {
    route: "report",
    ready: (page) => page.getByText(/Perkalian sampai 100|Multiplication within 100/).first().waitFor(),
  },
  games: {
    route: "brain-galaxy",
    ready: (page) => page.getByText("Orbit Pairs").first().waitFor(),
  },
  help: {
    route: "help",
    ready: (page) => page.getByRole("tablist").waitFor(),
  },
  academy: {
    route: `academy?grade=1&lesson=${movie.lesson}`,
    init: movie.init,
    lesson: movie.lesson,
    async ready(page, locale) {
      await page.getByRole("button", { name: /Interactive movie|Film interaktif/ }).click();
      await page.getByText(locale === "id" ? "Giliranmu!" : "Your turn!").first().waitFor();
    },
  },
};
scenes.clock = { ...scenes.academy, route: "academy?grade=2&lesson=" + clock.lesson, lesson: clock.lesson, init: clock.init };

function reportFixture(locale) {
  const id = locale === "id";
  const names = id ? ["Perkalian sampai 100", "Pembagian sampai 100"] : ["Multiplication within 100", "Division within 100"];
  return {
    masteryCount: 1, competentCount: 0, beginningCount: 1, incompleteCount: 0,
    skills: names.map((name, index) => ({
      name, grade: 3, code: index ? "division" : "multiplication", topicCode: "mul-div",
      topicName: id ? "Perkalian dan pembagian" : "Multiplication and division",
      proficiencyTier: index ? "BEGINNING" : "MASTERY", proficiencyPct: index ? 40 : 90,
    })),
  };
}

async function capture(browser, locale, scene) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 750 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: locale === "id" ? "id-ID" : "en-US",
    timezoneId: "Asia/Jakarta",
  });
  try {
    // Never request real account data or third-party resources.
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/v1/reports/proficiency") return route.fulfill({ json: reportFixture(locale) });
      if (url.pathname === "/api/v1/reports/high-score") return route.fulfill({ json: { skills: [] } });
      const { status, body } = buildApiFixtureResponse(url.pathname, request.method(), {
        locale, authenticated: true, lesson: scene.lesson,
      });
      if (locale === "id" && url.pathname === "/api/v1/brain-galaxy/hub") {
        body.windowNotice = "Brain Galaxy buka hingga pukul 22.00.";
        const descriptions = ["Pasangkan kartu yang sama.", "Ikuti aturan baru untuk memilah meteor.", "Pilih angka yang lebih besar sebelum komet melintas.", "Seimbangkan timbangan dengan beban yang tersedia.", "Pilih tiga petak yang jumlahnya sesuai target."];
        body.zones.forEach((zone, i) => { zone.description = descriptions[i]; });
      }
      return route.fulfill({ status, json: body });
    });
    if (scene.init) await context.addInitScript(scene.init);
    const page = await context.newPage();
    await page.goto(`${origin}/${locale}/${scene.route}`);
    await scene.ready(page, locale);
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ animations: "disabled" });
    const encoded = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.88);
    }, png.toString("base64"));
    if (!encoded.startsWith("data:image/webp;base64,")) throw new Error("WebP encoder unavailable");
    return Buffer.from(encoded.split(",")[1], "base64");
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
try {
  await mkdir(directory, { recursive: true });
  for (const locale of ["en", "id"]) {
    for (const [name, scene] of Object.entries(scenes)) {
      if (process.argv[4] && process.argv[4] !== locale + "-" + name) continue;
      const image = await capture(browser, locale, scene);
      const file = new URL(`${locale}-${name}.webp`, directory);
      await writeFile(file, image);
      console.log(`${file.pathname} (${image.length} bytes)`);
    }
  }
} finally {
  await browser.close();
}
