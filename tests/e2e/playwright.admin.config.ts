import { defineConfig, devices } from "@playwright/test";

const host = process.env.E2E_ADMIN_HOST ?? "127.0.0.1";
const port = process.env.E2E_ADMIN_PORT ?? "5174";
const externalBaseUrl = process.env.E2E_ADMIN_BASE_URL;
const baseURL = externalBaseUrl ?? `http://${host}:${port}`;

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
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: `pnpm --filter @planetlogi/admin exec vite --host ${host} --port ${port} --strictPort`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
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
