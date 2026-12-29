import { defineConfig, devices } from "@playwright/test";

const port = process.env.E2E_PORT ?? "5173";
const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? `http://localhost:${port}`;
const adminHost = process.env.E2E_ADMIN_HOST ?? "127.0.0.1";
const adminPort = process.env.E2E_ADMIN_PORT ?? "5174";
const configuredAdminOrigin = (
  process.env.E2E_ADMIN_BASE_URL ??
  process.env.VITE_ADMIN_URL ??
  `http://${adminHost}:${adminPort}`
).replace(/\/+$/, "");
const liveApi = process.env.E2E_LIVE_API === "1";

const webServers = externalBaseUrl
  ? undefined
  : [
      {
        command: `pnpm --filter @planetlogi/web exec vite --port ${port} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          ...process.env,
          VITE_ADMIN_URL: configuredAdminOrigin,
        },
      },
      ...(liveApi && !process.env.E2E_ADMIN_BASE_URL
        ? [
            {
              command: `pnpm --filter @planetlogi/admin exec vite --host ${adminHost} --port ${adminPort} --strictPort`,
              url: configuredAdminOrigin,
              reuseExistingServer: !process.env.CI,
              timeout: 120_000,
            },
          ]
        : []),
    ];

export default defineConfig({
  testDir: ".",
  testIgnore: /admin-(app|cms-durable|session-isolation)\.spec\.ts/,
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  ...(webServers ? { webServer: webServers } : {}),
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...(process.env.E2E_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } } : {}) } },
    { name: "chromium-tablet", use: { ...devices["iPad (gen 7)"], browserName: "chromium", defaultBrowserType: "chromium", ...(process.env.E2E_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } } : {}) } },
    { name: "webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
});
