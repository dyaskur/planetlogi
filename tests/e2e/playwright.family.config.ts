import { defineConfig, devices } from "@playwright/test";

const combinedHost = process.env.E2E_WEB_HOST ?? "localhost";
const publicHost = process.env.E2E_PUBLIC_HOST ?? "public.localhost";
const studentHost = process.env.E2E_STUDENT_HOST ?? "learn.localhost";
const parentHost = process.env.E2E_PARENT_HOST ?? "parent.localhost";
const teacherHost = process.env.E2E_TEACHER_HOST ?? "teacher.localhost";

const combinedPort = process.env.E2E_WEB_PORT ?? "5173";
const publicPort = process.env.E2E_PUBLIC_PORT ?? "5175";
const studentPort = process.env.E2E_STUDENT_PORT ?? "5176";
const parentPort = process.env.E2E_PARENT_PORT ?? "5177";
const teacherPort = process.env.E2E_TEACHER_PORT ?? "5178";

const servers = [
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host ${combinedHost} --port ${combinedPort} --strictPort --outDir dist --bypass-lock`,
    url: `http://${combinedHost}:${combinedPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host ${publicHost} --port ${publicPort} --strictPort --outDir dist-portals/public --bypass-lock`,
    url: `http://${publicHost}:${publicPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host ${studentHost} --port ${studentPort} --strictPort --outDir dist-portals/student --bypass-lock`,
    url: `http://${studentHost}:${studentPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host ${parentHost} --port ${parentPort} --strictPort --outDir dist-portals/parent --bypass-lock`,
    url: `http://${parentHost}:${parentPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  {
    command: `pnpm --filter @planetlogi/web exec vite preview --host ${teacherHost} --port ${teacherPort} --strictPort --outDir dist-portals/teacher --bypass-lock`,
    url: `http://${teacherHost}:${teacherPort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
];

export default defineConfig({
  testDir: ".",
  testMatch: /(academy-worked-examples|portal-entries|parent-pilot|portal-move|school-teacher|teacher-portal)\.spec\.ts/,
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: {
    // school-teacher.spec.ts uses relative paths, so here it exercises the teacher portal.
    baseURL: `http://${teacherHost}:${teacherPort}`,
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
