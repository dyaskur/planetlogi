// Check literal imports without executing workspace code.
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const GLOB_SEGMENT = /[*?[{(]/;
const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "dist-portals", "portal-artifacts", "build", "coverage", "dev-dist", ".turbo"]);
const RESOLVE_EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"];
const TS_EXTENSION_SWAPS = [
  [".js", [".ts", ".tsx"]],
  [".jsx", [".tsx"]],
  [".mjs", [".mts"]],
  [".cjs", [".cts"]],
];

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
      if (!IGNORED_DIRS.has(entry.name)) {
        yield* sources(path);
      }
    } else if (/\.(?:[cm]?[jt]sx?|css)$/.test(entry.name)) yield path;
  }
}

function isSymlink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function resolveCanonical(targetPath, depth = 0) {
  const tail = [];
  let current = resolve(targetPath);
  while (!existsSync(current)) {
    if (depth < 40 && isSymlink(current)) {
      const linked = resolve(dirname(current), readlinkSync(current));
      return resolveCanonical(join(linked, ...tail), depth + 1);
    }
    const parent = dirname(current);
    if (parent === current) return resolve(targetPath);
    tail.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync(current), ...tail);
}

function resolveFileCandidate(candidatePath) {
  for (const ext of RESOLVE_EXTENSIONS) {
    const path = candidatePath + ext;
    if (existsSync(path)) {
      if (ext === "" && statSync(path).isDirectory()) {
        for (const idxExt of RESOLVE_EXTENSIONS.slice(1)) {
          const idx = join(path, "index" + idxExt);
          if (existsSync(idx) || isSymlink(idx)) return idx;
        }
      }
      return path;
    }
    if (isSymlink(path)) return path;
  }
  for (const [from, toList] of TS_EXTENSION_SWAPS) {
    if (candidatePath.endsWith(from)) {
      const stem = candidatePath.slice(0, -from.length);
      for (const to of toList) {
        const swapped = stem + to;
        if (existsSync(swapped) || isSymlink(swapped)) return swapped;
      }
    }
  }
  return candidatePath;
}

function candidateExists(path) {
  return existsSync(path) || isSymlink(path);
}

function stripQueryAndHash(request) {
  const queryIdx = request.indexOf("?");
  const withoutQuery = queryIdx === -1 ? request : request.slice(0, queryIdx);
  // Keep leading '#' for TS "#alias/*" paths and package.json "#..." imports.
  const hashIdx = withoutQuery.indexOf("#", 1);
  return hashIdx === -1 ? withoutQuery : withoutQuery.slice(0, hashIdx);
}

