// Check literal imports without executing workspace code.
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const GLOB_SEGMENT = /[*?[{]/;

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

function resolveCanonical(targetPath) {
  const tail = [];
  let current = resolve(targetPath);
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return current;
    tail.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync(current), ...tail);
}

function isInside(target, dir) {
  const rel = relative(dir, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function normalizeExports(raw) {
  if (raw == null) return {};
  if (typeof raw === "string") return { ".": raw };
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const keys = Object.keys(raw);
    if (keys.length > 0 && keys.every((key) => !key.startsWith("."))) {
      return { ".": raw };
    }
    return raw;
  }
  return {};
}

function matchWildcard(entries, key) {
  let best;
  for (const [pattern, value] of entries) {
    const star = pattern.indexOf("*");
    if (star === -1 || pattern.lastIndexOf("*") !== star) continue;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (key.startsWith(prefix) && key.endsWith(suffix) && key.length >= prefix.length + suffix.length) {
      if (!best || prefix.length > best.prefixLength ||
          (prefix.length === best.prefixLength && pattern.length > best.patternLength)) {
        best = { pattern, value, prefixLength: prefix.length, patternLength: pattern.length, star, prefix, suffix };
      }
    }
  }
  return best;
}

function isExported(exportsMap, key) {
  if (Object.prototype.hasOwnProperty.call(exportsMap, key)) return exportsMap[key] != null;
  const best = matchWildcard(Object.entries(exportsMap), key);
  return best ? best.value != null : false;
}

function matchTsPaths(id, options, ownerDir) {
  const paths = options.paths;
  if (!paths || typeof paths !== "object") return [];
  const baseDir = options.baseUrl ?? options.pathsBasePath ?? ownerDir;
  let targets;
  let matchedStar = "";
  if (Object.prototype.hasOwnProperty.call(paths, id)) {
    targets = paths[id];
  } else {
    const best = matchWildcard(Object.entries(paths), id);
    if (best) {
      targets = best.value;
      matchedStar = id.slice(best.prefix.length, id.length - best.suffix.length);
    }
  }
  if (!Array.isArray(targets)) return [];
  return targets.map((target) => resolve(baseDir, target.replace("*", matchedStar)));
}

function specifier(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node)) {
    if (node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0];
    if (ts.isIdentifier(node.expression) && node.expression.text === "require") return node.arguments[0];
    if (ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === "require" &&
        node.expression.name.text === "resolve") {
      return node.arguments[0];
    }
  }
}

function globPatterns(node) {
  if (!ts.isCallExpression(node) || node.arguments.length === 0) return [];
  let base;
  let name;
  if (ts.isPropertyAccessExpression(node.expression)) {
    base = node.expression.expression;
    name = node.expression.name.text;
  } else if (ts.isElementAccessExpression(node.expression) &&
      ts.isStringLiteralLike(node.expression.argumentExpression)) {
    base = node.expression.expression;
    name = node.expression.argumentExpression.text;
  }
  if ((name !== "glob" && name !== "globEager") ||
      !base ||
      !ts.isMetaProperty(base) ||
      base.keywordToken !== ts.SyntaxKind.ImportKeyword ||
      base.name.text !== "meta") {
    return [];
  }
  const arg = node.arguments[0];
  if (ts.isStringLiteralLike(arg)) return [arg];
  if (ts.isArrayLiteralExpression(arg)) return arg.elements.filter(ts.isStringLiteralLike);
  return [];
}

function pathViolation(realPath, owner, canonicalRoot) {
  if (isInside(realPath, owner.dir)) return;
  const rel = relative(canonicalRoot, realPath);
  if (rel.startsWith("..") || isAbsolute(rel)) return;
  const [group, folder] = rel.split(sep);
  if (!folder) return;
  if (group === "apps") return "cannot import another app";
  if (group === "packages") return "use the public package export";
}

function staticPrefixSegments(pattern) {
  const segments = pattern.split("/");
  const index = segments.findIndex((segment) => GLOB_SEGMENT.test(segment));
  return index === -1 ? segments : segments.slice(0, index);
}

