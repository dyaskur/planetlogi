import { defineConfig, devices } from "@playwright/test";

const combinedPort = process.env.E2E_WEB_PORT ?? "5173";
const publicPort = process.env.E2E_PUBLIC_PORT ?? "5175";
const studentPort = process.env.E2E_STUDENT_PORT ?? "5176";
const parentPort = process.env.E2E_PARENT_PORT ?? "5177";
const teacherPort = process.env.E2E_TEACHER_PORT ?? "5178";

const servers = [
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host localhost --port ${combinedPort} --strictPort --outDir dist --bypass-lock`,
    url: `http://localhost:${combinedPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host localhost --port ${publicPort} --strictPort --outDir dist-portals/public --bypass-lock`,
    url: `http://localhost:${publicPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host localhost --port ${studentPort} --strictPort --outDir dist-portals/student --bypass-lock`,
    url: `http://localhost:${studentPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host localhost --port ${parentPort} --strictPort --outDir dist-portals/parent --bypass-lock`,
    url: `http://localhost:${parentPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host localhost --port ${teacherPort} --strictPort --outDir dist-portals/teacher --bypass-lock`,
    url: `http://localhost:${teacherPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
];

export default defineConfig({
  testDir: ".",
  testMatch: /portal-entries\.spec\.ts/,
  globalSetup: "./family-global-setup.ts",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: {
    trace: "on-first-retry",
  },
  webServer: servers,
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
      use: {
        ...devices["iPhone 13"],
        viewport: { width: 375, height: 812 },
      },
    },
  ],
});