function isInside(target, dir) {
  const rel = relative(dir, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function normalizeExports(raw) {
  if (raw == null) return {};
  if (typeof raw === "string" || Array.isArray(raw)) return { ".": raw };
  if (typeof raw === "object") {
    const keys = Object.keys(raw);
    if (keys.length > 0 && keys.every((key) => !key.startsWith("."))) {
      return { ".": raw };
    }
    return raw;
  }
  return {};
}

function hasExportTarget(target) {
  if (typeof target === "string") return target.length > 0;
  if (Array.isArray(target)) return target.some(hasExportTarget);
  if (target && typeof target === "object") return Object.values(target).some(hasExportTarget);
  return false;
}

function matchWildcard(entries, key, { allowEmpty = true } = {}) {
  let best;
  for (const [pattern, value] of entries) {
    const star = pattern.indexOf("*");
    if (star === -1 || pattern.lastIndexOf("*") !== star) continue;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    const lengthOk = allowEmpty
      ? key.length >= prefix.length + suffix.length
      : key.length > prefix.length + suffix.length;
    if (key.startsWith(prefix) && key.endsWith(suffix) && lengthOk) {
      if (!best || prefix.length > best.prefixLength ||
          (prefix.length === best.prefixLength && pattern.length > best.patternLength)) {
        best = { pattern, value, prefixLength: prefix.length, patternLength: pattern.length, star, prefix, suffix };
      }
    }
  }
  return best;
}

function isExported(exportsMap, key) {
  if (Object.prototype.hasOwnProperty.call(exportsMap, key)) return hasExportTarget(exportsMap[key]);
  const best = matchWildcard(Object.entries(exportsMap), key, { allowEmpty: false });
  return best ? hasExportTarget(best.value) : false;
}

function extractImportTargets(entry, starValue) {
  if (typeof entry === "string") {
    return [starValue === null ? entry : entry.replaceAll("*", starValue)];
  }
  if (Array.isArray(entry)) {
    return entry.flatMap((item) => extractImportTargets(item, starValue));
  }
  if (entry && typeof entry === "object") {
    return Object.values(entry).flatMap((item) => extractImportTargets(item, starValue));
  }
  return [];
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
    const best = matchWildcard(Object.entries(paths), id, { allowEmpty: true });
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

function globCall(node) {
  if (!ts.isCallExpression(node) || node.arguments.length === 0) return null;
  let baseExpr;
  let name;
  if (ts.isPropertyAccessExpression(node.expression)) {
    baseExpr = node.expression.expression;
    name = node.expression.name.text;
  } else if (ts.isElementAccessExpression(node.expression) &&
      ts.isStringLiteralLike(node.expression.argumentExpression)) {
    baseExpr = node.expression.expression;
    name = node.expression.argumentExpression.text;
  }
  if ((name !== "glob" && name !== "globEager") ||
      !baseExpr ||
      !ts.isMetaProperty(baseExpr) ||
      baseExpr.keywordToken !== ts.SyntaxKind.ImportKeyword ||
      baseExpr.name.text !== "meta") {
    return null;
  }
  const arg = node.arguments[0];
  let patterns = [];
  if (ts.isStringLiteralLike(arg)) patterns = [arg];
  else if (ts.isArrayLiteralExpression(arg)) patterns = arg.elements.filter(ts.isStringLiteralLike);

  let base = null;
  const opts = node.arguments[1];
  if (opts && ts.isObjectLiteralExpression(opts)) {
    for (const prop of opts.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      const key = ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name) ? prop.name.text : null;
      if (key === "base" && ts.isStringLiteralLike(prop.initializer)) {
        base = prop.initializer.text;
      }
    }
  }
  return { patterns, base };
}

const SPECIFIC_WEB_PORTALS = new Set(["public", "student", "parent", "teacher"]);

const PORTAL_FORBIDDEN_ROUTE_PREFIXES = {
  public: [
    "parent/",
    "teacher/",
    "dashboard/",
    "daily-orbit/",
    "streak/",
    "training/",
    "report/",
    "exp-level/",
    "academy/",
    "astro-quiz/",
    "assignments/",
    "profile-settings/",
    "super-nova/",
    "stories/",
    "astro-buddy/",
    "showcase/",
    "achievement/",
    "star-duels/",
    "star-crew/",
    "events/",
    "brain-galaxy/",
    "leaderboard/",
    "(auth)/",
    "help/HelpTicketsPage",
  ],
  student: [
    "parent/",
    "teacher/",
    "(marketing)/",
    "profile-settings/subscription/",
    "(auth)/register/",
  ],
  parent: [
    "teacher/",
    "(marketing)/",
    "dashboard/",
    "daily-orbit/",
    "streak/",
    "training/",
    "exp-level/",
    "academy/",
    "astro-quiz/",
    "report/ReportPage",
    "super-nova/",
    "stories/",
    "astro-buddy/",
    "showcase/",
    "achievement/",
    "star-duels/",
    "star-crew/",
    "events/",
    "brain-galaxy/",
    "leaderboard/",
  ],
  teacher: [
    "parent/",
    "(marketing)/",
    "dashboard/",
    "daily-orbit/",
    "streak/",
    "training/",
    "exp-level/",
    "academy/",
    "astro-quiz/",
    "assignments/",
    "profile-settings/subscription/",
    "(auth)/register/",
    "report/ReportPage",
    "report/StudentReportCardPrintPage",
    "super-nova/",
    "stories/",
    "astro-buddy/",
    "showcase/",
    "achievement/",
    "star-duels/",
    "star-crew/",
    "events/",
    "brain-galaxy/",
    "leaderboard/",
    "pricing/",
  ],
};

function getWebPortalZone(relInWeb) {
  if (!relInWeb.startsWith("src/portals/")) return null;
  const parts = relInWeb.split("/");
  return parts[2] || null;
}

function webPortalViolation(fromFile, targetRealPath, owner, canonicalRoot) {
  if (owner.dir !== join(canonicalRoot, "apps", "web") || !fromFile) return;
  const fromRel = relative(owner.dir, fromFile).split(sep).join("/");
  if (fromRel.startsWith("..") || isAbsolute(fromRel)) return;
  const fromZone = getWebPortalZone(fromRel);

  const targetRelInWeb = relative(owner.dir, targetRealPath).split(sep).join("/");
  if (!targetRelInWeb.startsWith("..") && !isAbsolute(targetRelInWeb)) {
    const targetZone = getWebPortalZone(targetRelInWeb);
    if (SPECIFIC_WEB_PORTALS.has(targetZone)) {
      if (fromZone === "shared") return "shared portal code cannot import a specific portal";
      if (SPECIFIC_WEB_PORTALS.has(fromZone) && fromZone !== targetZone) {
        return "cannot import another web portal";
      }
      if (!fromZone && fromRel !== "vite.config.ts") {
        return "cannot import portal-specific entry code";
      }
    }
    if (SPECIFIC_WEB_PORTALS.has(fromZone)) {
      if (fromZone === "public" && targetRelInWeb.startsWith("src/components/auth/")) {
        return "portal cannot import auth component outside its ownership";
      }
      const routeMatch = /^src\/routes\/\$locale\/(.+)$/.exec(targetRelInWeb);
      if (routeMatch) {
        const routeRel = routeMatch[1];
        const forbidden = PORTAL_FORBIDDEN_ROUTE_PREFIXES[fromZone] ?? [];
        if (forbidden.some((prefix) => routeRel.startsWith(prefix))) {
          return fromZone === "public"
            ? "portal cannot import private route outside its ownership"
            : "portal cannot import route owned by another portal";
        }
      }
    }
  } else if (SPECIFIC_WEB_PORTALS.has(fromZone) && fromZone !== "student") {
    const targetRelRoot = relative(canonicalRoot, targetRealPath).split(sep).join("/");
    if (targetRelRoot.startsWith("packages/brain-games/")) {
      return "portal cannot import @planetlogi/brain-games";
    }
  }
}

function pathViolation(realPath, owner, canonicalRoot, fromFile = null) {
  if (isInside(realPath, owner.dir)) {
    return webPortalViolation(fromFile, realPath, owner, canonicalRoot);
  }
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

function expandBraces(pattern) {
  let depth = 0;
  let open = -1;
  const commas = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) {
        open = i;
        commas.length = 0;
      }
      depth++;
    } else if (ch === "," && depth === 1) {
      commas.push(i);
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && open !== -1) {
        if (commas.length > 0) {
          const prefix = pattern.slice(0, open);
          const suffix = pattern.slice(i + 1);
          const bounds = [open, ...commas, i];
          const out = [];
          for (let j = 0; j < bounds.length - 1; j++) {
            const alt = pattern.slice(bounds[j] + 1, bounds[j + 1]);
            out.push(...expandBraces(prefix + alt + suffix));
          }
          return out;
        }
        open = -1;
      }
    }
  }
  return [pattern];
}

