import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { checkBoundaries } from "./check-boundaries.mjs";
import {
  ADMIN_WORKSPACE_PACKAGES,
  assertDeclaredAdminIndependence,
  listLockfileImporters,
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
  const lockfile = readFileSync(join(tempDir, "pnpm-lock.yaml"), "utf8");
  assert.deepEqual(listLockfileImporters(lockfile), [
    ".",
    "apps/admin",
    ...ADMIN_WORKSPACE_PACKAGES,
  ]);
  assert.match(lockfile, /^  packages\/config: \{\}$/m);
  assert.deepEqual(checkBoundaries(tempDir), []);
});

test("pruneLockfileImporters handles inline empty mappings and quoted or unquoted omitted importers", () => {
  const input = [
    "lockfileVersion: '9.0'",
    "importers:",
    "  .:",
    "    devDependencies: {}",
    "  apps/admin:",
    "    dependencies: {}",
    "  'apps/web': {}",
    '  "packages/brain-games":',
    "    dependencies:",
    "      lucide-react: 1.82.0",
    "  packages/config: {}",
    "  packages/ui:",
    "    dependencies: {}",
    "packages:",
    "  apps/web:",
    "    resolution: {}",
    "",
  ].join("\n");

  const output = pruneLockfileImporters(input);
  assert.deepEqual(listLockfileImporters(output), [
    ".",
    "apps/admin",
    "packages/config",
    "packages/ui",
  ]);
  assert.match(output, /^  packages\/config: \{\}$/m);
  assert.doesNotMatch(output, /^  'apps\/web': \{\}$/m);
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

test("assertDeclaredAdminIndependence rejects forbidden dependencies and missing package exports", (t) => {
  const makeRoot = (adminPkg, uiPkg = { name: "@planetlogi/ui", exports: { ".": "./src/index.ts" } }) => {
    const dir = mkdtempSync(join(tmpdir(), "planetlogi-admin-indep-guard-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "apps/admin"), { recursive: true });
    mkdirSync(join(dir, "packages/ui"), { recursive: true });
    writeFileSync(join(dir, "apps/admin/package.json"), JSON.stringify(adminPkg), "utf8");
    writeFileSync(join(dir, "packages/ui/package.json"), JSON.stringify(uiPkg), "utf8");
    return dir;
  };

  assert.doesNotThrow(() =>
    assertDeclaredAdminIndependence(
      makeRoot({ name: "@planetlogi/admin", dependencies: { "@planetlogi/ui": "workspace:*" } })
    )
  );
  assert.throws(
    () =>
      assertDeclaredAdminIndependence(
        makeRoot({ name: "@planetlogi/admin", dependencies: { "@planetlogi/web": "workspace:*" } })
      ),
    /forbidden dependencies entry: @planetlogi\/web/
  );
  assert.throws(
    () =>
      assertDeclaredAdminIndependence(
        makeRoot({
          name: "@planetlogi/admin",
          devDependencies: { "@planetlogi/brain-games": "workspace:*" },
        })
      ),
    /forbidden devDependencies entry: @planetlogi\/brain-games/
  );
  assert.throws(
    () =>
      assertDeclaredAdminIndependence(
        makeRoot(
          { name: "@planetlogi/admin", dependencies: { "@planetlogi/ui": "workspace:*" } },
          { name: "@planetlogi/ui" }
        )
      ),
    /must declare explicit package\.json exports/
  );
  assert.throws(
    () =>
      assertDeclaredAdminIndependence(
        makeRoot(
          { name: "@planetlogi/admin", dependencies: { "@planetlogi/ui": "workspace:*" } },
          { name: "@planetlogi/ui", exports: {} }
        )
      ),
    /must declare explicit package\.json exports/
  );
});
