import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

export default function adminGlobalSetup(): void {
  const repoRoot = resolve(__dirname, "../..");
  const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  execFileSync(pnpmCmd, ["--filter", "@planetlogi/admin", "build"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
}