export function checkBoundaries(root) {
  const canonicalRoot = realpathSync(root);
  const workspaces = new Map();
  for (const group of ["apps", "packages"]) {
    for (const name of readdirSync(join(canonicalRoot, group))) {
      const dir = join(canonicalRoot, group, name);
      const file = join(dir, "package.json");
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8"));
      workspaces.set(pkg.name, {
        dir: realpathSync(dir),
        group,
        exports: normalizeExports(pkg.exports),
        options: compilerOptions(dir),
      });
    }
  }

  const errors = [];
  for (const owner of workspaces.values()) {
    function violation(file, request) {
      const id = request.split(/[?#]/)[0];
      if (!id) return;

      if (id.startsWith(".")) {
        return pathViolation(resolveCanonical(resolve(dirname(file), id)), owner, canonicalRoot);
      }

      if (id.startsWith("/")) {
        return pathViolation(resolveCanonical(resolve(owner.dir, "." + id)), owner, canonicalRoot) ??
          pathViolation(resolveCanonical(id), owner, canonicalRoot);
      }

      for (const aliasPath of matchTsPaths(id, owner.options, owner.dir)) {
        const reason = pathViolation(resolveCanonical(aliasPath), owner, canonicalRoot);
        if (reason) return reason;
      }

      const resolved = ts.resolveModuleName(id, file, owner.options, ts.sys).resolvedModule;
      if (resolved && !resolved.isExternalLibraryImport) {
        const reason = pathViolation(resolveCanonical(resolved.resolvedFileName), owner, canonicalRoot);
        if (reason) return reason;
      }

      const parts = id.split("/");
      const name = parts.slice(0, id.startsWith("@") ? 2 : 1).join("/");
      const target = workspaces.get(name);
      if (target && target !== owner) {
        if (target.group === "apps") return "cannot import another app";
        const subpath = id.slice(name.length);
        if (subpath !== "" && subpath.slice(1).split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
          return "private package path";
        }
        const key = "." + subpath;
        if (!isExported(target.exports, key)) return "private package path";
      }
    }

    function globBaseViolation(realBase, hasGlob, checkBoundaryEscape = true) {
      const reason = pathViolation(realBase, owner, canonicalRoot);
      if (reason) return reason;
      if (!hasGlob) return;
      if (realBase === join(canonicalRoot, "apps")) return "cannot import another app";
      if (realBase === join(canonicalRoot, "packages")) return "use the public package export";
      if (checkBoundaryEscape && !isInside(realBase, owner.dir)) return "glob escapes workspace boundary";
      if (isInside(realBase, owner.dir) && relative(owner.dir, realBase).split(sep).includes("node_modules")) {
        return "glob cannot scan node_modules";
      }
    }

    function globViolation(file, rawPattern) {
      if (rawPattern.startsWith("!")) return;
      const pattern = rawPattern.split(/[?#]/)[0];
      if (!pattern) return;
      const hasGlob = GLOB_SEGMENT.test(pattern);

      if (!pattern.startsWith(".") && !pattern.startsWith("/")) {
        const prefix = hasGlob ? staticPrefixSegments(pattern).join("/") : pattern;
        return violation(file, prefix || pattern);
      }

      const prefixSegments = staticPrefixSegments(pattern);
      const isRootRelative = pattern.startsWith("/");
      const staticBase = prefixSegments.join("/") || (isRootRelative ? "/" : ".");
      if (!isRootRelative) {
        return globBaseViolation(resolveCanonical(resolve(dirname(file), staticBase)), hasGlob);
      }

      const viteCandidate = resolve(owner.dir, "." + staticBase);
      const viteReason = globBaseViolation(resolveCanonical(viteCandidate), hasGlob);
      if (viteReason) return viteReason;

      const absCandidate = resolve(staticBase);
      if (absCandidate !== viteCandidate) {
        const realAbs = resolveCanonical(absCandidate);
        if (isInside(realAbs, canonicalRoot) && !isInside(realAbs, owner.dir)) {
          return globBaseViolation(realAbs, hasGlob);
        }
      }
    }

    for (const file of sources(owner.dir)) {
      const text = readFileSync(file, "utf8");
      function report(request, line, reason) {
        if (reason) errors.push(`${relative(canonicalRoot, file).split(sep).join("/")}:${line} ${request} — ${reason}`);
      }
      if (file.endsWith(".css")) {
        // Tailwind @source scans templates but does not import a stylesheet.
        const css = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
        for (const match of css.matchAll(/@import\s+(?:url\(\s*(?:["']([^"']+)["']|([^)"'\s]+))\s*\)|["']([^"']+)["'])/g)) {
          const request = match[1] ?? match[2] ?? match[3];
          report(request, css.slice(0, match.index).split("\n").length, violation(file, request));
        }
        continue;
      }
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
      function visit(node) {
        const ref = specifier(node);
        if (ref && ts.isStringLiteralLike(ref)) {
          const { line } = source.getLineAndCharacterOfPosition(ref.getStart(source));
          report(ref.text, line + 1, violation(file, ref.text));
        }
        for (const patternNode of globPatterns(node)) {
          const { line } = source.getLineAndCharacterOfPosition(patternNode.getStart(source));
          report(patternNode.text, line + 1, globViolation(file, patternNode.text));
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
