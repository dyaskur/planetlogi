import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const UNITS = ["B", "KiB", "MiB", "GiB"];

export function formatBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return "n/a";
  const sign = bytes < 0 ? "-" : "";
  const abs = Math.abs(bytes);
  if (abs < 1024) return `${sign}${abs} B`;
  let value = abs;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${sign}${value.toFixed(1)} ${UNITS[unitIndex]}`;
}

export function formatDelta(delta) {
  if (delta == null || !Number.isFinite(delta)) return "n/a";
  if (delta === 0) return "0 B";
  return `${delta > 0 ? "+" : "-"}${formatBytes(Math.abs(delta))}`;
}

export function formatPercent(percent) {
  if (percent == null || !Number.isFinite(percent)) return "n/a";
  if (percent === 0) return "0.0%";
  return `${percent > 0 ? "+" : "-"}${Math.abs(percent).toFixed(1)}%`;
}

export function escapeMarkdown(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "\\|")
    .replaceAll("`", "\\`")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]");
}

function percentDelta(baseBytes, headBytes) {
  if (baseBytes == null || headBytes == null) return null;
  if (baseBytes === 0) return headBytes === 0 ? 0 : null;
  return ((headBytes - baseBytes) / baseBytes) * 100;
}

function buildMetric(baseBytes, headBytes, baseAvailable) {
  if (!baseAvailable || baseBytes == null || headBytes == null) {
    return {
      base: baseBytes ?? null,
      head: headBytes ?? null,
      delta: null,
      percent: null,
    };
  }
  const delta = headBytes - baseBytes;
  return {
    base: baseBytes,
    head: headBytes,
    delta,
    percent: percentDelta(baseBytes, headBytes),
  };
}

function sizeStatus(baseBytes, headBytes, baseAvailable) {
  if (!baseAvailable || baseBytes == null) return "baseline unavailable";
  if (headBytes == null) return "removed";
  if (baseBytes === 0 && headBytes > 0) return "new";
  if (headBytes === baseBytes) return "unchanged";
  return headBytes > baseBytes ? "larger" : "smaller";
}

function compareBucket(baseBucket, headBucket, baseAvailable) {
  const baseRaw = baseBucket?.raw?.total ?? baseBucket?.raw ?? null;
  const headRaw = headBucket?.raw?.total ?? headBucket?.raw ?? null;
  const raw = buildMetric(baseRaw, headRaw, baseAvailable);
  const gzip = buildMetric(
    baseBucket?.gzip?.total ?? null,
    headBucket?.gzip?.total ?? null,
    baseAvailable
  );
  const status = sizeStatus(baseRaw, headRaw, baseAvailable);
  return { status, raw, gzip };
}

function validateSizeDoc(doc) {
  return Boolean(
    doc &&
      typeof doc === "object" &&
      doc.site &&
      doc.site.raw &&
      doc.site.gzip &&
      doc.routes &&
      typeof doc.routes === "object"
  );
}

export function comparePageSizes(headDoc, baseDoc) {
  if (!validateSizeDoc(headDoc)) {
    throw new Error("compare-page-sizes: invalid head page-sizes document");
  }
  let base = baseDoc;
  let baseError = null;
  let baseAvailable = true;
  if (!base) {
    base = null;
    baseAvailable = false;
  } else if (!validateSizeDoc(base)) {
    base = null;
    baseError = "invalid base page-sizes document";
    baseAvailable = false;
  }

  const baseRoutes = base ? base.routes : {};
  const headRoutes = headDoc.routes;
  const routeUrls = [...new Set([...Object.keys(headRoutes), ...Object.keys(baseRoutes)])].sort();

  const routes = {};
  for (const url of routeUrls) {
    const baseRoute = baseRoutes[url] ?? null;
    const headRoute = headRoutes[url] ?? null;
    const comparison = compareBucket(baseRoute, headRoute, baseAvailable && Boolean(baseRoute));
    let status = comparison.status;
    if (baseAvailable && !baseRoute && headRoute) status = "new";
    if (baseAvailable && baseRoute && !headRoute) status = "removed";

    routes[url] = {
      url,
      status,
      raw: {
        base: baseRoute?.raw?.total ?? null,
        head: headRoute?.raw?.total ?? null,
        delta: baseAvailable && baseRoute && headRoute ? headRoute.raw.total - baseRoute.raw.total : null,
        percent:
          baseAvailable && baseRoute && headRoute
            ? percentDelta(baseRoute.raw.total, headRoute.raw.total)
            : null,
      },
      gzip: {
        base: baseRoute?.gzip?.total ?? null,
        head: headRoute?.gzip?.total ?? null,
        delta: baseAvailable && baseRoute && headRoute ? headRoute.gzip.total - baseRoute.gzip.total : null,
        percent:
          baseAvailable && baseRoute && headRoute
            ? percentDelta(baseRoute.gzip.total, headRoute.gzip.total)
            : null,
      },
      breakdown: {
        raw: { base: baseRoute?.raw ?? null, head: headRoute?.raw ?? null },
        gzip: { base: baseRoute?.gzip ?? null, head: headRoute?.gzip ?? null },
      },
    };
  }

  const site = compareBucket(base?.site ?? null, headDoc.site, baseAvailable && Boolean(base?.site));
  const baseChunks = new Map(
    (base?.site?.allChunks ?? base?.site?.topChunks ?? []).map((chunk) => [chunk.path, chunk])
  );
  const headChunks = headDoc.site.topChunks ?? [];
  const chunks = headChunks.map((chunk) => {
    const baseChunk = baseChunks.get(chunk.path);
    const raw = buildMetric(baseChunk?.raw ?? null, chunk.raw, baseAvailable && Boolean(baseChunk));
    const status = !baseAvailable || !baseChunk ? (baseAvailable ? "new" : "baseline unavailable") : raw.delta === 0 ? "unchanged" : raw.delta > 0 ? "larger" : "smaller";
    return {
      path: chunk.path,
      type: chunk.type,
      raw,
      gzip: buildMetric(baseChunk?.gzip ?? null, chunk.gzip, baseAvailable && Boolean(baseChunk)),
      status,
    };
  });

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    baseAvailable: baseAvailable && Boolean(base),
    baseError,
    headCommit: headDoc.commit ?? null,
    baseCommit: base?.commit ?? null,
    routes,
    site,
    chunks,
  };
}

function cellMetric(metric, formatValue) {
  return {
    base: metric.base == null ? "n/a" : formatValue(metric.base),
    head: metric.head == null ? "n/a" : formatValue(metric.head),
    delta: metric.delta == null ? "n/a" : formatDelta(metric.delta),
    percent: metric.percent == null ? "n/a" : formatPercent(metric.percent),
  };
}

function routeRow(label, comparison) {
  const raw = cellMetric(comparison.raw, formatBytes);
  const gzip = cellMetric(comparison.gzip, formatBytes);
  return `| ${label} | ${raw.base} | ${raw.head} | ${raw.delta} | ${raw.percent} | ${gzip.base} | ${gzip.head} | ${gzip.delta} | ${gzip.percent} | ${comparison.status} |`;
}

export function renderSizeMarkdown(compare, options = {}) {
  const lines = [];
  lines.push("## Frontend Bundle Size Diff");
  lines.push("");
  lines.push(
    `- Head commit: \`${escapeMarkdown(compare.headCommit ?? options.headCommit ?? "unknown")}\``
  );
  lines.push(
    `- Base commit: ${
      compare.baseAvailable
        ? `\`${escapeMarkdown(compare.baseCommit ?? options.baseCommit ?? "unknown")}\``
        : "unavailable (baseline build missing or failed)"
    }`
  );
  if (!compare.baseAvailable) {
    lines.push("");
    lines.push(
      "> **Baseline unavailable** — base web bundle could not be built, so only head sizes are shown. No regression gate is applied."
    );
  }
  lines.push("");
  lines.push(
    "| Route | Raw base | Raw head | Raw delta | Raw % | Gzip base | Gzip head | Gzip delta | Gzip % | Status |"
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---|");
  const routeUrls = Object.keys(compare.routes);
  for (const url of routeUrls) {
    lines.push(routeRow(`\`${escapeMarkdown(url)}\``, compare.routes[url]));
  }
  lines.push(routeRow("**Site total**", compare.site));
  lines.push("");

  if (compare.chunks && compare.chunks.length > 0) {
    lines.push("### Largest JS/CSS Chunks (head top 10)");
    lines.push("");
    lines.push("| Chunk | Type | Raw | Gzip | Raw delta | Status |");
    lines.push("|---|---|---:|---:|---:|---|");
    for (const chunk of compare.chunks) {
      lines.push(
        `| \`${escapeMarkdown(chunk.path)}\` | ${chunk.type} | ${formatBytes(chunk.raw.head)} | ${formatBytes(chunk.gzip.head)} | ${
          chunk.raw.delta == null ? "n/a" : formatDelta(chunk.raw.delta)
        } | ${chunk.status} |`
      );
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function requireOptionValue(argv, index, option) {
  const value = argv[index];
  if (index >= argv.length || !value || value.startsWith("--")) {
    throw new Error(`compare-page-sizes: missing value for ${option}`);
  }
  return value;
}

function parseArgs(argv) {
  const options = { head: null, base: null, out: null, markdown: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--head") options.head = requireOptionValue(argv, ++i, "--head");
    else if (arg === "--base") options.base = requireOptionValue(argv, ++i, "--base");
    else if (arg === "--out") options.out = requireOptionValue(argv, ++i, "--out");
    else if (arg === "--markdown") options.markdown = requireOptionValue(argv, ++i, "--markdown");
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else if (!options.head) options.head = arg;
    else if (!options.base) options.base = arg;
    else if (!options.out) options.out = arg;
  }
  if (!options.head) throw new Error("compare-page-sizes: --head <page-sizes.json> is required");
  return options;
}

function readJsonOptional(path) {
  if (!path || !existsSync(path)) return { doc: null, error: "file not found" };
  try {
    return { doc: JSON.parse(readFileSync(path, "utf8")), error: null };
  } catch (err) {
    return { doc: null, error: `failed to parse JSON: ${err.message}` };
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMainModule()) {
  const options = parseArgs(process.argv.slice(2));
  const headRead = readJsonOptional(options.head);
  if (!headRead.doc) {
    throw new Error(`compare-page-sizes: head sizes unavailable (${options.head}: ${headRead.error})`);
  }
  const baseRead = options.base ? readJsonOptional(options.base) : { doc: null, error: "not provided" };
  const comparison = comparePageSizes(headRead.doc, baseRead.doc);
  if (!comparison.baseAvailable && baseRead.error && baseRead.error !== "not provided") {
    comparison.baseError = baseRead.error;
  }
  const json = `${JSON.stringify(comparison, null, 2)}\n`;
  if (options.out) {
    mkdirSync(dirname(resolve(options.out)), { recursive: true });
    writeFileSync(options.out, json, "utf8");
  } else {
    process.stdout.write(json);
  }
  if (options.markdown) {
    const markdown = renderSizeMarkdown(comparison);
    mkdirSync(dirname(resolve(options.markdown)), { recursive: true });
    writeFileSync(options.markdown, markdown, "utf8");
  }
  const statusMessage = `Compared page sizes (base ${
    comparison.baseAvailable ? "available" : "unavailable"
  }) -> ${options.out ?? "stdout"}`;
  if (options.out) {
    console.log(statusMessage);
  } else {
    console.error(statusMessage);
  }
}
