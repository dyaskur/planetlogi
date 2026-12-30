import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { checkBoundaries } from "./check-boundaries.mjs";
import {
  ADMIN_WORKSPACE_PACKAGES,
  pruneLockfileImporters,
  stageAdminOnlyWorkspace,
} from "./verify-admin-independent.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "../..");

test("stageAdminOnlyWorkspace stages admin and its 5 workspace packages without apps/web or brain-games", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "planetlogi-admin-stage-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  stageAdminOnlyWorkspace(REPO_ROOT, tempDir);

  assert.equal(existsSync(join(tempDir, "apps/web")), false);
  assert.equal(existsSync(join(tempDir, "packages/brain-games")), false);
  assert.equal(existsSync(join(tempDir, "apps/admin/package.json")), true);
  for (const pkgPath of ADMIN_WORKSPACE_PACKAGES) {
    assert.equal(existsSync(join(tempDir, pkgPath, "package.json")), true, pkgPath);
  }

  const workspaceYaml = readFileSync(join(tempDir, "pnpm-workspace.yaml"), "utf8");
  assert.match(workspaceYaml, /"apps\/admin"/);
  assert.doesNotMatch(workspaceYaml, /apps\/web/);
  const rootLockfile = readFileSync(join(REPO_ROOT, "pnpm-lock.yaml"), "utf8");
  const lockfile = readFileSync(join(tempDir, "pnpm-lock.yaml"), "utf8");
  assert.match(lockfile, /^  apps\/admin:$/m);
  assert.doesNotMatch(lockfile, /^  apps\/web:$/m);
  assert.doesNotMatch(lockfile, /^  packages\/brain-games:$/m);
  for (const pkgPath of ADMIN_WORKSPACE_PACKAGES) {
    const pattern = new RegExp(`^  ${pkgPath}:$`, "m");
    if (pattern.test(rootLockfile)) {
      assert.match(lockfile, pattern, pkgPath);
    }
  }
  assert.deepEqual(checkBoundaries(tempDir), []);
});

test("pruneLockfileImporters removes quoted and unquoted omitted importers without altering other sections", () => {
  const input = [
    "lockfileVersion: '9.0'",
    "importers:",
    "  .:",
    "    devDependencies: {}",
    "  apps/admin:",
    "    dependencies: {}",
    "  'apps/web':",
    "    dependencies:",
    "      react: 19.3.1",
    '  "packages/brain-games":',
    "    dependencies:",
    "      lucide-react: 1.82.0",
    "  packages/ui:",
    "    dependencies: {}",
    "packages:",
    "  apps/web:",
    "    resolution: {}",
    "",
  ].join("\n");

  const output = pruneLockfileImporters(input);
  assert.match(output, /^  \.:$/m);
  assert.match(output, /^  apps\/admin:$/m);
  assert.match(output, /^  packages\/ui:$/m);
  assert.doesNotMatch(output, /^  'apps\/web':$/m);
  assert.doesNotMatch(output, /^  "packages\/brain-games":$/m);
  assert.match(output, /^packages:\n  apps\/web:\n    resolution: \{\}$/m);
});

test("checkBoundaries rejects forbidden cross-app and private package imports in staged admin workspace", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "planetlogi-admin-boundary-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  stageAdminOnlyWorkspace(REPO_ROOT, tempDir);

  const fixturePath = join(tempDir, "apps/admin/src/forbidden-fixture.ts");
  writeFileSync(
    fixturePath,
    [
      'import "@planetlogi/ui/src/components/GalaxyButton";',
      'import "../../web/src/router";',
    ].join("\n"),
    "utf8"
  );

  const errors = checkBoundaries(tempDir);
  assert.ok(
    errors.some(
      (line) =>
        line.startsWith("apps/admin/src/forbidden-fixture.ts:1 ") &&
        line.includes("private package path")
    ),
    `expected private package error, got: ${JSON.stringify(errors)}`
  );
  assert.ok(
    errors.some(
      (line) =>
        line.startsWith("apps/admin/src/forbidden-fixture.ts:2 ") &&
        line.includes("cannot import another app")
    ),
    `expected cross-app relative path error even without apps/web on disk, got: ${JSON.stringify(errors)}`
  );
});

test("checkBoundaries rejects cross-app imports when apps/web exists in an isolated monorepo", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "planetlogi-admin-crossapp-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  stageAdminOnlyWorkspace(REPO_ROOT, tempDir);
  mkdirSync(join(tempDir, "apps/web"), { recursive: true });
  writeFileSync(join(tempDir, "apps/web/package.json"), '{"name":"@planetlogi/web"}\n', "utf8");
  writeFileSync(
    join(tempDir, "apps/admin/src/forbidden-fixture.ts"),
    [
      'import "@planetlogi/web";',
      'import "@planetlogi/ui/src/components/GalaxyButton";',
    ].join("\n"),
    "utf8"
  );

  const errors = checkBoundaries(tempDir);
  assert.ok(
    errors.some(
      (line) =>
        line.startsWith("apps/admin/src/forbidden-fixture.ts:1 ") &&
        line.includes("cannot import another app")
    ),
    `expected cross-app error, got: ${JSON.stringify(errors)}`
  );
  assert.ok(
    errors.some(
      (line) =>
        line.startsWith("apps/admin/src/forbidden-fixture.ts:2 ") &&
        line.includes("private package path")
    ),
    `expected private package error, got: ${JSON.stringify(errors)}`
  );
});
