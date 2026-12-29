import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

export default function adminGlobalSetup(): void {
  const repoRoot = resolve(__dirname, "../..");
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && npmExecPath.toLowerCase().endsWith(".cjs")) {
    execFileSync(process.execPath, [npmExecPath, "--filter", "@planetlogi/admin", "build"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    return;
  }
  if (process.platform === "win32") {
    execFileSync(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", "pnpm --filter @planetlogi/admin build"],
      { cwd: repoRoot, stdio: "inherit" }
    );
    return;
  }
  execFileSync("pnpm", ["--filter", "@planetlogi/admin", "build"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
}