function globMatches(pattern, cwd) {
  const results = [];
  for (const variant of expandBraces(pattern)) {
    const rawParts = variant.split("/").filter((part) => part !== "" && part !== ".");
    const normalized = [];
    for (const part of rawParts) {
      if (part === ".." &&
          normalized.length > 0 &&
          normalized[normalized.length - 1] !== ".." &&
          !GLOB_SEGMENT.test(normalized[normalized.length - 1])) {
        normalized.pop();
      } else {
        normalized.push(part);
      }
    }
    let walkRoot = resolve(cwd);
    let idx = 0;
    while (idx < normalized.length && normalized[idx] === "..") {
      walkRoot = dirname(walkRoot);
      idx++;
    }
    const rest = normalized.slice(idx);
    if (rest.length === 0 || !existsSync(walkRoot)) continue;

    let staticIdx = 0;
    while (staticIdx < rest.length - 1 && !GLOB_SEGMENT.test(rest[staticIdx])) {
      staticIdx++;
    }
    const subWalkRoot = staticIdx > 0 ? join(walkRoot, ...rest.slice(0, staticIdx)) : walkRoot;
    const subPattern = rest.slice(staticIdx).join("/");
    if (!subPattern || !existsSync(subWalkRoot)) continue;

    let realRoot;
    try {
      realRoot = realpathSync(subWalkRoot);
    } catch {
      continue;
    }
    const ancestors = new Set([realRoot]);

    function walk(dir, relDir) {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const full = join(dir, entry.name);
        const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
        let isDir = false;
        let broken = false;
        try {
          isDir = statSync(full).isDirectory();
        } catch {
          broken = true;
        }
        if (broken) {
          if (matchesGlob(rel, subPattern)) results.push(full);
          continue;
        }
        if (isDir) {
          let realChild;
          try {
            realChild = realpathSync(full);
          } catch {
            continue;
          }
          if (ancestors.has(realChild)) continue;
          ancestors.add(realChild);
          walk(full, rel);
          ancestors.delete(realChild);
        } else if (matchesGlob(rel, subPattern)) {
          results.push(full);
        }
      }
    }

    walk(subWalkRoot, "");
  }
  return results;
}

