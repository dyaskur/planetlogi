// Run in apps/admin. Measures production build sizes, @planetlogi/api-client share,
// included @planetlogi/i18n namespaces, and confirms zero PWA/web/game modules ship.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { build } from "vite";
import { measurePageSizes } from "../../../scripts/ci/measure-page-sizes.mjs";

const outDir = mkdtempSync(join(tmpdir(), "planetlogi-admin-bundle-"));
try {
  const result = await build({ build: { outDir }, logLevel: "error" });
  const chunks = [result]
    .flat()
    .flatMap((bundle) => bundle.output)
    .filter((item) => item.type === "chunk");

  if (existsSync(join(outDir, "sw.js"))) {
    throw new Error("apps/admin must not emit sw.js");
  }
  if (existsSync(join(outDir, "manifest.webmanifest"))) {
    throw new Error("apps/admin must not emit manifest.webmanifest");
  }

  const { site } = measurePageSizes(outDir);
  const allModules = chunks.flatMap((chunk) =>
    Object.entries(chunk.modules).map(([id, info]) => ({
      id,
      renderedLength: info.renderedLength ?? 0,
      chunk: chunk.fileName,
    }))
  );

  const forbidden = allModules
    .map((m) => m.id)
    .filter((id) => id.includes("/apps/web/") || id.includes("/packages/brain-games/"));
  if (forbidden.length > 0) {
    throw new Error(`Forbidden modules found in apps/admin build: ${forbidden.join(", ")}`);
  }

  const apiClientModules = allModules.filter((m) => m.id.includes("/packages/api-client/"));
  const apiClientRenderedBytes = apiClientModules.reduce((sum, m) => sum + m.renderedLength, 0);
  const totalRenderedBytes = allModules.reduce((sum, m) => sum + m.renderedLength, 0);
  const i18nNamespaces = [
    ...new Set(
      allModules
        .map((m) => m.id.match(/packages\/i18n\/(?:src\/namespaces\/|locales\/(?:en|id)\/)([^/.]+)\.(?:ts|json)$/)?.[1])
        .filter(Boolean)
    ),
  ].sort();

  const entry = chunks.find((item) => item.isEntry && item.facadeModuleId?.endsWith("/index.html"));
  const entrySize = site.allChunks.find((item) => item.path === entry?.fileName) ?? null;

  console.log(
    JSON.stringify(
      {
        pwaAssetsEmitted: false,
        entry: entrySize,
        allJs: { raw: site.raw.js, gzip: site.gzip.js },
        allCss: { raw: site.raw.css, gzip: site.gzip.css },
        apiClient: {
          modules: apiClientModules.map((m) => ({
            module: relative(process.cwd(), m.id),
            renderedBytes: m.renderedLength,
          })),
          renderedBytes: apiClientRenderedBytes,
          totalRenderedBytes,
          sharePercent:
            totalRenderedBytes > 0
              ? Number(((apiClientRenderedBytes / totalRenderedBytes) * 100).toFixed(2))
              : 0,
        },
        i18nNamespaces,
        forbiddenModules: forbidden,
      },
      null,
      2
    )
  );
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
