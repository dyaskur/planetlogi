import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { escapeMarkdown } from "./compare-page-sizes.mjs";

export { escapeMarkdown };

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function isSafeShotImagePath(value) {
  return typeof value === "string" && /^(?:base|head|diff)\/[A-Za-z0-9._-]+\.png$/.test(value);
}

export function sanitizeRunUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

export function sanitizeGalleryUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed || /\s/.test(trimmed) || /[?#]/.test(trimmed)) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

export function escapeMarkdownUrl(value) {
  return String(value ?? "")
    .replaceAll("(", "%28")
    .replaceAll(")", "%29");
}

export function countStatuses(shots) {
  const summary = {
    total: shots.length,
    changed: 0,
    unchanged: 0,
    added: 0,
    removed: 0,
    error: 0,
  };
  for (const shot of shots) {
    const status = shot?.status;
    if (Object.hasOwn(summary, status) && status !== "total") {
      summary[status] += 1;
    }
  }
  return summary;
}

function normalizeSummary(compare) {
  if (Array.isArray(compare?.shots)) return countStatuses(compare.shots);
  const source = compare?.summary ?? {};
  const shots = [];
  for (const [status, count] of Object.entries(source)) {
    if (status === "total" || !Number.isFinite(count)) continue;
    for (let i = 0; i < count; i += 1) shots.push({ status });
  }
  return countStatuses(shots);
}

function formatDiffPercent(value) {
  if (value == null || !Number.isFinite(value)) return "n/a";
  return `${value.toFixed(2)}%`;
}

function dimensionsLabel(dimensions) {
  if (!dimensions || !Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height)) {
    return "n/a";
  }
  return `${dimensions.width}×${dimensions.height}`;
}

function viewportLabel(viewport) {
  if (!viewport) return "n/a";
  return `${viewport.name ?? `${viewport.width}×${viewport.height}`} (${viewport.width}×${viewport.height})`;
}

function imagePane(title, imagePath, shotId, dimensionsLabelText, placeholderText) {
  const src = isSafeShotImagePath(imagePath) ? imagePath : null;
  if (!src) {
    return `<figure class="pane">
          <figcaption>${escapeHtml(title)}</figcaption>
          <div class="placeholder">${escapeHtml(placeholderText ?? "Unavailable")}</div>
          <p class="dimensions">${escapeHtml(dimensionsLabelText ?? "n/a")}</p>
        </figure>`;
  }
  return `<figure class="pane">
          <figcaption>${escapeHtml(title)}</figcaption>
          <a class="image-link" href="${escapeHtml(src)}" target="_blank" rel="noopener">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(`${shotId} ${title.toLowerCase()} screenshot`)}" loading="lazy" />
          </a>
          <p class="dimensions">${escapeHtml(dimensionsLabelText ?? "n/a")}</p>
        </figure>`;
}

