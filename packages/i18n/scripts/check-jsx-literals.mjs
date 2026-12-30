// Fail when a hardcoded user-facing text literal is added in a TSX component.
//
// The parser walks non-test *.tsx files under apps/web/src and apps/admin/src
// (whichever source directories exist in the current workspace) and reports:
//   - JSX text nodes containing letters (excluding whitespace/punctuation/symbols)
//   - user-facing JSX attributes (placeholder, aria-label, title, alt, label,
//     aria-placeholder, aria-description, aria-roledescription, aria-valuetext)
//     initialized with a string/template literal or a literal fallback branch
//   - direct JSX child expressions that render a string/template literal
//
// Intentional kept-English names and short symbols/units are listed explicitly
// below. Pre-existing exceptions that predate this check are pinned by exact
// file + kind + text in LEGACY_BASELINE; do not add new entries there.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(fileURLToPath(new URL("../../../apps/web/src", import.meta.url)));
const ADMIN_ROOT = path.resolve(fileURLToPath(new URL("../../../apps/admin/src", import.meta.url)));

export const USER_FACING_ATTRIBUTES = new Set([
  "placeholder",
  "aria-label",
  "aria-placeholder",
  "aria-description",
  "aria-roledescription",
  "aria-valuetext",
  "title",
  "alt",
  "label",
]);

// Names kept in English on purpose in Indonesian UI (see docs/07, section 6.1).
export const KEPT_ENGLISH_NAMES = new Set([
  "PlanetLogi",
  "PlanetLogi •",
  "PlanetLogi Galaxy All-Access",
  "HOTS",
  "Super Nova",
  "Super Sight",
  "Super Warp",
  "Star Crew",
  "English",
  "Bahasa Indonesia",
]);

// Math symbols, currencies, units, and compact grade/question abbreviations.
export const KEPT_SYMBOLS_AND_UNITS = new Set([
  "SP",
  "SP ▾",
  "AC",
  "Q",
  "G",
  "(G",
  "S",
  "s",
  "kg",
  "Lvl",
  "EN",
  "ID",
  "d",
  "x",
  "y",
  "cm",
  "m",
  "c/b",
  "unit =",
  "1u",
  "• G",
  "Rp {{}}",
  "{{}} cm",
  "{{}} cm × {{}} cm",
]);

// Pre-existing literals outside Issue #171 that are intentionally pinned until
// their owning workstream localizes them. New literals must never be added here.
export const LEGACY_BASELINE = {
  "components/question-player/tools/BarModelBuilder.tsx": [
    { kind: "attr:aria-label", text: "Bar label", reason: "Pre-existing math tool aria copy." },
    { kind: "attr:aria-label", text: "Bracket value", reason: "Pre-existing math tool aria copy." },
    { kind: "attr:title", text: "Unit {{}}", reason: "Pre-existing math tool title copy." },
  ],
  "components/question-player/tools/ColumnOperationsGrid.tsx": [
    { kind: "attr:aria-label", text: "Carry {{}}", reason: "Pre-existing math tool aria copy." },
    { kind: "attr:aria-label", text: "First number {{}}", reason: "Pre-existing math tool aria copy." },
    { kind: "attr:aria-label", text: "Second number {{}}", reason: "Pre-existing math tool aria copy." },
    { kind: "attr:aria-label", text: "Result {{}}", reason: "Pre-existing math tool aria copy." },
  ],
  "components/question-player/tools/EquationPad.tsx": [
    { kind: "attr:placeholder", text: "e.g. 12 + 8 = 20", reason: "Pre-existing math tool placeholder." },
    { kind: "text", text: "+ Step", reason: "Pre-existing math tool button copy." },
  ],
  "components/question-player/tools/StarSketchpad.tsx": [
    { kind: "attr:aria-label", text: "Ink {{}}", reason: "Pre-existing math tool aria copy." },
  ],
  "routes/$locale/academy/movie/movieTestKit.tsx": [
    { kind: "attr:title", text: "Movie", reason: "Internal animation test harness only." },
  ],
  "routes/$locale/star-duels/StarDuelsPage.tsx": [
    { kind: "attr:placeholder", text: "e.g. 3/4", reason: "Pre-existing fraction placeholder outside #171 scope." },
  ],
  "routes/$locale/streak/StreakPage.tsx": [
    { kind: "child-expr", text: "ACTIVE", reason: "Orbit Streak copy tracked under Issue #170." },
    { kind: "child-expr", text: "EMPTY", reason: "Orbit Streak copy tracked under Issue #170." },
    {
      kind: "text",
      text: "Complete 5 Daily Orbit questions today to light up your first star on this month&apos;s calendar!",
      reason: "Orbit Streak copy tracked under Issue #170.",
    },
  ],
  "routes/$locale/super-nova/SuperNovaPage.tsx": [
    { kind: "attr:aria-label", text: "Target {{}}", reason: "Pre-existing Super Nova hotspot fallback copy." },
  ],
};

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function hasLetters(value) {
  return /\p{L}/u.test(value);
}

