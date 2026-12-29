// Run in apps/web. Inspect Vite's actual output graph without shipping source maps.
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { build } from "vite";
import { measurePageSizes } from "../../../scripts/ci/measure-page-sizes.mjs";

const outDir = mkdtempSync(join(tmpdir(), "planetlogi-portal-"));
try {
  const result = await build({ build: { outDir }, logLevel: "error" });
  const chunks = [result].flat().flatMap((bundle) => bundle.output).filter((item) => item.type === "chunk");
  const { site } = measurePageSizes(outDir);
  const entry = chunks.find((item) => item.isEntry && item.facadeModuleId?.endsWith("/index.html"));
  const entrySize = site.allChunks.find((item) => item.path === entry?.fileName);
  if (!entrySize) throw new Error("Could not identify the web entry chunk");

  const cms = chunks.flatMap((item) => Object.keys(item.modules)
    .filter((id) =>
      id.includes("/routes/$locale/admin/") ||
      id.includes("AdminCmsPage") ||
      id.includes("AdminSchoolsOnboarding")
    )
    .map((id) => ({ module: relative(process.cwd(), id), chunk: item.fileName })));

  // Workbox may include a public icon twice. Count each emitted URL once.
  const worker = readFileSync(join(outDir, "sw.js"), "utf8");
  const manifest = worker.match(/\.precacheAndRoute\(\s*\[([^\]]+)\]/)?.[1];
  const urls = new Set([...manifest?.matchAll(/\burl:\s*"([^"]+)"/g) ?? []].map((m) => m[1]));
  if (!urls.has("index.html") || !urls.has(entry.fileName)) throw new Error("Unexpected Workbox manifest");
  const bytes = [...urls].reduce((sum, url) => sum + statSync(join(outDir, url)).size, 0);
  console.log(JSON.stringify({
    entry: entrySize,
    allJs: { raw: site.raw.js, gzip: site.gzip.js },
    precache: { files: urls.size, bytes },
    cms,
  }, null, 2));
  if (cms.length > 0) {
    throw new Error(
      `Retired CMS modules leaked into web bundle: ${cms.map((m) => `${m.module} (${m.chunk})`).join(", ")}`
    );
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