function extractCssImports(text) {
  const imports = [];
  let i = 0;
  let line = 1;
  let depth = 0;
  const len = text.length;

  function skipComment() {
    i += 2;
    while (i < len) {
      if (text[i] === "\n") line++;
      if (text[i] === "*" && text[i + 1] === "/") {
        i += 2;
        return;
      }
      i++;
    }
  }

  function skipWhitespaceAndComments() {
    while (i < len) {
      const ch = text[i];
      if (ch === "\n") {
        line++;
        i++;
      } else if (/\s/.test(ch)) {
        i++;
      } else if (ch === "/" && text[i + 1] === "*") {
        skipComment();
      } else {
        break;
      }
    }
  }

  function readString() {
    const quote = text[i++];
    let value = "";
    while (i < len) {
      const ch = text[i++];
      if (ch === "\\") {
        if (i < len) {
          const escaped = text[i++];
          if (escaped === "\n") line++;
          else value += escaped;
        }
      } else if (ch === quote) {
        return value;
      } else {
        if (ch === "\n") line++;
        value += ch;
      }
    }
    return value;
  }

  while (i < len) {
    const ch = text[i];
    if (ch === "\n") {
      line++;
      i++;
    } else if (ch === "/" && text[i + 1] === "*") {
      skipComment();
    } else if (ch === '"' || ch === "'") {
      readString();
    } else if (ch === "{") {
      depth++;
      i++;
    } else if (ch === "}") {
      if (depth > 0) depth--;
      i++;
    } else if (ch === "@" && depth === 0) {
      const atLine = line;
      i++;
      const start = i;
      while (i < len && /[A-Za-z0-9_-]/.test(text[i])) i++;
      if (text.slice(start, i).toLowerCase() === "import") {
        const posBefore = i;
        skipWhitespaceAndComments();
        const hadSep = i > posBefore;
        if (text[i] === '"' || text[i] === "'") {
          imports.push({ request: readString(), line: atLine });
        } else if (hadSep && text.slice(i, i + 4).toLowerCase() === "url(") {
          i += 4;
          skipWhitespaceAndComments();
          if (text[i] === '"' || text[i] === "'") {
            imports.push({ request: readString(), line: atLine });
          } else {
            let url = "";
            while (i < len && !/[\s)"']/.test(text[i]) && !(text[i] === "/" && text[i + 1] === "*")) {
              url += text[i++];
            }
            if (url) imports.push({ request: url, line: atLine });
          }
        }
      }
    } else {
      i++;
    }
  }
  return imports;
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
        imports: pkg.imports && typeof pkg.imports === "object" && !Array.isArray(pkg.imports) ? pkg.imports : {},
        options: compilerOptions(dir),
      });
    }
  }

  const errors = [];
  for (const owner of workspaces.values()) {
    function violation(file, request, seen = new Set()) {
      const seenKey = file + "\0" + request;
      if (seen.has(seenKey)) return;
      seen.add(seenKey);

      const id = stripQueryAndHash(request);
      if (!id) return;

      if (id.startsWith(".")) {
        const resolved = ts.resolveModuleName(id, file, owner.options, ts.sys).resolvedModule;
        if (resolved && !resolved.isExternalLibraryImport) {
          const reason = pathViolation(resolveCanonical(resolved.resolvedFileName), owner, canonicalRoot, file);
          if (reason) return reason;
        }
        return pathViolation(resolveCanonical(resolveFileCandidate(resolve(dirname(file), id))), owner, canonicalRoot, file);
      }

      if (id.startsWith("/")) {
        return pathViolation(resolveCanonical(resolveFileCandidate(resolve(owner.dir, "." + id))), owner, canonicalRoot, file) ??
          pathViolation(resolveCanonical(resolveFileCandidate(resolve(id))), owner, canonicalRoot, file);
      }

      const aliasTargets = matchTsPaths(id, owner.options, owner.dir);

      if (aliasTargets.length === 0 && id.startsWith("#")) {
        let entry;
        let starValue = null;
        if (Object.prototype.hasOwnProperty.call(owner.imports, id)) {
          entry = owner.imports[id];
        } else {
          const best = matchWildcard(Object.entries(owner.imports), id, { allowEmpty: false });
          if (best) {
            entry = best.value;
            starValue = id.slice(best.prefix.length, id.length - best.suffix.length);
          }
        }
        if (entry !== undefined) {
          const targets = extractImportTargets(entry, starValue);
          for (const target of targets) {
            if (target.startsWith(".")) {
              const candidate = resolveFileCandidate(resolve(owner.dir, target));
              if (candidateExists(candidate)) {
                return pathViolation(resolveCanonical(candidate), owner, canonicalRoot, file);
              }
            }
          }
          for (const target of targets) {
            const reason = target.startsWith(".")
              ? pathViolation(resolveCanonical(resolve(owner.dir, target)), owner, canonicalRoot, file)
              : violation(file, target, seen);
            if (reason) return reason;
          }
          return;
        }
      }

      const resolved = ts.resolveModuleName(id, file, owner.options, ts.sys).resolvedModule;

      if (resolved && !resolved.isExternalLibraryImport) {
        const reason = pathViolation(resolveCanonical(resolved.resolvedFileName), owner, canonicalRoot, file);
        if (reason) return reason;
        if (aliasTargets.length > 0) return;
      } else if (aliasTargets.length > 0) {
        for (const target of aliasTargets) {
          const candidate = resolveFileCandidate(target);
          if (candidateExists(candidate)) {
            return pathViolation(resolveCanonical(candidate), owner, canonicalRoot, file);
          }
        }
        for (const target of aliasTargets) {
          const reason = pathViolation(resolveCanonical(target), owner, canonicalRoot, file);
          if (reason) return reason;
        }
        return;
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
        if (name === "@planetlogi/brain-games" && owner.dir === join(canonicalRoot, "apps", "web")) {
          const fromRel = relative(owner.dir, file).split(sep).join("/");
          const fromZone = getWebPortalZone(fromRel);
          if (SPECIFIC_WEB_PORTALS.has(fromZone) && fromZone !== "student") {
            return "portal cannot import @planetlogi/brain-games";
          }
        }
      }
    }

    function globBaseViolation(realBase, hasGlob, fromFile, checkBoundaryEscape = true) {
      const reason = pathViolation(realBase, owner, canonicalRoot, fromFile);
      if (reason) return reason;
      if (!hasGlob) return;
      if (realBase === join(canonicalRoot, "apps")) return "cannot import another app";
      if (realBase === join(canonicalRoot, "packages")) return "use the public package export";
      if (checkBoundaryEscape && !isInside(realBase, owner.dir)) return "glob escapes workspace boundary";
      if (isInside(realBase, owner.dir) && relative(owner.dir, realBase).split(sep).includes("node_modules")) {
        return "glob cannot scan node_modules";
      }
    }

    function checkGlobCall(file, call) {
      const { patterns, base } = call;
      let cwd = dirname(file);
      let baseViolation = null;

      if (base !== null) {
        const baseDir = base.startsWith("/") ? resolve(owner.dir, "." + base) : resolve(dirname(file), base);
        baseViolation = globBaseViolation(resolveCanonical(baseDir), true, file);
        if (!baseViolation && base.startsWith("/")) {
          const absBase = resolve(base);
          if (absBase !== baseDir) {
            const realAbs = resolveCanonical(absBase);
            if (isInside(realAbs, canonicalRoot) && !isInside(realAbs, owner.dir)) {
              baseViolation = globBaseViolation(realAbs, true, file);
            }
          }
        }
        cwd = baseDir;
      }

      const excludedPaths = new Set();
      for (const patternNode of patterns) {
        const raw = patternNode.text;
        if (!raw.startsWith("!")) continue;
        const neg = raw.slice(1);
        const isRootRel = neg.startsWith("/");
        const negCwd = isRootRel ? owner.dir : cwd;
        const negExpr = isRootRel ? neg.slice(1) : neg;
        for (const match of globMatches(negExpr, negCwd)) {
          excludedPaths.add(resolve(match));
        }
      }

      const results = [];
      for (const patternNode of patterns) {
        const pattern = patternNode.text;
        if (pattern.startsWith("!")) continue;
        if (baseViolation) {
          results.push({ patternNode, reason: baseViolation });
          continue;
        }
        const hasGlob = GLOB_SEGMENT.test(pattern);
        let reason;

        if (!pattern.startsWith(".") && !pattern.startsWith("/")) {
          const prefix = hasGlob ? staticPrefixSegments(pattern).join("/") : pattern;
          reason = violation(file, prefix || pattern);
        } else {
          const prefixSegments = staticPrefixSegments(pattern);
          const isRootRelative = pattern.startsWith("/");
          const staticBase = prefixSegments.join("/") || (isRootRelative ? "/" : ".");

          if (!isRootRelative) {
            reason = globBaseViolation(resolveCanonical(resolve(cwd, staticBase)), hasGlob, file);
          } else {
            const viteCandidate = resolve(owner.dir, "." + staticBase);
            reason = globBaseViolation(resolveCanonical(viteCandidate), hasGlob, file);
            if (!reason) {
              const absCandidate = resolve(staticBase);
              if (absCandidate !== viteCandidate) {
                const realAbs = resolveCanonical(absCandidate);
                if (isInside(realAbs, canonicalRoot) && !isInside(realAbs, owner.dir)) {
                  reason = globBaseViolation(realAbs, hasGlob, file);
                }
              }
            }
          }

          if (!reason) {
            const matchCwd = isRootRelative ? owner.dir : cwd;
            const globExpr = isRootRelative ? pattern.slice(1) : pattern;
            for (const match of globMatches(globExpr, matchCwd)) {
              const full = resolve(match);
              if (excludedPaths.has(full)) continue;
              const matchReason = pathViolation(resolveCanonical(full), owner, canonicalRoot, file);
              if (matchReason) {
                reason = matchReason;
                break;
              }
            }
          }
        }

        if (reason) results.push({ patternNode, reason });
      }
      return results;
    }

    for (const file of sources(owner.dir)) {
      const text = readFileSync(file, "utf8");
      function report(request, line, reason) {
        if (reason) errors.push(`${relative(canonicalRoot, file).split(sep).join("/")}:${line} ${request} — ${reason}`);
      }
      if (file.endsWith(".css")) {
        for (const { request, line } of extractCssImports(text)) {
          report(request, line, violation(file, request));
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
        const call = globCall(node);
        if (call) {
          for (const { patternNode, reason } of checkGlobCall(file, call)) {
            const { line } = source.getLineAndCharacterOfPosition(patternNode.getStart(source));
            report(patternNode.text, line + 1, reason);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const errors = checkBoundaries(process.cwd());
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else console.log("Workspace import boundaries passed.");
}
