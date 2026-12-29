import { defineConfig, devices } from "@playwright/test";

const port = process.env.E2E_PORT ?? "5173";
const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? `http://localhost:${port}`;

export default defineConfig({
  testDir: ".",
  testIgnore: /admin-(app|cms-durable|session-isolation)\.spec\.ts/,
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
          command: `pnpm --filter @planetlogi/web exec vite --port ${port} --strictPort`,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...(process.env.E2E_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } } : {}) } },
    { name: "chromium-tablet", use: { ...devices["iPad (gen 7)"], browserName: "chromium", defaultBrowserType: "chromium", ...(process.env.E2E_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } } : {}) } },
    { name: "webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
});
