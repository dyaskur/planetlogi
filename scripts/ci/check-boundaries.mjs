// Check literal imports without executing workspace code.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

function compilerOptions(dir) {
  const config = join(dir, "tsconfig.json");
  if (!existsSync(config)) return {};
  const { config: json, error } = ts.readConfigFile(config, ts.sys.readFile);
  if (error) throw new Error(error.messageText);
  return ts.parseJsonConfigFileContent(json, ts.sys, dir, {}, config).options;
}

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", "dist", "build", "coverage", "dev-dist", ".turbo"].includes(entry.name)) {
        yield* sources(path);
      }
    } else if (/\.(?:[cm]?[jt]sx?|css)$/.test(entry.name)) yield path;
  }
}

function specifier(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
       (ts.isIdentifier(node.expression) && node.expression.text === "require"))) return node.arguments[0];
}

export function checkBoundaries(root) {
  const workspaces = new Map();
  for (const group of ["apps", "packages"]) {
    for (const name of readdirSync(join(root, group))) {
      const dir = join(root, group, name);
      const file = join(dir, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8"));
      workspaces.set(pkg.name, { dir, group, exports: pkg.exports ?? {}, options: compilerOptions(dir) });
    }
  }

  const errors = [];
  for (const owner of workspaces.values()) {
    function violation(file, request) {
      const id = request.split("?")[0];
      const parts = id.split("/");
      const name = parts.slice(0, id.startsWith("@") ? 2 : 1).join("/");
      const target = workspaces.get(name);
      if (target && target !== owner) {
        if (target.group === "apps") return "cannot import another app";
        const key = "." + id.slice(name.length);
        if (!target.exports[key]) return "private package path";
        return;
      }

      // Resolve TS path aliases as well as relative paths to files that do not exist yet.
      const path = id.startsWith(".") ? resolve(dirname(file), id)
        : ts.resolveModuleName(id, file, owner.options, ts.sys).resolvedModule?.resolvedFileName;
      if (!path) return;
      const [group, folder] = relative(root, path).split(sep);
      if (!folder || join(root, group, folder) === owner.dir) return;
      if (group === "apps") return "cannot import another app";
      if (group === "packages") return "use the public package export";
    }

    for (const file of sources(owner.dir)) {
      const text = readFileSync(file, "utf8");
      function check(request, line) {
        const reason = violation(file, request);
        if (reason) errors.push(`${relative(root, file).split(sep).join("/")}:${line} ${request} — ${reason}`);
      }
      if (file.endsWith(".css")) {
        // Tailwind @source scans templates but does not import a stylesheet.
        const css = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
        for (const match of css.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/g)) {
          check(match[1], css.slice(0, match.index).split("\n").length);
        }
        continue;
      }
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
      function visit(node) {
        const ref = specifier(node);
        if (ref && ts.isStringLiteralLike(ref)) {
          const { line } = source.getLineAndCharacterOfPosition(ref.getStart(source));
          check(ref.text, line + 1);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = checkBoundaries(process.cwd());
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else console.log("Workspace import boundaries passed.");
}
