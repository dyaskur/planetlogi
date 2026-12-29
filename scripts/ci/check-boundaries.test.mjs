import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkBoundaries } from "./check-boundaries.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "planetlogi-boundaries-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(name, content) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  put("apps/web/package.json", '{"name":"@planetlogi/web"}');
  put("apps/web/src/session.ts", "export const session = {};");
  put("apps/admin/package.json", '{"name":"@planetlogi/admin"}');
  put("apps/admin/tsconfig.json", JSON.stringify({
    compilerOptions: { paths: { "web/*": ["../web/src/*"] } },
  }));
  put("packages/ui/package.json", JSON.stringify({
    name: "@planetlogi/ui", exports: { ".": "./index.ts", "./button": "./src/button.ts" },
  }));
  put("packages/ui/src/button.ts", "export const button = {};");
  return { root, put };
}

test("allows local modules, external libraries and public workspace exports", (t) => {
  const { root, put } = fixture(t);
  put("apps/admin/index.ts", [
    'import "./local";',
    'import "react";',
    'import "@planetlogi/ui";',
    'export { button } from "@planetlogi/ui/button";',
    '// import "@planetlogi/web";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), []);
});

test("reports cross-app imports by package name, relative path and TS alias", (t) => {
  const { root, put } = fixture(t);
  put("apps/admin/index.tsx", [
    'import type { User } from "@planetlogi/web";',
    'const lazy = () => import("../web/src/session");',
    'export * from "web/session";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/admin/index.tsx:1 @planetlogi/web — cannot import another app",
    "apps/admin/index.tsx:2 ../web/src/session — cannot import another app",
    "apps/admin/index.tsx:3 web/session — cannot import another app",
  ]);
});

test("rejects private package imports and package dependencies on apps", (t) => {
  const { root, put } = fixture(t);
  put("apps/web/private.ts", [
    'import "@planetlogi/ui/src/button";',
    'const button = require("../../packages/ui/src/button");',
  ].join("\n"));
  put("packages/ui/index.ts", 'type Session = import("../../apps/web/src/session").Session;');
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/private.ts:1 @planetlogi/ui/src/button — private package path",
    "apps/web/private.ts:2 ../../packages/ui/src/button — use the public package export",
    "packages/ui/index.ts:1 ../../apps/web/src/session — cannot import another app",
  ]);
});

test("checks stylesheet imports without treating Tailwind sources as imports", (t) => {
  const { root, put } = fixture(t);
  put("apps/web/theme.css", [
    '@source "../../packages/ui/src";',
    '/* @import "@planetlogi/ui/private.css"; */',
    '@import "@planetlogi/ui/src/private.css";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/theme.css:3 @planetlogi/ui/src/private.css — private package path",
  ]);
});