export function renderGalleryHtml(compare, options = {}) {
  const shots = Array.isArray(compare?.shots) ? compare.shots : [];
  const summary = normalizeSummary(compare);
  const headCommit = compare?.headCommit ?? options.headCommit ?? "unknown";
  const baseCommit = compare?.baseCommit ?? options.baseCommit ?? null;
  const runUrl = sanitizeRunUrl(options.runUrl);
  const artifactName = options.artifactName ?? "planetlogi-preview-screenshots";
  const baselineAvailable =
    compare?.baseAvailable !== false && shots.some((shot) => isSafeShotImagePath(shot.baseImage));

  const cards = shots
    .map((shot) => {
      const status = String(shot.status ?? "unknown");
      const viewport = shot.viewport ?? {};
      const diffText = formatDiffPercent(shot.diffPercent);
      const changedDetail =
        shot.changedPixels != null && shot.totalPixels != null
          ? `${shot.changedPixels.toLocaleString("en-US")} / ${shot.totalPixels.toLocaleString("en-US")} px changed`
          : null;
      const notes = [];
      if (changedDetail) notes.push(changedDetail);
      if (shot.sizeMismatch) notes.push("image dimensions differ");
      if (shot.withinNoiseFloor === true && status === "unchanged") notes.push("within noise floor");
      if (shot.error) notes.push(shot.error);
      if (shot.baseError) notes.push(shot.baseError);

      const baseDims = shot.baseDimensions ? dimensionsLabel(shot.baseDimensions) : null;
      const headDims = shot.headDimensions ? dimensionsLabel(shot.headDimensions) : null;
      const hasUnionDims =
        Number.isFinite(shot.unionWidth) && Number.isFinite(shot.unionHeight);
      const diffDims = shot.diffImage
        ? shot.sizeMismatch && hasUnionDims
          ? `${shot.unionWidth}×${shot.unionHeight} union canvas`
          : `${viewport.width ?? "?"}×${viewport.height ?? "?"} union canvas`
        : null;

      return `<article class="shot-card" data-status="${escapeHtml(status)}" data-shot-id="${escapeHtml(shot.id)}">
        <div class="shot-header">
          <div>
            <h2>${escapeHtml(shot.id)}</h2>
            <p class="shot-route">${escapeHtml(shot.route)} · ${escapeHtml(viewportLabel(shot.viewport))}</p>
          </div>
          <span class="status-badge status-${escapeHtml(status)}">${escapeHtml(status)}</span>
        </div>
        <div class="shot-metrics">
          <span><strong>Diff:</strong> ${escapeHtml(diffText)}</span>
          <span><strong>Base:</strong> ${escapeHtml(baseDims ?? "n/a")}</span>
          <span><strong>Head:</strong> ${escapeHtml(headDims ?? "n/a")}</span>
          ${notes.length > 0 ? `<span class="metric-note">${escapeHtml(notes.join(" · "))}</span>` : ""}
        </div>
        <div class="panes">
          ${imagePane("Base", shot.baseImage, shot.id, baseDims, "Baseline unavailable")}
          ${imagePane("Head", shot.headImage, shot.id, headDims, "Head screenshot unavailable")}
          ${imagePane("Diff", shot.diffImage, shot.id, diffDims, "No diff available")}
        </div>
      </article>`;
    })
    .join("\n");

  const summaryCards = [
    ["changed", summary.changed],
    ["unchanged", summary.unchanged],
    ["added", summary.added],
    ["removed", summary.removed],
    ...(summary.error > 0 ? [["error", summary.error]] : []),
  ]
    .map(
      ([status, count]) => `<div class="summary-card summary-${escapeHtml(status)}">
          <span class="summary-count">${escapeHtml(count)}</span>
          <span class="summary-label">${escapeHtml(status)}</span>
        </div>`
    )
    .join("\n");

  const runLink = runUrl
    ? `<p class="run-link">Artifacts: <a href="${escapeHtml(`${runUrl}#artifacts`)}" target="_blank" rel="noopener">${escapeHtml(artifactName)}</a> · <a href="${escapeHtml(runUrl)}" target="_blank" rel="noopener">Workflow run</a></p>`
    : `<p class="run-link">Artifact: <code>${escapeHtml(artifactName)}</code> (contains <code>shots/index.html</code>, <code>base/</code>, <code>head/</code>, and <code>diff/</code>)</p>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>PlanetLogi Preview Screenshots &amp; Pixel Diff</title>
  <style>
    :root { color-scheme: dark; --bg: #080d20; --panel: #111a36; --panel-2: #182348; --border: #2b3a6b; --text: #eef2ff; --muted: #9fb0d8; --accent: #22d3ee; --changed: #fb7185; --added: #fbbf24; --unchanged: #34d399; --removed: #a78bfa; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: radial-gradient(circle at top, #172554 0%, var(--bg) 48%); color: var(--text); min-height: 100vh; }
    .wrap { max-width: 1480px; margin: 0 auto; padding: 28px 20px 56px; }
    header.hero { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 20px; align-items: flex-end; margin-bottom: 22px; }
    h1 { font-size: clamp(1.6rem, 3vw, 2.4rem); margin: 0 0 8px; letter-spacing: -0.02em; }
    .subtitle { margin: 0; color: var(--muted); font-size: 0.95rem; }
    .commits { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; font-size: 0.8rem; color: var(--muted); }
    code, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #0c1430; border: 1px solid var(--border); border-radius: 6px; padding: 2px 6px; color: #c7d7ff; }
    .summary { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 18px; }
    .summary-card { min-width: 116px; background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 2px; }
    .summary-count { font-size: 1.7rem; font-weight: 800; line-height: 1; }
    .summary-label { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
    .summary-changed .summary-count { color: var(--changed); }
    .summary-added .summary-count { color: var(--added); }
    .summary-unchanged .summary-count { color: var(--unchanged); }
    .summary-removed .summary-count { color: var(--removed); }
    .summary-error .summary-count { color: #f43f5e; }
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 22px; }
    .filter-btn { appearance: none; border: 1px solid var(--border); background: var(--panel); color: var(--text); border-radius: 999px; padding: 9px 15px; font-weight: 700; font-size: 0.85rem; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; min-height: 40px; }
    .filter-btn:hover { border-color: var(--accent); }
    .filter-btn.active { background: var(--accent); color: #03142a; border-color: var(--accent); }
    .filter-btn .count { background: rgba(0,0,0,0.22); border-radius: 999px; padding: 1px 7px; font-size: 0.75rem; }
    .visible-count { margin-left: auto; color: var(--muted); font-size: 0.82rem; }
    .run-link { color: var(--muted); font-size: 0.86rem; margin: 0 0 22px; }
    .run-link a { color: var(--accent); }
    .baseline-note { background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.45); color: #fde68a; border-radius: 12px; padding: 11px 14px; margin-bottom: 20px; font-size: 0.88rem; }
    .shot-card { background: var(--panel); border: 1px solid var(--border); border-radius: 18px; padding: 18px; margin-bottom: 22px; box-shadow: 0 18px 40px rgba(0,0,0,0.25); }
    .shot-card.is-hidden { display: none; }
    .shot-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
    .shot-header h2 { margin: 0 0 4px; font-size: 1.15rem; }
    .shot-route { margin: 0; color: var(--muted); font-size: 0.82rem; }
    .status-badge { border-radius: 999px; padding: 5px 11px; font-size: 0.76rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; border: 1px solid transparent; }
    .status-changed { background: rgba(251, 113, 133, 0.18); color: #fecdd3; border-color: rgba(251, 113, 133, 0.5); }
    .status-added { background: rgba(251, 191, 36, 0.18); color: #fde68a; border-color: rgba(251, 191, 36, 0.5); }
    .status-unchanged { background: rgba(52, 211, 153, 0.16); color: #a7f3d0; border-color: rgba(52, 211, 153, 0.45); }
    .status-removed { background: rgba(167, 139, 250, 0.18); color: #ddd6fe; border-color: rgba(167, 139, 250, 0.5); }
    .status-error { background: rgba(244, 63, 94, 0.2); color: #fecdd3; border-color: rgba(244, 63, 94, 0.55); }
    .shot-metrics { display: flex; flex-wrap: wrap; gap: 8px 18px; color: var(--muted); font-size: 0.82rem; margin-bottom: 14px; }
    .shot-metrics strong { color: var(--text); }
    .metric-note { color: #fbd38d; }
    .panes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .pane { margin: 0; background: #0b1229; border: 1px solid var(--border); border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .pane figcaption { font-size: 0.78rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
    .image-link { display: block; background: #030712; border-radius: 8px; overflow: hidden; border: 1px solid #1f2c55; }
    .image-link img { display: block; width: 100%; height: auto; }
    .placeholder { display: flex; align-items: center; justify-content: center; min-height: 150px; border: 1px dashed var(--border); border-radius: 8px; color: var(--muted); font-size: 0.82rem; text-align: center; padding: 12px; background: rgba(3, 7, 18, 0.5); }
    .dimensions { margin: 0; font-size: 0.74rem; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    @media (max-width: 960px) { .panes { grid-template-columns: 1fr; } }
    @media (max-width: 640px) { .wrap { padding: 18px 12px 44px; } .shot-card { padding: 14px; } .visible-count { width: 100%; margin-left: 0; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div>
        <h1>PlanetLogi Preview Screenshots &amp; Pixel Diff</h1>
        <p class="subtitle">Deterministic Chromium captures across desktop, tablet, and mobile viewports.</p>
        <div class="commits">
          <span>Head: <code>${escapeHtml(headCommit)}</code></span>
          <span>Base: ${baseCommit ? `<code>${escapeHtml(baseCommit)}</code>` : "baseline unavailable"}</span>
          <span>Generated: <code>${escapeHtml(compare?.generatedAt ?? "n/a")}</code></span>
        </div>
      </div>
    </header>

    <section class="summary" aria-label="Summary counts">
      ${summaryCards}
    </section>

    ${baselineAvailable ? "" : `<div class="baseline-note">Baseline screenshots are unavailable${compare?.baseNote ? ` (${escapeHtml(compare.baseNote)})` : ""}. Head screenshots are marked <strong>added</strong>.</div>`}

    <div class="toolbar" role="toolbar" aria-label="Filter screenshots by status">
      <button type="button" class="filter-btn active" data-filter="all">All <span class="count">${escapeHtml(summary.total)}</span></button>
      <button type="button" class="filter-btn" data-filter="changed">Changed <span class="count">${escapeHtml(summary.changed)}</span></button>
      <button type="button" class="filter-btn" data-filter="added">Added <span class="count">${escapeHtml(summary.added)}</span></button>
      <button type="button" class="filter-btn" data-filter="unchanged">Unchanged <span class="count">${escapeHtml(summary.unchanged)}</span></button>
      <button type="button" class="filter-btn" data-filter="removed">Removed <span class="count">${escapeHtml(summary.removed)}</span></button>
      ${
        summary.error > 0
          ? `<button type="button" class="filter-btn" data-filter="error">Error <span class="count">${escapeHtml(summary.error)}</span></button>`
          : ""
      }
      <span class="visible-count" id="visible-count">${escapeHtml(summary.total)} shown</span>
    </div>

    ${runLink}

    <main class="shots">
      ${cards || `<div class="baseline-note">No screenshots were captured.</div>`}
    </main>
  </div>
  <script>
    (function () {
      var buttons = Array.prototype.slice.call(document.querySelectorAll(".filter-btn[data-filter]"));
      var cards = Array.prototype.slice.call(document.querySelectorAll(".shot-card"));
      var counter = document.getElementById("visible-count");
      function applyFilter(filter) {
        buttons.forEach(function (button) {
          button.classList.toggle("active", button.getAttribute("data-filter") === filter);
        });
        var visible = 0;
        cards.forEach(function (card) {
          var show = filter === "all" || card.getAttribute("data-status") === filter;
          card.classList.toggle("is-hidden", !show);
          if (show) visible += 1;
        });
        if (counter) counter.textContent = visible + " shown";
      }
      buttons.forEach(function (button) {
        button.addEventListener("click", function () {
          applyFilter(button.getAttribute("data-filter") || "all");
        });
      });
    })();
  </script>
</body>
</html>
`;
}