function baselineSet(baseline) {
  const set = new Set();
  for (const [file, entries] of Object.entries(baseline ?? {})) {
    for (const entry of entries) {
      set.add(`${file}|${entry.kind}|${normalizeText(entry.text)}`);
    }
  }
  return set;
}

function isLiteralExpression(node) {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node) ||
    ts.isConditionalExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    (ts.isBinaryExpression(node) &&
      [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.PlusToken].includes(
        node.operatorToken.kind
      ))
  );
}

function collectLiteralTexts(node, add) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    add(node.text);
    return;
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      text += "{{}}" + span.literal.text;
    }
    add(text);
    return;
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    collectLiteralTexts(node.expression, add);
    return;
  }
  if (ts.isConditionalExpression(node)) {
    collectLiteralTexts(node.whenTrue, add);
    collectLiteralTexts(node.whenFalse, add);
    return;
  }
  if (
    ts.isBinaryExpression(node) &&
    [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.PlusToken].includes(
      node.operatorToken.kind
    )
  ) {
    collectLiteralTexts(node.left, add);
    collectLiteralTexts(node.right, add);
  }
}

function rawTextTag(node, sourceFile) {
  let current = node.parent;
  while (current) {
    if (ts.isJsxElement(current)) {
      return current.openingElement.tagName.getText(sourceFile).toLowerCase();
    }
    current = current.parent;
  }
  return "";
}

export function scanSource(
  source,
  filePath = "fixture.tsx",
  { baseline = LEGACY_BASELINE, allowNames = KEPT_ENGLISH_NAMES, allowSymbols = KEPT_SYMBOLS_AND_UNITS } = {}
) {
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const legacy = baselineSet(baseline);
  const violations = [];

  function record(node, kind, rawText) {
    const text = normalizeText(rawText);
    if (!hasLetters(text)) return;
    if (allowNames.has(text) || allowSymbols.has(text)) return;
    if (legacy.has(`${filePath}|${kind}|${text}`)) return;
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push({ file: filePath, line: line + 1, column: character + 1, kind, text });
  }

  function visit(node) {
    if (
      ts.isJsxElement(node) &&
      ["style", "script"].includes(node.openingElement.tagName.getText(sourceFile).toLowerCase())
    ) {
      return;
    }

    if (ts.isJsxText(node)) {
      if (!["style", "script"].includes(rawTextTag(node, sourceFile))) {
        record(node, "text", node.text);
      }
    }

    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sourceFile);
      if (USER_FACING_ATTRIBUTES.has(name)) {
        if (ts.isStringLiteral(node.initializer)) {
          record(node, `attr:${name}`, node.initializer.text);
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          collectLiteralTexts(node.initializer.expression, (text) => record(node, `attr:${name}`, text));
        }
      }
    }

    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      if (isLiteralExpression(node.expression)) {
        collectLiteralTexts(node.expression, (text) => record(node, "child-expr", text));
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

export function scanDirectory(rootDir = DEFAULT_ROOT, options = {}) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (
        entry.name.endsWith(".tsx") &&
        !entry.name.endsWith(".test.tsx") &&
        !entry.name.endsWith(".spec.tsx")
      ) {
        files.push(fullPath);
      }
    }
  }
  walk(rootDir);
  files.sort();

  const violations = [];
  for (const fullPath of files) {
    const relative = path.relative(rootDir, fullPath).split(path.sep).join("/");
    const source = fs.readFileSync(fullPath, "utf8");
    violations.push(...scanSource(source, relative, options));
  }
  return { files: files.length, violations };
}

export function resolveScanTargets({ webRoot = DEFAULT_ROOT, adminRoot = ADMIN_ROOT } = {}) {
  const targets = [];
  if (fs.existsSync(webRoot)) {
    targets.push({ label: "apps/web/src", root: webRoot, baseline: LEGACY_BASELINE });
  }
  if (fs.existsSync(adminRoot)) {
    targets.push({ label: "apps/admin/src", root: adminRoot, baseline: {} });
  }
  return targets;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const targets = resolveScanTargets();
  if (targets.length === 0) {
    console.error(
      "JSX literal check failed: no application source directories found (expected apps/web/src and/or apps/admin/src)."
    );
    process.exit(1);
  }
  let totalFiles = 0;
  const allViolations = [];
  for (const target of targets) {
    const { files, violations } = scanDirectory(target.root, { baseline: target.baseline });
    totalFiles += files;
    for (const v of violations) {
      allViolations.push({ ...v, file: `${target.label}/${v.file}` });
    }
  }
  if (allViolations.length > 0) {
    console.error(`JSX literal check failed with ${allViolations.length} hardcoded user-facing literal(s):`);
    for (const violation of allViolations) {
      console.error(
        `  ${violation.file}:${violation.line} [${violation.kind}] ${JSON.stringify(violation.text)} — use t() or an explicit allowlist entry`
      );
    }
    process.exit(1);
  }
  console.log(`JSX literal check passed across ${totalFiles} TSX files.`);
}
