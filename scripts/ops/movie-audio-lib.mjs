import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_OUTPUT_FORMAT = "mp3_44100_64";
export const ROCKET_LIFT_BASELINE_LUFS = -20.5;

export const SUPPORTED_ELEVENLABS_FORMATS = new Set([
  "mp3_22050_32",
  "mp3_44100_32",
  "mp3_44100_64",
  "mp3_44100_96",
  "mp3_44100_128",
  "mp3_44100_192",
]);

export const REQUIRED_R2_ENV_VARS = [
  "R2_ENDPOINT",
  "R2_BUCKET",
  "R2_PUBLIC_URL",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
];

function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}

/** Non-reversible fingerprint of voice, model and audio format (never exposes raw voice IDs). */
export function computeConfigHash({ voiceId, modelId, format = DEFAULT_OUTPUT_FORMAT }) {
  return sha256Hex(`v1|${voiceId}|${modelId}|${format}`).slice(0, 12);
}

/** Content hash incorporating locale, voice, model, format and exact spoken text. */
export function computeClipHash({ locale, voiceId, modelId, format = DEFAULT_OUTPUT_FORMAT, spoken }) {
  return sha256Hex(`v1|${locale}|${voiceId}|${modelId}|${format}|${spoken}`).slice(0, 12);
}

export function slugifySpoken(spoken, maxLen = 28) {
  const ascii = spoken
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
  return ascii || "clip";
}

/** Lesson-agnostic R2 object key so identical lines share one clip across all movies. */
export function clipObjectKey({ locale, voiceId, modelId, format = DEFAULT_OUTPUT_FORMAT, spoken }) {
  const slug = slugifySpoken(spoken);
  const hash = computeClipHash({ locale, voiceId, modelId, format, spoken });
  return `movies/v1/${locale}/${slug}-${hash}.mp3`;
}

/** Returns bitrate in kbps from an ElevenLabs output format like mp3_44100_64. */
export function formatBitrateKbps(format) {
  const m = /_(\d+)$/.exec(format);
  return m ? Number(m[1]) : 64;
}

/**
 * Estimates total MP3 size in bytes based on measured RocketLift clips
 * (~0.68 KB/char at 64 kbps, scaled linearly by bitrate).
 */
