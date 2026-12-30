import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const repoRoot = resolve(__dirname, "..", "..");

function runPnpm(args: string[]) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && npmExecPath.toLowerCase().endsWith(".cjs")) {
    const result = spawnSync(process.execPath, [npmExecPath, ...args], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`pnpm ${args.join(" ")} exited with status ${result.status}`);
    }
    return;
  }
  if (process.platform === "win32") {
    const result = spawnSync(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", `pnpm ${args.join(" ")}`],
      { cwd: repoRoot, stdio: "inherit" }
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`pnpm ${args.join(" ")} exited with status ${result.status}`);
    }
    return;
  }
  const result = spawnSync("pnpm", args, { cwd: repoRoot, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`pnpm ${args.join(" ")} exited with status ${result.status}`);
  }
}

export default function familyGlobalSetup() {
  if (process.env.E2E_SKIP_PORTAL_BUILD === "1") return;
  runPnpm(["build:portals"]);
  runPnpm(["--filter", "@planetlogi/web", "build"]);
}
