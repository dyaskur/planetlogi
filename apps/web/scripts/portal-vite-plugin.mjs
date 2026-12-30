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
  const iconSourcePath = config.customIcon ? resolve(webDir, config.customIcon.source) : null;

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
        }
        return updated;
      },
    },
    configureServer(server) {
      if (!config.customIcon || !iconSourcePath) return;
      const urlPath = `/${config.customIcon.dest}`;
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] === urlPath) {
          res.setHeader("Content-Type", "image/svg+xml");
          res.end(readFileSync(iconSourcePath));
          return;
        }
        next();
      });
    },
    generateBundle() {
      if (!config.customIcon || !iconSourcePath) return;
      this.emitFile({
        type: "asset",
        fileName: config.customIcon.dest,
        source: readFileSync(iconSourcePath),
      });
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
