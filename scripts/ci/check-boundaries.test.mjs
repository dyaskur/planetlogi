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
  function link(target, path, type = "dir") {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    symlinkSync(target, file, type);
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

test("checks stylesheet imports including compact and unquoted syntax without flagging strings", (t) => {
  const { root, put } = fixture(t);
  put("apps/web/theme.css", [
    '@source "../../packages/ui/src";',
    '/* @import "@planetlogi/ui/private.css"; */',
    '@import "@planetlogi/ui/tokens.css";',
    '@import "@planetlogi/ui/src/private.css";',
    '@import url(../../packages/ui/src/private.css);',
    '@import url("../../packages/ui/src/private.css");',
    '@import"../../packages/ui/src/private.css";',
    '@import/*c*/url(../../packages/ui/src/private.css);',
    '.demo::before { content: \'@import "../../packages/ui/src/private.css";\'; }',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/theme.css:4 @planetlogi/ui/src/private.css — private package path",
    "apps/web/theme.css:5 ../../packages/ui/src/private.css — use the public package export",
    "apps/web/theme.css:6 ../../packages/ui/src/private.css — use the public package export",
    "apps/web/theme.css:7 ../../packages/ui/src/private.css — use the public package export",
    "apps/web/theme.css:8 ../../packages/ui/src/private.css — use the public package export",
  ]);
});

test("resolves workspace directory and extensionless file symlinks", (t) => {
  const { root, put, link } = fixture(t);
  link("../../../../packages/ui", "apps/web/node_modules/@planetlogi/ui", "dir");
  link("../../../packages/ui/src/button.ts", "apps/web/src/shortcut.ts", "file");
  link("../../../../packages/ui/src/button.ts", "apps/web/src/dir-link/index.ts", "file");
  put("apps/web/src/main.ts", [
    'import "@planetlogi/ui";',
    'import "@planetlogi/ui/button";',
    'import "../node_modules/@planetlogi/ui/src/button";',
    'import "../node_modules/@planetlogi/ui/src/nonexistent";',
    'import "./shortcut";',
    'import "./shortcut.ts";',
    'import "./dir-link";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/main.ts:3 ../node_modules/@planetlogi/ui/src/button — use the public package export",
    "apps/web/src/main.ts:4 ../node_modules/@planetlogi/ui/src/nonexistent — use the public package export",
    "apps/web/src/main.ts:5 ./shortcut — use the public package export",
    "apps/web/src/main.ts:6 ./shortcut.ts — use the public package export",
    "apps/web/src/main.ts:7 ./dir-link — use the public package export",
  ]);
});

test("validates TypeScript path aliases including shadowing, hash prefixes and fallback priority", (t) => {
  const { root, put, link } = fixture(t);
  link("../../../../packages/ui", "apps/web/node_modules/@planetlogi/ui", "dir");
  put("packages/ui/index.ts", "export const ui = {};");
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

  put("apps/web/package.json", JSON.stringify({
    name: "@planetlogi/web",
    imports: {
      "#secret/*": "../../packages/ui/src/*",
      "#ui": "@planetlogi/ui",
      "#ui-private": "@planetlogi/ui/src/button",
    },
  }));
  put("apps/web/tsconfig.json", JSON.stringify({
    compilerOptions: {
      baseUrl: "./src",
      paths: {
        "#admin/*": ["../../admin/src/*"],
        "@alias/*": ["./*", "../../admin/src/*"],
      },
    },
  }));
  put("apps/web/src/local.ts", "export const local = {};");
  put("apps/admin/src/only-admin.ts", "export const adminOnly = {};");
  put("apps/web/src/aliases.ts", [
    'import "#admin/only-admin";',
    'import "#secret/button.ts";',
    'import "@alias/local";',
    'import "@alias/only-admin";',
    'import "#ui";',
    'import "#ui-private";',
  ].join("\n"));

  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/aliases.ts:1 #admin/only-admin — cannot import another app",
    "apps/web/src/aliases.ts:2 #secret/button.ts — use the public package export",
    "apps/web/src/aliases.ts:4 @alias/only-admin — cannot import another app",
    "apps/web/src/aliases.ts:6 #ui-private — private package path",
    "packages/games/src/index.ts:1 @planetlogi/ui — cannot import another app",
    "packages/games/src/index.ts:2 @planetlogi/ui/button — use the public package export",
  ]);
});

