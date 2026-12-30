// Verify apps/admin and its consumed workspace packages install, pass boundaries/i18n/lint/tests,
// build, and pass dist validation in a temporary workspace without apps/web or packages/brain-games.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const ADMIN_WORKSPACE_PACKAGES = [
  "packages/api-client",
  "packages/auth",
  "packages/config",
  "packages/i18n",
  "packages/ui",
];

const EXCLUDED_DIRS = new Set([
  "node_modules",
  "dist",
  ".turbo",
  "coverage",
  "dev-dist",
  ".git",
]);

const STAGED_CI_SCRIPTS = [
  "scripts/ci/check-boundaries.mjs",
  "scripts/ci/check-boundaries.test.mjs",
  "scripts/ci/validate-admin-deploy.mjs",
  "scripts/ci/validate-admin-deploy.test.mjs",
  "scripts/ci/measure-page-sizes.mjs",
];

function shouldCopyPath(sourcePath) {
  return !EXCLUDED_DIRS.has(basename(sourcePath));
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

export function assertDeclaredAdminIndependence(repoRoot) {
  const adminPkg = readJson(join(repoRoot, "apps/admin/package.json"));
  const forbiddenNames = new Set(["@planetlogi/web", "@planetlogi/brain-games"]);
  const depSections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
  for (const section of depSections) {
    const deps = adminPkg[section];
    if (!deps || typeof deps !== "object") continue;
    for (const name of Object.keys(deps)) {
      if (forbiddenNames.has(name)) {
        throw new Error(`apps/admin/package.json declares forbidden ${section} entry: ${name}`);
      }
      if (name.startsWith("@planetlogi/")) {
        const pkgFolder = `packages/${name.slice("@planetlogi/".length)}`;
        const pkgJsonPath = join(repoRoot, pkgFolder, "package.json");
        if (!existsSync(pkgJsonPath)) {
          throw new Error(`Workspace package ${name} imported by apps/admin not found at ${pkgFolder}`);
        }
        const pkgJson = readJson(pkgJsonPath);
        if (!pkgJson.exports || (typeof pkgJson.exports === "object" && Object.keys(pkgJson.exports).length === 0)) {
          throw new Error(`Workspace package ${name} must declare explicit package.json exports`);
        }
      }
    }
  }
}

function extractLockfileImporterKey(line) {
  const match = /^  ('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^:\s][^:]*):(?:\s.*)?$/.exec(line);
  if (!match) return null;
  const raw = match[1];
  if (raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  if (raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  return raw.trim();
}

export function listLockfileImporters(lockfileText) {
  const importers = [];
  let inImporters = false;
  for (const line of lockfileText.split(/\r?\n/)) {
    if (/^[^#\s]/.test(line)) {
      inImporters = line.trim() === "importers:";
      continue;
    }
    if (!inImporters) continue;
    const key = extractLockfileImporterKey(line);
    if (key !== null) importers.push(key);
  }
  return importers;
}

export function pruneLockfileImporters(
  lockfileText,
  omittedImporters = new Set(["apps/web", "packages/brain-games"])
) {
  const eol = lockfileText.includes("\r\n") ? "\r\n" : "\n";
  const lines = lockfileText.split(/\r?\n/);
  const out = [];
  let inImporters = false;
  let skippingImporter = false;

  for (const line of lines) {
    if (/^[^#\s]/.test(line)) {
      inImporters = line.trim() === "importers:";
      skippingImporter = false;
      out.push(line);
      continue;
    }
    if (inImporters) {
      const key = extractLockfileImporterKey(line);
      if (key !== null) {
        skippingImporter = omittedImporters.has(key);
        if (!skippingImporter) out.push(line);
        continue;
      }
      if (skippingImporter) continue;
    }
    out.push(line);
  }
  return out.join(eol);
}

export function stageAdminOnlyWorkspace(repoRoot, targetDir) {
  assertDeclaredAdminIndependence(repoRoot);

  mkdirSync(join(targetDir, "apps"), { recursive: true });
  mkdirSync(join(targetDir, "packages"), { recursive: true });
  mkdirSync(join(targetDir, "scripts/ci"), { recursive: true });

  for (const rootFile of [".gitignore", "package.json", "turbo.json"]) {
    cpSync(join(repoRoot, rootFile), join(targetDir, rootFile));
  }
  const prunedLockfile = pruneLockfileImporters(
    readFileSync(join(repoRoot, "pnpm-lock.yaml"), "utf8")
  );
  writeFileSync(join(targetDir, "pnpm-lock.yaml"), prunedLockfile, "utf8");
  writeFileSync(
    join(targetDir, "pnpm-workspace.yaml"),
    ['packages:', '  - "apps/admin"', '  - "packages/*"', ""].join("\n"),
    "utf8"
  );

  cpSync(join(repoRoot, "apps/admin"), join(targetDir, "apps/admin"), {
    recursive: true,
    filter: shouldCopyPath,
  });
  for (const pkgPath of ADMIN_WORKSPACE_PACKAGES) {
    cpSync(join(repoRoot, pkgPath), join(targetDir, pkgPath), {
      recursive: true,
      filter: shouldCopyPath,
    });
  }
  for (const scriptPath of STAGED_CI_SCRIPTS) {
    cpSync(join(repoRoot, scriptPath), join(targetDir, scriptPath));
  }

  if (existsSync(join(targetDir, "apps/web"))) {
    throw new Error("Independent admin workspace must not contain apps/web");
  }
  if (existsSync(join(targetDir, "packages/brain-games"))) {
    throw new Error("Independent admin workspace must not contain packages/brain-games");
  }
}

function runPnpm(args, cwd, capture = false) {
  const isWindows = process.platform === "win32";
  const command = isWindows ? (process.env.ComSpec || "cmd.exe") : "pnpm";
  const commandArgs = isWindows ? ["/d", "/s", "/c", "pnpm", ...args] : args;
  return execFileSync(command, commandArgs, {
    cwd,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });
}

function parseTrailingJson(output) {
  const start = output.indexOf("{");
  if (start === -1) {
    throw new Error(`Expected JSON output from measure:admin, got:\n${output}`);
  }
  return JSON.parse(output.slice(start));
}

export function verifyAdminIndependent({ repoRoot = process.cwd(), keepTemp = false } = {}) {
  const tempDir = mkdtempSync(join(tmpdir(), "planetlogi-admin-indep-"));
  try {
    stageAdminOnlyWorkspace(repoRoot, tempDir);
    runPnpm(["install", "--offline", "--frozen-lockfile"], tempDir);
    runPnpm(["check:admin"], tempDir);
    execFileSync(process.execPath, ["scripts/ci/validate-admin-deploy.mjs", "--check-dist"], {
      cwd: tempDir,
      stdio: "inherit",
    });
    const measureOutput = runPnpm(["measure:admin"], tempDir, true);
    const bundle = parseTrailingJson(measureOutput);

    if (bundle.pwaAssetsEmitted !== false) {
      throw new Error(`Expected pwaAssetsEmitted === false, got ${String(bundle.pwaAssetsEmitted)}`);
    }
    if (!Array.isArray(bundle.forbiddenModules) || bundle.forbiddenModules.length > 0) {
      throw new Error(`Expected zero forbidden modules, got ${JSON.stringify(bundle.forbiddenModules)}`);
    }
    const expectedNamespaces = ["auth", "common", "teacher-admin"];
    if (JSON.stringify(bundle.i18nNamespaces) !== JSON.stringify(expectedNamespaces)) {
      throw new Error(
        `Unexpected i18n namespaces in admin build: expected ${JSON.stringify(expectedNamespaces)}, got ${JSON.stringify(bundle.i18nNamespaces)}`
      );
    }

    return {
      appsWebPresent: false,
      brainGamesPresent: false,
      packages: ["apps/admin", ...ADMIN_WORKSPACE_PACKAGES],
      bundle,
      ...(keepTemp ? { tempDir } : {}),
    };
  } finally {
    if (!keepTemp) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const summary = verifyAdminIndependent({
    keepTemp: process.argv.includes("--keep-temp"),
  });
  console.log(JSON.stringify(summary, null, 2));
}