function inlineImgTag(galleryUrl, imagePath, altText, viewport) {
  if (!galleryUrl || !isSafeShotImagePath(imagePath)) return null;
  const width = viewport?.name === "mobile" || (Number.isFinite(viewport?.width) && viewport.width <= 480) ? 180 : 280;
  const src = `${galleryUrl}/${imagePath}`;
  return `<a href="${escapeHtml(src)}"><img src="${escapeHtml(src)}" width="${width}" alt="${escapeHtml(altText)}"></a>`;
}

export function renderShotsMarkdown(compare, options = {}) {
  const shots = Array.isArray(compare?.shots) ? compare.shots : [];
  const summary = normalizeSummary(compare);
  const runUrl = sanitizeRunUrl(options.runUrl);
  const galleryUrl = sanitizeGalleryUrl(options.galleryUrl);
  const artifactName = options.artifactName ?? "planetlogi-preview-screenshots";
  const changedShots = shots.filter((shot) =>
    ["changed", "added", "removed", "error"].includes(String(shot?.status ?? ""))
  );
  const lines = [];

  lines.push("## Preview Screenshots & Diff");
  lines.push("");
  if (galleryUrl) {
    lines.push(
      `**[View all screenshots (interactive gallery)](${escapeMarkdownUrl(`${galleryUrl}/`)})** — full-page, base/head/diff comparison, all viewports.`
    );
    lines.push("");
  }
  lines.push(`- Head commit: \`${escapeMarkdown(compare?.headCommit ?? options.headCommit ?? "unknown")}\``);
  lines.push(
    `- Base commit: ${
      compare?.baseAvailable === false || !shots.some((shot) => isSafeShotImagePath(shot.baseImage))
        ? "unavailable (baseline screenshots missing)"
        : `\`${escapeMarkdown(compare?.baseCommit ?? options.baseCommit ?? "unknown")}\``
    }`
  );
  lines.push(
    `- Summary: **${summary.total} shots** — ${summary.changed} changed · ${summary.unchanged} unchanged · ${summary.added} added · ${summary.removed} removed${
      summary.error > 0 ? ` · ${summary.error} error` : ""
    }`
  );
  lines.push("");
  if (runUrl) {
    lines.push(
      galleryUrl
        ? `Artifacts: [${escapeMarkdown(artifactName)}](${escapeMarkdownUrl(`${runUrl}#artifacts`)}) · [Workflow run](${escapeMarkdownUrl(runUrl)})`
        : `Artifacts: [${escapeMarkdown(artifactName)}](${escapeMarkdownUrl(`${runUrl}#artifacts`)}) · [Workflow run](${escapeMarkdownUrl(runUrl)}) — open the artifact and download \`shots/index.html\` for the interactive gallery.`
    );
  } else {
    lines.push(
      galleryUrl
        ? `Artifact: \`${escapeMarkdown(artifactName)}\``
        : `Artifact: \`${escapeMarkdown(artifactName)}\` — open \`shots/index.html\` from the workflow artifact for the interactive gallery.`
    );
  }
  if (compare?.baseAvailable === false) {
    lines.push("");
    lines.push(
      `> **Baseline unavailable**${compare?.baseNote ? ` (${escapeMarkdown(compare.baseNote)})` : ""} — all head screenshots are marked **added**.`
    );
  }
  lines.push("");

  if (galleryUrl && changedShots.length > 0) {
    lines.push("<details open>");
    lines.push(`<summary><b>Changed from base</b> (${changedShots.length})</summary>`);
    lines.push("");
    lines.push("| Screen | Before (`base`) | After (`head`) | Diff |");
    lines.push("| --- | :---: | :---: | :---: |");
    for (const shot of changedShots) {
      const baseDims = shot.baseDimensions ? dimensionsLabel(shot.baseDimensions) : "n/a";
      const headDims = shot.headDimensions ? dimensionsLabel(shot.headDimensions) : "n/a";
      const metaParts = [
        `**${escapeMarkdown(shot.status)}**`,
        shot.diffPercent != null ? escapeMarkdown(formatDiffPercent(shot.diffPercent)) : null,
        shot.changedPixels != null ? `${shot.changedPixels.toLocaleString("en-US")} px` : null,
        shot.sizeMismatch ? `${escapeMarkdown(baseDims)} → ${escapeMarkdown(headDims)}` : null,
      ].filter(Boolean);
      const label = `${escapeMarkdown(shot.id)}<br><sub>${escapeMarkdown(shot.route)} · ${escapeMarkdown(viewportLabel(shot.viewport))}</sub><br><sub>${metaParts.join(" · ")}</sub>`;
      const beforeCell =
        inlineImgTag(galleryUrl, shot.baseImage, `${shot.id} before`, shot.viewport) ?? "_unavailable_";
      const afterCell =
        inlineImgTag(galleryUrl, shot.headImage, `${shot.id} after`, shot.viewport) ?? "_unavailable_";
      const diffCell =
        inlineImgTag(galleryUrl, shot.diffImage, `${shot.id} diff`, shot.viewport) ?? "_unavailable_";
      lines.push(`| ${label} | ${beforeCell} | ${afterCell} | ${diffCell} |`);
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  if (galleryUrl && shots.length > 0) {
    lines.push("<details>");
    lines.push(`<summary><b>All screenshots</b> (${shots.length})</summary>`);
    lines.push("");
    lines.push("| Screen | Status | Preview (`head`) |");
    lines.push("| --- | --- | :---: |");
    for (const shot of shots) {
      const headCell =
        inlineImgTag(galleryUrl, shot.headImage, `${shot.id} head`, shot.viewport) ?? "_unavailable_";
      lines.push(
        `| ${escapeMarkdown(shot.id)}<br><sub>${escapeMarkdown(shot.route)} · ${escapeMarkdown(viewportLabel(shot.viewport))}</sub> | **${escapeMarkdown(shot.status)}** (${escapeMarkdown(formatDiffPercent(shot.diffPercent))}) | ${headCell} |`
      );
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  lines.push("| Shot | Route | Viewport | Status | Diff | Dimensions (base → head) | Files |");
  lines.push("|---|---|---|---|---:|---|---|");

  for (const shot of shots) {
    const baseDims = shot.baseDimensions ? dimensionsLabel(shot.baseDimensions) : "n/a";
    const headDims = shot.headDimensions ? dimensionsLabel(shot.headDimensions) : "n/a";
    const fileNames = [];
    if (isSafeShotImagePath(shot.baseImage)) fileNames.push(`\`${escapeMarkdown(shot.baseImage)}\``);
    if (isSafeShotImagePath(shot.headImage)) fileNames.push(`\`${escapeMarkdown(shot.headImage)}\``);
    if (isSafeShotImagePath(shot.diffImage)) fileNames.push(`\`${escapeMarkdown(shot.diffImage)}\``);
    const diffCell =
      shot.diffPercent == null
        ? formatDiffPercent(shot.diffPercent)
        : `${formatDiffPercent(shot.diffPercent)}${
            shot.changedPixels != null ? ` (${shot.changedPixels.toLocaleString("en-US")} px)` : ""
          }${shot.sizeMismatch ? " · size mismatch" : ""}`;
    lines.push(
      `| ${escapeMarkdown(shot.id)} | ${escapeMarkdown(shot.route)} | ${escapeMarkdown(viewportLabel(shot.viewport))} | **${escapeMarkdown(shot.status)}** | ${escapeMarkdown(diffCell)} | ${escapeMarkdown(baseDims)} → ${escapeMarkdown(headDims)} | ${fileNames.join(" · ") || "n/a"} |`
    );
  }
  if (shots.length === 0) lines.push("| _no shots_ | n/a | n/a | n/a | n/a | n/a | n/a |");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function buildShotGallery(compare, options = {}) {
  const outDir = resolve(options.outDir ?? options.shotsDir ?? "shots");
  mkdirSync(outDir, { recursive: true });
  const htmlPath = resolve(outDir, "index.html");
  const markdownPath = resolve(outDir, "shots-comment.md");
  if (!options.markdownOnly) {
    const html = renderGalleryHtml(compare, options);
    writeFileSync(htmlPath, html, "utf8");
  }
  const markdown = renderShotsMarkdown(compare, options);
  writeFileSync(markdownPath, markdown, "utf8");
  return {
    outDir,
    htmlPath,
    markdownPath,
    summary: normalizeSummary(compare),
  };
}

function parseArgs(argv) {
  const options = {
    shotsDir: "shots",
    runUrl: null,
    galleryUrl: null,
    artifactName: "planetlogi-preview-screenshots",
    markdownOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--shots" || arg === "--out") options.shotsDir = argv[++i];
    else if (arg === "--run-url") options.runUrl = argv[++i];
    else if (arg === "--gallery-url") options.galleryUrl = argv[++i];
    else if (arg === "--artifact-name") options.artifactName = argv[++i];
    else if (arg === "--markdown-only") options.markdownOnly = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else options.shotsDir = arg;
  }
  if (!options.shotsDir) throw new Error("build-shot-gallery: shots directory is required");
  return options;
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isMainModule()) {
  const options = parseArgs(process.argv.slice(2));
  const shotsDir = resolve(options.shotsDir);
  const comparePath = resolve(shotsDir, "compare.json");
  if (!existsSync(comparePath)) {
    throw new Error(`build-shot-gallery: compare.json not found at ${comparePath}`);
  }
  const compare = JSON.parse(readFileSync(comparePath, "utf8"));
  const result = buildShotGallery(compare, {
    outDir: shotsDir,
    runUrl: options.runUrl,
    galleryUrl: options.galleryUrl,
    artifactName: options.artifactName,
    markdownOnly: options.markdownOnly,
  });
  console.log(
    `Built gallery (${result.summary.total} shots) -> ${result.htmlPath} and ${result.markdownPath}`
  );
}