test("checks literal Vite import.meta.glob and globEager patterns, base option and symlink matches", (t) => {
  const { root, put, link } = fixture(t);
  put("apps/admin/src/secret.ts", "export const secret = {};");
  put("packages/ui/src/private.ts", "export const priv = {};");
  link("../../../../packages/ui", "apps/web/node_modules/@planetlogi/ui", "dir");
  link("../../../packages/ui/src", "apps/web/src/linked", "dir");
  put("apps/web/src/main.ts", [
    'const okLocal = import.meta.glob("./local/*.ts");',
    'const okExcluded = import.meta.glob(["/src/**/*.ts", "!./linked/**", "!../../../packages/ui/src/button.ts"]);',
    'const badDirect = import.meta.glob("../../../packages/ui/src/button.ts", { eager: true });',
    'const badArray = import.meta.glob(["./ok.ts", "../../../packages/ui/src/**/*.ts"]);',
    'const badApp = import.meta.glob("../../admin/**/*.ts");',
    'const badPackagesRoot = import.meta.glob("../../../packages/*/src/*.ts");',
    'const badSymlink = import.meta.glob("../node_modules/@planetlogi/ui/src/button.ts");',
    'const badNodeModules = import.meta.glob("../node_modules/@planetlogi/*/src/*.ts");',
    'const badEager = import.meta["globEager"]("../../../packages/ui/src/*.ts");',
    'const badBase = import.meta.glob("./*.ts", { base: "../../admin/src", eager: true });',
    'const badQuestion = import.meta.glob("../../?dmin/src/*.ts");',
    'const badLocalLink = import.meta.glob("./**/private.ts");',
    'const badRootWithBase = import.meta.glob("/../../packages/ui/src/*.ts", { base: "./routes", eager: true });',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/main.ts:3 ../../../packages/ui/src/button.ts — use the public package export",
    "apps/web/src/main.ts:4 ../../../packages/ui/src/**/*.ts — use the public package export",
    "apps/web/src/main.ts:5 ../../admin/**/*.ts — cannot import another app",
    "apps/web/src/main.ts:6 ../../../packages/*/src/*.ts — use the public package export",
    "apps/web/src/main.ts:7 ../node_modules/@planetlogi/ui/src/button.ts — use the public package export",
    "apps/web/src/main.ts:8 ../node_modules/@planetlogi/*/src/*.ts — glob cannot scan node_modules",
    "apps/web/src/main.ts:9 ../../../packages/ui/src/*.ts — use the public package export",
    "apps/web/src/main.ts:10 ./*.ts — cannot import another app",
    "apps/web/src/main.ts:11 ../../?dmin/src/*.ts — cannot import another app",
    "apps/web/src/main.ts:12 ./**/private.ts — use the public package export",
    "apps/web/src/main.ts:13 /../../packages/ui/src/*.ts — use the public package export",
  ]);
});

