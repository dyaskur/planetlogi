#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const skipBuild = process.env.E2E_SKIP_PORTAL_BUILD === "1" || args.includes("--list");

function runPnpm(pnpmArgs) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && npmExecPath.toLowerCase().endsWith(".cjs")) {
    const result = spawnSync(process.execPath, [npmExecPath, ...pnpmArgs], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
    return;
  }
  if (process.platform === "win32") {
    const result = spawnSync(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", `pnpm ${pnpmArgs.join(" ")}`],
      { cwd: repoRoot, stdio: "inherit" }
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
    return;
  }
  const result = spawnSync("pnpm", pnpmArgs, {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!skipBuild) {
  runPnpm(["build:portals"]);
  // The combined build ships production links only, so its specs intercept these hosts.
  process.env.VITE_STUDENT_URL = "https://learn.planetlogi.example";
  process.env.VITE_TEACHER_URL = "https://teacher.planetlogi.example";
  runPnpm(["--filter", "@planetlogi/web", "build"]);
}

runPnpm(["exec", "playwright", "test", "--config", "tests/e2e/playwright.family.config.ts", ...args]);
