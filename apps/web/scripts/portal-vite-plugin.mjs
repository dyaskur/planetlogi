import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePortalBuildConfig } from "./portal-build-config.mjs";
import {
  buildPortalEdgeWorkerSource,
  buildPortalRoutesJson,
} from "./portal-edge-worker.mjs";

const webDir = fileURLToPath(new URL("..", import.meta.url));

function escapeHtmlAttr(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function getActivePortalBuildConfig() {
  return resolvePortalBuildConfig(process.env.VITE_PORTAL);
}

export function createPortalBuildPlugin(config) {
  const icons = config.customIcon ? [config.customIcon, ...config.customIcon.pngs] : [];

  return {
    name: "planetlogi-portal-build",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (!html.includes("/src/main.tsx")) {
          throw new Error("portal-build: expected /src/main.tsx entry script in index.html");
        }
        let updated = html.replace("/src/main.tsx", config.entryScript);
        updated = updated.replace(
          /<title>[\s\S]*?<\/title>/,
          () => `<title>${escapeHtmlAttr(config.title)}</title>`
        );
        updated = updated.replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/>/i,
          () => `<meta name="description" content="${escapeHtmlAttr(config.description)}" />`
        );
        if (config.customIcon) {
          updated = updated.replace(
            'href="/icons/planetlogi-icon.svg"',
            `href="/${config.customIcon.dest}"`
          );
          updated = updated.replace(
            'href="/icons/apple-touch-icon.png"',
            `href="/${config.customIcon.pngs[0].dest}"`
          );
        }
        return updated;
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const icon = icons.find(({ dest }) => req.url?.split("?")[0] === `/${dest}`);
        if (!icon) return next();
        res.setHeader("Content-Type", icon.dest.endsWith(".svg") ? "image/svg+xml" : "image/png");
        res.end(readFileSync(resolve(webDir, icon.source)));
      });
    },
    generateBundle() {
      if (config.portal === "public") {
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: readFileSync(resolve(webDir, "src/portals/public/sw.js")),
        });
      }
      for (const icon of icons) {
        this.emitFile({
          type: "asset",
          fileName: icon.dest,
          source: readFileSync(resolve(webDir, icon.source)),
        });
      }
    },
    writeBundle(options) {
      const outDir = options?.dir || resolve(webDir, config.outDir);
      if (config.noindex) {
        const headersPath = resolve(outDir, "_headers");
        if (existsSync(headersPath)) {
          const existing = readFileSync(headersPath, "utf8");
          if (!/x-robots-tag:\s*noindex/i.test(existing)) {
            const next = /^\/\*\s*$/m.test(existing)
              ? existing.replace(/^(\/\*\s*)$/m, "$1\n  X-Robots-Tag: noindex, nofollow")
              : `${existing.trimEnd()}\n  X-Robots-Tag: noindex, nofollow\n`;
            writeFileSync(headersPath, next, "utf8");
          }
        }
      }
      if (config.portal !== "all" && config.portal !== "public") {
        writeFileSync(
          resolve(outDir, "_worker.js"),
          buildPortalEdgeWorkerSource({
            portal: config.portal,
            prodApiUpstreamOrigin: process.env.PORTAL_API_UPSTREAM_ORIGIN ?? "",
            previewApiUpstreamOrigin: process.env.PORTAL_PREVIEW_API_UPSTREAM_ORIGIN ?? "",
            expectedOrigin: process.env.PORTAL_SITE_ORIGIN ?? "",
          }),
          "utf8"
        );
        writeFileSync(
          resolve(outDir, "_routes.json"),
          `${JSON.stringify(buildPortalRoutesJson({ portal: config.portal }), null, 2)}\n`,
          "utf8"
        );
      }
    },
  };
}