test("matches Node exports semantics for wildcards, strings, arrays, null maps and traversal", (t) => {
  const { root, put } = fixture(t);
  put("packages/ui/package.json", JSON.stringify({
    name: "@planetlogi/ui",
    exports: {
      ".": "./index.ts",
      "./icons/*": "./src/icons/*.ts",
      "./icons/internal": null,
      "./none": { import: null, default: null },
      "./x*y": "./src/x*y.ts",
    },
  }));
  put("packages/str-pkg/package.json", JSON.stringify({
    name: "@planetlogi/str-pkg",
    exports: "./index.ts",
  }));
  put("packages/arr-pkg/package.json", JSON.stringify({
    name: "@planetlogi/arr-pkg",
    exports: ["./index.ts"],
  }));
  put("packages/cond-pkg/package.json", JSON.stringify({
    name: "@planetlogi/cond-pkg",
    exports: { import: "./index.ts", types: "./index.d.ts" },
  }));
  put("apps/web/src/exports.ts", [
    'import "@planetlogi/ui/icons/star";',
    'import "@planetlogi/ui/icons/internal";',
    'import "@planetlogi/ui/icons/../src/button";',
    'import "@planetlogi/ui/none";',
    'import "@planetlogi/ui/xy";',
    'import "@planetlogi/ui/xay";',
    'import "@planetlogi/str-pkg";',
    'import "@planetlogi/str-pkg/src/secret";',
    'import "@planetlogi/arr-pkg";',
    'import "@planetlogi/arr-pkg/src/secret";',
    'import "@planetlogi/cond-pkg";',
    'import "@planetlogi/cond-pkg/src/secret";',
  ].join("\n"));
  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/exports.ts:2 @planetlogi/ui/icons/internal — private package path",
    "apps/web/src/exports.ts:3 @planetlogi/ui/icons/../src/button — private package path",
    "apps/web/src/exports.ts:4 @planetlogi/ui/none — private package path",
    "apps/web/src/exports.ts:5 @planetlogi/ui/xy — private package path",
    "apps/web/src/exports.ts:8 @planetlogi/str-pkg/src/secret — private package path",
    "apps/web/src/exports.ts:10 @planetlogi/arr-pkg/src/secret — private package path",
    "apps/web/src/exports.ts:12 @planetlogi/cond-pkg/src/secret — private package path",
  ]);
});