export function estimateBytesForChars(totalChars, bitrateKbps = 64) {
  const bytesPerCharAt64 = 700;
  return Math.round(totalChars * bytesPerCharAt64 * (bitrateKbps / 64));
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Validates Cloudflare R2 environment variables without leaking secrets. */
export function checkR2Config(env = process.env) {
  const missing = REQUIRED_R2_ENV_VARS.filter((name) => !String(env[name] ?? "").trim());
  const endpoint = String(env.R2_ENDPOINT ?? "").trim().replace(/\/+$/, "");
  const bucket = String(env.R2_BUCKET ?? "").trim();
  const publicUrl = String(env.R2_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  return {
    ok: missing.length === 0,
    missing,
    endpoint,
    bucket,
    publicUrl,
  };
}

/**
 * Signs an S3-compatible (Cloudflare R2) HTTP request with AWS Signature Version 4.
 * Pure Node crypto implementation — no external SDK required.
 */
export function signAwsV4Request({
  method,
  url,
  headers = {},
  payloadHash,
  accessKeyId,
  secretAccessKey,
  region = "auto",
  service = "s3",
  now = new Date(),
}) {
  const parsed = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const contentSha = payloadHash || sha256Hex("");

  const canonicalHeadersMap = new Map();
  canonicalHeadersMap.set("host", parsed.host);
  canonicalHeadersMap.set("x-amz-content-sha256", contentSha);
  canonicalHeadersMap.set("x-amz-date", amzDate);
  for (const [k, v] of Object.entries(headers)) {
    canonicalHeadersMap.set(k.toLowerCase(), String(v).trim().replace(/\s+/g, " "));
  }

  const sortedHeaderNames = [...canonicalHeadersMap.keys()].sort();
  const canonicalHeaders = sortedHeaderNames
    .map((k) => `${k}:${canonicalHeadersMap.get(k)}\n`)
    .join("");
  const signedHeaders = sortedHeaderNames.join(";");

  const encodedPath = parsed.pathname
    .split("/")
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join("/");
  const canonicalQuery = [...parsed.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalRequest = [
    method.toUpperCase(),
    encodedPath,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    contentSha,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  return {
    ...headers,
    "x-amz-content-sha256": contentSha,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function encodeObjectKey(objectKey) {
  return String(objectKey)
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/** Checks whether an object key already exists in R2 (HEAD request). */
export async function checkObjectExistsInR2({
  objectKey,
  env = process.env,
  fetchImpl = fetch,
}) {
  const cfg = checkR2Config(env);
  if (!cfg.ok) {
    throw new Error(
      `Missing Cloudflare R2 environment variables: ${cfg.missing.join(", ")}`
    );
  }
  const accessKeyId = String(env.R2_ACCESS_KEY_ID).trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY).trim();
  const encodedKey = encodeObjectKey(objectKey);
  const objectUrl = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${encodedKey}`;
  const headHeaders = signAwsV4Request({
    method: "HEAD",
    url: objectUrl,
    accessKeyId,
    secretAccessKey,
  });
  const headRes = await fetchImpl(objectUrl, { method: "HEAD", headers: headHeaders });
  if (headRes.ok) return true;
  if (headRes.status === 404) return false;
  throw new Error(`R2 HEAD ${objectKey} failed with HTTP ${headRes.status}`);
}

/** Uploads one file to R2 without overwriting existing objects (HEAD + conditional If-None-Match PUT). */
export async function uploadFileToR2IfAbsent({
  localPath,
  objectKey,
  env = process.env,
  fetchImpl = fetch,
}) {
  const cfg = checkR2Config(env);
  if (!cfg.ok) {
    throw new Error(
      `Missing Cloudflare R2 environment variables: ${cfg.missing.join(", ")}`
    );
  }
  const accessKeyId = String(env.R2_ACCESS_KEY_ID).trim();
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY).trim();
  const encodedKey = encodeObjectKey(objectKey);
  const objectUrl = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${encodedKey}`;

  // Never overwrite existing clips in R2: check HEAD first.
  const headHeaders = signAwsV4Request({
    method: "HEAD",
    url: objectUrl,
    accessKeyId,
    secretAccessKey,
  });
  const headRes = await fetchImpl(objectUrl, { method: "HEAD", headers: headHeaders });
  if (headRes.ok) {
    return { status: "exists", objectKey, publicUrl: `${cfg.publicUrl}/${encodedKey}` };
  }
  if (headRes.status !== 404) {
    throw new Error(`R2 HEAD ${objectKey} failed with HTTP ${headRes.status}`);
  }

  const body = fs.readFileSync(localPath);
  const payloadHash = sha256Hex(body);
  const putHeaders = signAwsV4Request({
    method: "PUT",
    url: objectUrl,
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "public, max-age=31536000, immutable",
      "if-none-match": "*",
    },
    payloadHash,
    accessKeyId,
    secretAccessKey,
  });
  const putRes = await fetchImpl(objectUrl, {
    method: "PUT",
    headers: putHeaders,
    body,
  });
  if (putRes.status === 412) {
    return { status: "exists", objectKey, publicUrl: `${cfg.publicUrl}/${encodedKey}` };
  }
  if (!putRes.ok) {
    const detail = (await putRes.text()).slice(0, 200);
    throw new Error(`R2 PUT ${objectKey} failed with HTTP ${putRes.status}: ${detail}`);
  }
  return { status: "uploaded", objectKey, publicUrl: `${cfg.publicUrl}/${encodedKey}` };
}

/** Evaluates clip metrics against PlanetLogi quality thresholds (pure, unit-testable). */
export function evaluateAudioQuality({
  bytes,
  durationSec,
  lufs,
  maxSilenceSec,
  spokenText,
  baselineLufs = ROCKET_LIFT_BASELINE_LUFS,
}) {
  const warnings = [];
  if (bytes < 512) warnings.push(`file too small (${bytes} B)`);
  if (!Number.isFinite(durationSec) || durationSec < 0.15) {
    warnings.push(`empty or invalid duration (${durationSec}s)`);
  }
  if (Number.isFinite(maxSilenceSec) && maxSilenceSec > 1.2) {
    warnings.push(`long silence (${maxSilenceSec.toFixed(2)}s)`);
  }
  if (Number.isFinite(lufs)) {
    const delta = Math.abs(lufs - baselineLufs);
    if (delta > 5.0 || lufs < -28 || lufs > -12) {
      warnings.push(`loudness outlier (${lufs.toFixed(1)} LUFS vs baseline ${baselineLufs} LUFS)`);
    }
  }
  const chars = (spokenText || "").trim().length;
  if (chars > 0 && Number.isFinite(durationSec) && durationSec > 0) {
    const minExpected = chars >= 15 ? Math.max(0.4, chars / 30) : 0.2;
    const maxExpected = Math.max(2.4, chars / 4.2 + 2.0);
    if (durationSec < minExpected) {
      warnings.push(`too short (${durationSec.toFixed(2)}s for ${chars} chars)`);
    } else if (durationSec > maxExpected) {
      warnings.push(`too long (${durationSec.toFixed(2)}s for ${chars} chars)`);
    }
  }
  return warnings;
}

/** Checks if a clip used inside a cue `words` sequence cuts off active speech before the next word starts. */
export function checkWordGapOverflow({ gapSec, durationSec, activeEndSec }) {
  if (gapSec === null || gapSec === undefined) return null;
  const speechEnd = Number.isFinite(activeEndSec) ? activeEndSec : durationSec;
  if (Number.isFinite(speechEnd) && speechEnd > gapSec + 0.02) {
    return `active speech (${speechEnd.toFixed(2)}s) exceeds gap (${gapSec.toFixed(2)}s)`;
  }
  return null;
}

/** Probes a real MP3 file using ffprobe + ffmpeg ebur128 & silencedetect. */
export function inspectAudioFile(
  filePath,
  {
    spokenText = "",
    baselineLufs = ROCKET_LIFT_BASELINE_LUFS,
    execFileSyncImpl = execFileSync,
    spawnSyncImpl = spawnSync,
  } = {}
) {
  const bytes = fs.statSync(filePath).size;
  const probeRaw = execFileSyncImpl(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,bit_rate:stream=sample_rate,channels",
      "-of",
      "json",
      filePath,
    ],
    { encoding: "utf8" }
  );
  const probe = JSON.parse(probeRaw);
  const durationSec = Number(probe.format?.duration ?? 0);
  const bitRateKbps = Math.round(Number(probe.format?.bit_rate ?? 0) / 1000);

  const ff = spawnSyncImpl(
    "ffmpeg",
    [
      "-i",
      filePath,
      "-af",
      "ebur128=framelog=quiet,silencedetect=noise=-32dB:d=0.06",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] }
  );
  if (ff.error) {
    throw new Error(`ffmpeg analysis failed for ${filePath}: ${ff.error.message}`);
  }
  if (ff.status !== 0) {
    throw new Error(
      `ffmpeg exited with status ${ff.status} for ${filePath}: ${String(ff.stderr ?? "").slice(-300)}`
    );
  }
  const stderr = String(ff.stderr ?? "");

  const lufsMatches = [...stderr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
  if (lufsMatches.length === 0) {
    throw new Error(`ffmpeg did not report integrated LUFS loudness for ${filePath}`);
  }
  const lufs = Number(lufsMatches.at(-1)[1]);

  let maxSilenceSec = 0;
  let activeEndSec = durationSec;
  const silenceStarts = [...stderr.matchAll(/silence_start:\s*(\d+(?:\.\d+)?)/g)].map((m) =>
    Number(m[1])
  );
  const silenceDurs = [...stderr.matchAll(/silence_duration:\s*(\d+(?:\.\d+)?)/g)].map((m) =>
    Number(m[1])
  );
  // Ignore leading/trailing silence when measuring internal silence gaps.
  for (let i = 0; i < silenceDurs.length; i++) {
    const start = silenceStarts[i] ?? 0;
    const dur = silenceDurs[i] ?? 0;
    const isLeading = start < 0.05;
    const isTrailing = start + dur >= durationSec - 0.08;
    if (!isLeading && !isTrailing && dur > maxSilenceSec) {
      maxSilenceSec = dur;
    }
  }
  // If trailing silence reaches the end of the clip, active speech ends at the last silence_start.
  if (silenceStarts.length > 0 && silenceDurs.length === silenceStarts.length) {
    const lastStart = silenceStarts.at(-1);
    const lastDur = silenceDurs.at(-1);
    if (lastStart + lastDur >= durationSec - 0.08 && lastStart > 0.05) {
      activeEndSec = lastStart;
    }
  }

  const warnings = evaluateAudioQuality({
    bytes,
    durationSec,
    lufs,
    maxSilenceSec,
    spokenText,
    baselineLufs,
  });

  return {
    bytes,
    durationSec,
    activeEndSec,
    bitRateKbps,
    lufs,
    maxSilenceSec,
    warnings,
  };
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Builds a standalone local HTML review page (written outside the git repo). */
export function buildReviewHtml({ title, lesson, locale, entries }) {
  const rows = entries
    .map((entry, idx) => {
      const differs = entry.spoken !== entry.text;
      const warnHtml =
        entry.warnings && entry.warnings.length > 0
          ? `<div class="warn">${escapeHtml(entry.warnings.join(" · "))}</div>`
          : "";
      const metaParts = [];
      if (entry.sources?.length) metaParts.push(entry.sources.join(", "));
      if (Number.isFinite(entry.durationSec)) metaParts.push(`${entry.durationSec.toFixed(2)}s`);
      if (Number.isFinite(entry.lufs)) metaParts.push(`${entry.lufs.toFixed(1)} LUFS`);
      if (Number.isFinite(entry.bytes)) metaParts.push(formatBytes(entry.bytes));
      const audioSrc = entry.audioHref ? escapeHtml(entry.audioHref) : "";
      return `
      <tr class="${entry.warnings?.length ? "has-warn" : ""}">
        <td class="num">${idx + 1}</td>
        <td>
          <div class="screen">${escapeHtml(entry.text)}</div>
          ${differs ? `<div class="spoken"><strong>Spoken:</strong> ${escapeHtml(entry.spoken)}</div>` : ""}
          <div class="meta">${escapeHtml(metaParts.join(" · "))}</div>
          ${warnHtml}
        </td>
        <td>
          ${audioSrc ? `<audio controls preload="none" src="${audioSrc}"></audio>` : "<em>missing</em>"}
        </td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; background: #0b1026; color: #f8fafc; }
    h1 { margin: 0 0 8px; font-size: 1.4rem; }
    .sub { color: #94a3b8; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #1e293b; padding: 10px 12px; text-align: left; vertical-align: top; }
    th { color: #cbd5e1; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .num { width: 36px; color: #94a3b8; }
    .screen { font-size: 1rem; font-weight: 600; line-height: 1.4; }
    .spoken { margin-top: 4px; color: #fde68a; font-size: 0.9rem; }
    .meta { margin-top: 4px; color: #94a3b8; font-size: 0.8rem; }
    .warn { margin-top: 4px; color: #fca5a5; font-size: 0.82rem; font-weight: 600; }
    tr.has-warn { background: rgba(239, 68, 68, 0.12); }
    audio { width: 280px; max-width: 100%; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="sub">Lesson: ${escapeHtml(lesson)} · Locale: ${escapeHtml(locale)} · Clips: ${entries.length}</div>
  <table>
    <thead><tr><th>#</th><th>Line</th><th>Audio</th></tr></thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
</body>
</html>
`;
}

export function isPathInsideDir(targetPath, dirPath) {
  const rel = path.relative(path.resolve(dirPath), path.resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
