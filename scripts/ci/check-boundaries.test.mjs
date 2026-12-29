import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  function link(target, path) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    symlinkSync(target, file, "dir");
  }
  put("apps/web/package.json", '{"name":"@planetlogi/web"}');
  put("apps/web/src/session.ts", "export const session = {};");
  put("apps/admin/package.json", '{"name":"@planetlogi/admin"}');
  put("apps/admin/tsconfig.json", JSON.stringify({
    compilerOptions: { paths: { "web/*": ["../web/src/*"] } },
  }));
  put("packages/ui/package.json", JSON.stringify({
    name: "@planetlogi/ui", exports: { ".": "./index.ts", "./button": "./src/button.ts", "./tokens.css": "./src/tokens.css" },
  }));
  put("packages/ui/src/button.ts", "export const button = {};");
  put("packages/ui/src/tokens.css", ":root {}");
  return { root, put, link };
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
    'const resolved = require.resolve("../../packages/ui/src/button");',
  ].join("\n"));
  put("packages/ui/index.ts", 'type Session = import("../../apps/web/src/session").Session;');
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/private.ts:1 @planetlogi/ui/src/button — private package path",
    "apps/web/private.ts:2 ../../packages/ui/src/button — use the public package export",
    "apps/web/private.ts:3 ../../packages/ui/src/button — use the public package export",
    "packages/ui/index.ts:1 ../../apps/web/src/session — cannot import another app",
  ]);
});

test("checks stylesheet imports including unquoted url() without treating Tailwind sources as imports", (t) => {
  const { root, put } = fixture(t);
  put("apps/web/theme.css", [
    '@source "../../packages/ui/src";',
    '/* @import "@planetlogi/ui/private.css"; */',
    '@import "@planetlogi/ui/tokens.css";',
    '@import "@planetlogi/ui/src/private.css";',
    '@import url(../../packages/ui/src/private.css);',
    '@import url("../../packages/ui/src/private.css");',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/theme.css:4 @planetlogi/ui/src/private.css — private package path",
    "apps/web/theme.css:5 ../../packages/ui/src/private.css — use the public package export",
    "apps/web/theme.css:6 ../../packages/ui/src/private.css — use the public package export",
  ]);
});

test("resolves workspace symlinks so node_modules traversal cannot bypass exports", (t) => {
  const { root, put, link } = fixture(t);
  link("../../../../packages/ui", "apps/web/node_modules/@planetlogi/ui");
  put("apps/web/src/main.ts", [
    'import "@planetlogi/ui";',
    'import "@planetlogi/ui/button";',
    'import "../node_modules/@planetlogi/ui/src/button";',
    'import "../node_modules/@planetlogi/ui/src/nonexistent";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/main.ts:3 ../node_modules/@planetlogi/ui/src/button — use the public package export",
    "apps/web/src/main.ts:4 ../node_modules/@planetlogi/ui/src/nonexistent — use the public package export",
  ]);
});

test("validates TypeScript path aliases even when they shadow public package names", (t) => {
  const { root, put } = fixture(t);
  put("packages/games/package.json", '{"name":"@planetlogi/games"}');
  put("packages/games/tsconfig.json", JSON.stringify({
    compilerOptions: {
      paths: {
        "@planetlogi/ui": ["../../apps/web/src/session.ts"],
        "@planetlogi/ui/button": ["../ui/src/private.ts"],
      },
    },
  }));
  put("packages/games/src/index.ts", [
    'import "@planetlogi/ui";',
    'import "@planetlogi/ui/button";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "packages/games/src/index.ts:1 @planetlogi/ui — cannot import another app",
    "packages/games/src/index.ts:2 @planetlogi/ui/button — use the public package export",
  ]);
});

test("checks literal Vite import.meta.glob and globEager patterns", (t) => {
  const { root, put, link } = fixture(t);
  link("../../../../packages/ui", "apps/web/node_modules/@planetlogi/ui");
  put("apps/web/src/main.ts", [
    'const okLocal = import.meta.glob("./local/*.ts");',
    'const okRoot = import.meta.glob(["/src/*.ts", "!../../../packages/ui/src/button.ts"]);',
    'const badDirect = import.meta.glob("../../../packages/ui/src/button.ts", { eager: true });',
    'const badArray = import.meta.glob(["./ok.ts", "../../../packages/ui/src/**/*.ts"]);',
    'const badApp = import.meta.glob("../../admin/**/*.ts");',
    'const badPackagesRoot = import.meta.glob("../../../packages/*/src/*.ts");',
    'const badSymlink = import.meta.glob("../node_modules/@planetlogi/ui/src/button.ts");',
    'const badNodeModules = import.meta.glob("../node_modules/@planetlogi/*/src/*.ts");',
    'const badEager = import.meta["globEager"]("../../../packages/ui/src/*.ts");',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/main.ts:3 ../../../packages/ui/src/button.ts — use the public package export",
    "apps/web/src/main.ts:4 ../../../packages/ui/src/**/*.ts — use the public package export",
    "apps/web/src/main.ts:5 ../../admin/**/*.ts — cannot import another app",
    "apps/web/src/main.ts:6 ../../../packages/*/src/*.ts — use the public package export",
    "apps/web/src/main.ts:7 ../node_modules/@planetlogi/ui/src/button.ts — use the public package export",
    "apps/web/src/main.ts:8 ../node_modules/@planetlogi/*/src/*.ts — glob cannot scan node_modules",
    "apps/web/src/main.ts:9 ../../../packages/ui/src/*.ts — use the public package export",
  ]);
});

test("supports wildcard, string and conditions-only exports while rejecting exclusions and traversal", (t) => {
  const { root, put } = fixture(t);
  put("packages/ui/package.json", JSON.stringify({
    name: "@planetlogi/ui",
    exports: {
      ".": "./index.ts",
      "./icons/*": "./src/icons/*.ts",
      "./icons/internal": null,
    },
  }));
  put("packages/str-pkg/package.json", JSON.stringify({
    name: "@planetlogi/str-pkg",
    exports: "./index.ts",
  }));
  put("packages/cond-pkg/package.json", JSON.stringify({
    name: "@planetlogi/cond-pkg",
    exports: { import: "./index.ts", types: "./index.d.ts" },
  }));
  put("apps/web/src/exports.ts", [
    'import "@planetlogi/ui/icons/star";',
    'import "@planetlogi/ui/icons/internal";',
    'import "@planetlogi/ui/icons/../src/button";',
    'import "@planetlogi/str-pkg";',
    'import "@planetlogi/str-pkg/src/secret";',
    'import "@planetlogi/cond-pkg";',
    'import "@planetlogi/cond-pkg/src/secret";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/exports.ts:2 @planetlogi/ui/icons/internal — private package path",
    "apps/web/src/exports.ts:3 @planetlogi/ui/icons/../src/button — private package path",
    "apps/web/src/exports.ts:5 @planetlogi/str-pkg/src/secret — private package path",
    "apps/web/src/exports.ts:7 @planetlogi/cond-pkg/src/secret — private package path",
  ]);
});
