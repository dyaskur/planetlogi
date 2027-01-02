import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import type { PortalBuildConfig } from "./scripts/portal-build-config.mjs";
import {
  createPortalBuildPlugin,
  getActivePortalBuildConfig,
} from "./scripts/portal-vite-plugin.mjs";

const portalConfig = getActivePortalBuildConfig();

function createPwaPlugin(config: PortalBuildConfig) {
  if (config.portal === "all") {
    return VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/planetlogi-icon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "PlanetLogi — Cosmic Math Adventures",
        short_name: "PlanetLogi",
        description:
          "Galaxy-themed bilingual elementary math learning platform for Grades 1–6.",
        theme_color: "#0B1026",
        background_color: "#0B1026",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "/icons/apple-touch-icon.png",
            sizes: "180x180",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/planetlogi-icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        globIgnores: ["**/recordings.*.js"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/audio\//, /^\/(?:en|id)(?:\/landing)?(?:\.html)?\/?$/],
      },
    });
  }

  if (!config.pwa || !config.manifest || !config.cacheId || !config.customIcon) {
    return null;
  }

  return VitePWA({
    registerType: "autoUpdate",
    includeAssets: [config.customIcon.dest, ...config.customIcon.pngs.map((png) => png.dest)],
    manifest: {
      id: config.manifest.id,
      name: config.manifest.name,
      short_name: config.manifest.short_name,
      description: config.description,
      theme_color: "#0B1026",
      background_color: "#0B1026",
      display: "standalone",
      orientation: "any",
      start_url: config.manifest.start_url,
      scope: config.manifest.scope,
      icons: [
        ...config.customIcon.pngs.map((png) => ({
          src: `/${png.dest}`,
          sizes: `${png.size}x${png.size}`,
          type: "image/png",
          purpose: "any" as const,
        })),
        {
          src: `/${config.manifest.iconFile}`,
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any maskable",
        },
      ],
    },
    workbox: {
      cacheId: config.cacheId,
      cleanupOutdatedCaches: true,
      globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      globIgnores: ["icons/planetlogi-icon.svg", "icons/apple-touch-icon.png", "_worker.js", "**/recordings.*.js"],
      navigateFallback: "/index.html",
      navigateFallbackDenylist: [/^\/api\//, /^\/audio\//],
    },
  });
}

const pwaPlugin = createPwaPlugin(portalConfig);

export default defineConfig({
  cacheDir:
    portalConfig.portal === "all"
      ? "node_modules/.vite"
      : `node_modules/.vite-${portalConfig.portal}`,
  ...(portalConfig.portal !== "all"
    ? {
        define: {
          "import.meta.env.VITE_API_BASE_URL": "undefined",
        },
      }
    : {}),
  plugins: [
    ...(portalConfig.portal !== "all" ? [createPortalBuildPlugin(portalConfig)] : []),
    react(),
    tailwindcss(),
    ...(pwaPlugin ? [pwaPlugin] : []),
  ],
  build: {
    outDir: portalConfig.outDir,
  },
  server: {
    host: portalConfig.devHost,
    port: portalConfig.devPort,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
});