test("enforces web portal import boundaries across portals, shared code, routes, and brain-games", (t) => {
  const { root, put } = fixture(t);
  put("packages/brain-games/package.json", JSON.stringify({
    name: "@planetlogi/brain-games",
    exports: { ".": "./src/index.ts" },
  }));
  put("packages/brain-games/src/index.ts", "export const game = {};");
  put("apps/web/src/portals/shared/shell.ts", "export const shell = {};");
  put("apps/web/src/portals/public/entry.ts", "export const pub = {};");
  put("apps/web/src/portals/student/entry.ts", "export const stu = {};");
  put("apps/web/src/portals/parent/entry.ts", "export const par = {};");
  put("apps/web/src/portals/teacher/entry.ts", "export const tch = {};");
  put("apps/web/src/routes/$locale/parent/ParentPortalPage.tsx", "export const P = () => null;");
  put("apps/web/src/routes/$locale/teacher/TeacherPortalPage.tsx", "export const T = () => null;");
  put("apps/web/src/routes/$locale/brain-galaxy/BrainGalaxyPage.tsx", "export const B = () => null;");
  put("apps/web/src/routes/$locale/assignments/AssignmentsPage.tsx", "export const A = () => null;");
  put("apps/web/src/routes/$locale/(marketing)/LandingPage.tsx", "export const L = () => null;");
  put("apps/web/src/routes/$locale/pricing/PricingPage.tsx", "export const Pr = () => null;");
  put("apps/web/src/routes/$locale/leaderboard/LeaderboardPage.tsx", "export const Lb = () => null;");
  put("apps/web/src/routes/$locale/report/ReportPage.tsx", "export const R = () => null;");
  put("apps/web/src/components/auth/SessionExpiredModal.tsx", "export const M = () => null;");
  put("apps/web/src/routes/$locale/report/StudentReportCardPrintPage.tsx", "export const SRP = () => null;");

  put("apps/web/src/portals/parent/bad.ts", [
    'import "../shared/shell";',
    'import "../../routes/$locale/parent/ParentPortalPage";',
    'import "../../routes/$locale/assignments/AssignmentsPage";',
    'import "../../routes/$locale/report/StudentReportCardPrintPage";',
    'import "../student/entry";',
    'import "../../routes/$locale/teacher/TeacherPortalPage";',
    'import "../../routes/$locale/brain-galaxy/BrainGalaxyPage";',
    'import "../../routes/$locale/report/ReportPage";',
    'import "../../routes/$locale/leaderboard/LeaderboardPage";',
    'import "@planetlogi/brain-games";',
    'const g = import.meta.glob("../teacher/*.ts");',
  ].join("\n"));

  put("apps/web/src/portals/public/bad.ts", [
    'import "../../routes/$locale/(marketing)/LandingPage";',
    'import "../../routes/$locale/pricing/PricingPage";',
    'import "../../routes/$locale/assignments/AssignmentsPage";',
    'import "../../components/auth/SessionExpiredModal";',
    'import "@planetlogi/brain-games";',
  ].join("\n"));

  put("apps/web/src/portals/student/ok-and-bad.ts", [
    'import "@planetlogi/brain-games";',
    'import "../../routes/$locale/brain-galaxy/BrainGalaxyPage";',
    'import "../../routes/$locale/parent/ParentPortalPage";',
    'import "../parent/entry";',
  ].join("\n"));

  put("apps/web/src/portals/teacher/bad.ts", [
    'import "../../routes/$locale/teacher/TeacherPortalPage";',
    'import "../../routes/$locale/assignments/AssignmentsPage";',
    'import "../../routes/$locale/report/StudentReportCardPrintPage";',
    'import "../../routes/$locale/leaderboard/LeaderboardPage";',
    'import "../../routes/$locale/pricing/PricingPage";',
    'import "@planetlogi/brain-games";',
  ].join("\n"));

  put("apps/web/src/portals/shared/bad.ts", 'import "../parent/entry";');
  put("apps/web/src/routes/$locale/pricing/bad.ts", 'import "../../../portals/public/entry";');

  assert.deepEqual(checkBoundaries(root), [
    "apps/web/src/portals/parent/bad.ts:5 ../student/entry — cannot import another web portal",
    "apps/web/src/portals/parent/bad.ts:6 ../../routes/$locale/teacher/TeacherPortalPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/parent/bad.ts:7 ../../routes/$locale/brain-galaxy/BrainGalaxyPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/parent/bad.ts:8 ../../routes/$locale/report/ReportPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/parent/bad.ts:9 ../../routes/$locale/leaderboard/LeaderboardPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/parent/bad.ts:10 @planetlogi/brain-games — portal cannot import @planetlogi/brain-games",
    "apps/web/src/portals/parent/bad.ts:11 ../teacher/*.ts — cannot import another web portal",
    "apps/web/src/portals/public/bad.ts:3 ../../routes/$locale/assignments/AssignmentsPage — portal cannot import private route outside its ownership",
    "apps/web/src/portals/public/bad.ts:4 ../../components/auth/SessionExpiredModal — portal cannot import auth component outside its ownership",
    "apps/web/src/portals/public/bad.ts:5 @planetlogi/brain-games — portal cannot import @planetlogi/brain-games",
    "apps/web/src/portals/shared/bad.ts:1 ../parent/entry — shared portal code cannot import a specific portal",
    "apps/web/src/portals/student/ok-and-bad.ts:3 ../../routes/$locale/parent/ParentPortalPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/student/ok-and-bad.ts:4 ../parent/entry — cannot import another web portal",
    "apps/web/src/portals/teacher/bad.ts:2 ../../routes/$locale/assignments/AssignmentsPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/teacher/bad.ts:3 ../../routes/$locale/report/StudentReportCardPrintPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/teacher/bad.ts:4 ../../routes/$locale/leaderboard/LeaderboardPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/teacher/bad.ts:5 ../../routes/$locale/pricing/PricingPage — portal cannot import route owned by another portal",
    "apps/web/src/portals/teacher/bad.ts:6 @planetlogi/brain-games — portal cannot import @planetlogi/brain-games",
    "apps/web/src/routes/$locale/pricing/bad.ts:1 ../../../portals/public/entry — cannot import portal-specific entry code",
  ]);
});
