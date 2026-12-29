import { defineConfig, devices } from "@playwright/test";
import { getAdminBaseUrl, getWebBaseUrl } from "./e2eOrigins";

const host = process.env.E2E_ADMIN_HOST ?? "127.0.0.1";
const port = process.env.E2E_ADMIN_PORT ?? "5174";
const externalBaseUrl = process.env.E2E_ADMIN_BASE_URL;
const baseURL = getAdminBaseUrl();
const webPort = process.env.E2E_WEB_PORT ?? process.env.E2E_PORT ?? "5173";
const externalWebBaseUrl = process.env.E2E_WEB_BASE_URL ?? process.env.E2E_BASE_URL;
const webBaseURL = getWebBaseUrl();
const liveApi = process.env.E2E_LIVE_API === "1";

const webServers = externalBaseUrl
  ? undefined
  : [
      {
        command: `pnpm --filter @planetlogi/admin exec vite --host ${host} --port ${port} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
      ...(liveApi && !externalWebBaseUrl
        ? [
            {
              command: `pnpm --filter @planetlogi/web exec vite --port ${webPort} --strictPort`,
              url: webBaseURL,
              reuseExistingServer: !process.env.CI,
              timeout: 120_000,
              env: {
                ...process.env,
                VITE_ADMIN_URL: baseURL,
              },
            },
          ]
        : []),
    ];

export default defineConfig({
  testDir: ".",
  testMatch: /admin-(app|cms-durable|session-isolation)\.spec\.ts/,
  globalSetup: "./admin-global-setup.ts",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  ...(webServers ? { webServer: webServers } : {}),
  projects: [
    {
      name: "chromium-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        ...(process.env.E2E_CHROMIUM_PATH
          ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } }
          : {}),
      },
    },
    {
      name: "chromium-tablet",
      use: {
        ...devices["iPad (gen 7)"],
        browserName: "chromium",
        defaultBrowserType: "chromium",
        ...(process.env.E2E_CHROMIUM_PATH
          ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } }
          : {}),
      },
    },
    {
      name: "webkit-mobile",
      use: { ...devices["iPhone 13"] },
    },
  ],
});
