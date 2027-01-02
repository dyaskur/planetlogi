#!/usr/bin/env node
/**
 * PlanetLogi Academy movie narration collector, dry-run estimator, ElevenLabs
 * synthesizer, audio quality checker, local review builder, and Cloudflare R2 uploader.
 *
 * Loads ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, ELEVENLABS_MODEL_ID and R2_* from
 * process.env (use `node --env-file=/path/to/.env scripts/ops/generate-movie-audio.mjs ...`).
 * NEVER prints, copies, or commits any API key, voice ID, or secret.
 *
 * Usage:
 *   # Safe dry run across all 40 movies (zero API calls, zero cost):
 *   node --env-file=/path/to/.env scripts/ops/generate-movie-audio.mjs --dry-run
 *
 *   # Dry run for a single lesson and locale:
 *   node --env-file=/path/to/.env scripts/ops/generate-movie-audio.mjs --dry-run --lessons=g1-n10-l6 --locales=id
 *
 *   # Generate clips (requires explicit --generate and --lessons):
 *   node --env-file=/path/to/.env scripts/ops/generate-movie-audio.mjs --generate --lessons=g1-n10-l6 --locales=id --format=mp3_44100_64 --preview-html=/tmp/pilot-g1-n10-l6-id.html
 *
 *   # Upload cached clips to Cloudflare R2 (HEAD-first, never overwrites/deletes) and emit manifests:
 *   node --env-file=/path/to/.env scripts/ops/generate-movie-audio.mjs --upload-r2 --lessons=g1-n10-l6 --locales=id
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildReviewHtml,
  checkObjectExistsInR2,
  checkR2Config,
  checkWordGapOverflow,
  clipObjectKey,
  computeConfigHash,
  DEFAULT_OUTPUT_FORMAT,
  estimateBytesForChars,
  formatBytes,
  inspectAudioFile,
  isPathInsideDir,
  SUPPORTED_ELEVENLABS_FORMATS,
  uploadFileToR2IfAbsent,
} from "./movie-audio-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const WEB_ROOT = path.join(REPO_ROOT, "apps/web");
const LESSONS_DIR = path.join(WEB_ROOT, "src/routes/$locale/academy/movie/lessons");
const DEFAULT_CACHE_DIR = path.join(os.homedir(), ".cache", "planetlogi-movie-audio");
const CONCURRENCY = 2;

function parseArgs(argv) {
  const flags = {
    dryRun: false,
    generate: false,
    uploadR2: false,
    checkAudio: false,
    emitManifest: false,
    includeRocketLift: true,
    json: false,
    lessons: null,
    locales: ["id", "en"],
    format: DEFAULT_OUTPUT_FORMAT,
    cacheDir: DEFAULT_CACHE_DIR,
    previewHtml: null,
    spokenDiffs: null,
    baseUrl: null,
  };

  for (const arg of argv) {
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--generate") flags.generate = true;
    else if (arg === "--upload-r2") flags.uploadR2 = true;
    else if (arg === "--check-audio") flags.checkAudio = true;
    else if (arg === "--emit-manifest") flags.emitManifest = true;
    else if (arg === "--exclude-rocket-lift") flags.includeRocketLift = false;
    else if (arg === "--json") flags.json = true;
    else if (arg.startsWith("--lessons=")) {
      flags.lessons = arg
        .slice("--lessons=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--locales=")) {
      const rawLocales = arg
        .slice("--locales=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (rawLocales.length === 0) {
        throw new Error("--locales must specify at least one locale (id or en).");
      }
      const invalid = rawLocales.filter((l) => l !== "id" && l !== "en");
      if (invalid.length > 0) {
        throw new Error(`Invalid locale(s) in --locales: ${invalid.join(", ")}. Allowed: id, en.`);
      }
      flags.locales = [...new Set(rawLocales)];
    } else if (arg.startsWith("--format=")) {
      flags.format = arg.slice("--format=".length).trim();
    } else if (arg.startsWith("--cache-dir=")) {
      flags.cacheDir = path.resolve(arg.slice("--cache-dir=".length).trim());
    } else if (arg.startsWith("--preview-html=")) {
      flags.previewHtml = path.resolve(arg.slice("--preview-html=".length).trim());
    } else if (arg.startsWith("--spoken-diffs=")) {
      flags.spokenDiffs = path.resolve(arg.slice("--spoken-diffs=".length).trim());
    } else if (arg.startsWith("--base-url=")) {
      flags.baseUrl = arg.slice("--base-url=".length).trim().replace(/\/+$/, "");
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!SUPPORTED_ELEVENLABS_FORMATS.has(flags.format)) {
    throw new Error(
      `Unsupported --format=${flags.format}. Supported: ${[...SUPPORTED_ELEVENLABS_FORMATS].join(", ")}`
    );
  }
  if (!flags.generate && !flags.uploadR2 && !flags.checkAudio && !flags.emitManifest && !flags.previewHtml) {
    flags.dryRun = true;
  }
  return flags;
}

async function loadCollector() {
  const viteEntry = pathToFileURL(
    path.join(WEB_ROOT, "node_modules/vite/dist/node/index.js")
  ).href;
  const { createServer } = await import(viteEntry);
  const server = await createServer({
    root: WEB_ROOT,
    configFile: path.join(WEB_ROOT, "vite.config.ts"),
    logLevel: "error",
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  const mod = await server.ssrLoadModule("/src/routes/$locale/academy/movie/movieLines.ts");
  const rocketMod = await server.ssrLoadModule(
    "/src/routes/$locale/academy/movie/rocketLiftRecordings.ts"
  );
  return {
    server,
    collectAllMovies: mod.collectAllMovies,
    MOVIE_LESSONS: mod.MOVIE_LESSONS,
    ROCKET_LIFT_RECORDINGS: rocketMod.ROCKET_LIFT_RECORDINGS,
  };
}

function isV4Model(modelId) {
  return modelId.toLowerCase().startsWith("eleven_v4");
}

function modelSupportsLanguageCode(modelId) {
  const m = modelId.toLowerCase();
  return [
    "eleven_v4",
    "eleven_v4_turbo",
    "eleven_v3",
    "eleven_v3_conversational",
    "eleven_flash_v2_5",
    "eleven_turbo_v2_5",
  ].includes(m);
}

async function synthesizeWithRetry({
  apiBase,
  apiKey,
  voiceId,
  modelId,
  format,
  locale,
  spoken,
  outFile,
  attempt = 1,
}) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  if (fs.existsSync(outFile) && fs.statSync(outFile).size > 512) {
    return { status: "skipped", bytes: fs.statSync(outFile).size };
  }

  const voiceSettings = {
    stability: 0.5,
    similarity_boost: 0.78,
  };
  if (!isV4Model(modelId)) {
    voiceSettings.use_speaker_boost = true;
  }

  const body = {
    text: spoken,
    model_id: modelId,
    voice_settings: voiceSettings,
  };
  if (modelSupportsLanguageCode(modelId)) {
    body.language_code = locale;
  }

  const res = await fetch(
    `${apiBase}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(format)}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const waitMs = 1000 * 2 ** (attempt - 1);
      await new Promise((r) => setTimeout(r, waitMs));
      return synthesizeWithRetry({
        apiBase,
        apiKey,
        voiceId,
        modelId,
        format,
        locale,
        spoken,
        outFile,
        attempt: attempt + 1,
      });
    }
    throw new Error(`ElevenLabs HTTP ${res.status} (${locale}): ${errText}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 512) {
    throw new Error(`Synthesized audio too small (${buf.length} bytes) for ${path.basename(outFile)}`);
  }
  const reportedCost = Number(res.headers.get("character-cost") ?? NaN);
  fs.writeFileSync(outFile, buf);
  return { status: "created", bytes: buf.length, reportedCost };
}

async function runPool(tasks, worker, concurrency) {
  let idx = 0;
  let failed = null;
  async function next() {
    while (!failed && idx < tasks.length) {
      const cur = idx++;
      try {
        await worker(tasks[cur], cur + 1, tasks.length);
      } catch (err) {
        failed = err;
        return;
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => next()));
  if (failed) throw failed;
}

function readExistingManifest(lesson, locale) {
  const p = path.join(LESSONS_DIR, lesson, `recordings.${locale}.json`);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function writeLessonManifest({ lesson, locale, configHash, baseUrl, clips }) {
  const sortedClips = Object.fromEntries(
    Object.entries(clips).sort(([a], [b]) => a.localeCompare(b))
  );
  const manifest = {
    version: 1,
    lesson,
    locale,
    configHash,
    baseUrl,
    clips: sortedClips,
  };
  const outPath = path.join(LESSONS_DIR, lesson, `recordings.${locale}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return outPath;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const apiBase = (process.env.ELEVENLABS_BASE_URL || "https://api.elevenlabs.io").replace(/\/+$/, "");
  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  const voiceId = (process.env.ELEVENLABS_VOICE_ID || "").trim();
  const modelId = (process.env.ELEVENLABS_MODEL_ID || "eleven_v4_turbo").trim();

  if (flags.generate && (!apiKey || !voiceId)) {
    throw new Error(
      "Missing ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID. Load them with `node --env-file=<path> ...`."
    );
  }
  if ((flags.uploadR2 || flags.emitManifest) && !voiceId) {
    throw new Error(
      "Missing ELEVENLABS_VOICE_ID. Refusing to upload clips or emit manifests with a placeholder voice ID."
    );
  }
  if ((flags.generate || flags.uploadR2 || flags.emitManifest) && (!flags.lessons || flags.lessons.length === 0)) {
    throw new Error(
      "--generate, --upload-r2, and --emit-manifest require explicit --lessons=<code1,code2,...>."
    );
  }
  // Only pure --dry-run (or local --check-audio/--preview-html without .env) may fall back to a placeholder voice token.
  const effectiveVoiceId = voiceId || "dry-run-placeholder-voice";
  const configHash = computeConfigHash({
    voiceId: effectiveVoiceId,
    modelId,
    format: flags.format,
  });

  if (flags.previewHtml && isPathInsideDir(flags.previewHtml, REPO_ROOT)) {
    throw new Error(
      `--preview-html must point outside the git repository (got ${flags.previewHtml}).`
    );
  }

  const { server, collectAllMovies, MOVIE_LESSONS, ROCKET_LIFT_RECORDINGS } = await loadCollector();
  try {
    let targetLessons = flags.lessons ?? [...MOVIE_LESSONS];
    if (!flags.includeRocketLift) {
      targetLessons = targetLessons.filter((c) => c !== "g1-wn-l1");
    }
    const unknown = targetLessons.filter((c) => !MOVIE_LESSONS.includes(c));
    if (unknown.length > 0) {
      throw new Error(`Unknown lesson codes: ${unknown.join(", ")}`);
    }

    const collections = collectAllMovies(flags.locales, targetLessons);

    // Build global deduplicated clip registry per locale.
    const uniqueByKey = new Map(); // objectKey -> { locale, spoken, objectKey, localPath, existsOnDisk, lessons: Set }
    const perMovieStats = [];
    const spokenDiffs = [];

    for (const col of collections) {
      const rocketMap = col.code === "g1-wn-l1" ? ROCKET_LIFT_RECORDINGS[col.locale] ?? {} : null;
      const manifest = readExistingManifest(col.code, col.locale);
      let existingCount = 0;
      let missingCount = 0;
      let totalChars = 0;
      let cueWordLines = 0;
      let reactSpeakLines = 0;

      for (const line of col.lines) {
        totalChars += line.spoken.length;
        const isStory = line.sources.includes("cue") || line.sources.includes("word");
        if (isStory) cueWordLines += 1;
        else reactSpeakLines += 1;

        if (line.spoken !== line.text) {
          spokenDiffs.push({
            lesson: col.code,
            locale: col.locale,
            sources: line.sources,
            screen: line.text,
            spoken: line.spoken,
          });
        }

        // Rocket lift keeps its legacy repo clips where already present.
        if (rocketMap && rocketMap[line.text]) {
          const repoClip = path.join(WEB_ROOT, "public", rocketMap[line.text].replace(/^\/+/, ""));
          if (fs.existsSync(repoClip) && fs.statSync(repoClip).size > 512) {
            existingCount += 1;
            const legacyKey = `legacy:${col.locale}:${rocketMap[line.text]}`;
            if (!uniqueByKey.has(legacyKey)) {
              uniqueByKey.set(legacyKey, {
                locale: col.locale,
                spoken: line.spoken,
                objectKey: legacyKey,
                localPath: repoClip,
                existsOnDisk: true,
                inManifest: true,
                isLegacy: true,
                lessons: new Set([col.code]),
              });
            }
            continue;
          }
        }

        const objectKey = clipObjectKey({
          locale: col.locale,
          voiceId: effectiveVoiceId,
          modelId,
          format: flags.format,
          spoken: line.spoken,
        });
        const localPath = path.join(flags.cacheDir, objectKey);
        const manifestHasSameKey = manifest?.clips?.[line.text] === objectKey;
        const onDisk = fs.existsSync(localPath) && fs.statSync(localPath).size > 512;

        if (onDisk || manifestHasSameKey) existingCount += 1;
        else missingCount += 1;

        let task = uniqueByKey.get(objectKey);
        if (!task) {
          task = {
            locale: col.locale,
            spoken: line.spoken,
            objectKey,
            localPath,
            existsOnDisk: onDisk,
            inManifest: manifestHasSameKey,
            lessons: new Set(),
          };
          uniqueByKey.set(objectKey, task);
        }
        task.lessons.add(col.code);
      }

      perMovieStats.push({
        lesson: col.code,
        locale: col.locale,
        versions: col.versionCount,
        lines: col.lines.length,
        storyLines: cueWordLines,
        hintCountLines: reactSpeakLines,
        chars: totalChars,
        existing: existingCount,
        missing: missingCount,
      });
    }

    // Aggregate deduplicated totals per locale (non-legacy clips only)
    const summaryByLocale = {};
    for (const locale of flags.locales) {
      const tasks = [...uniqueByKey.values()].filter((t) => !t.isLegacy && t.locale === locale);
      const missingTasks = tasks.filter((t) => !t.existsOnDisk && !t.inManifest);
      const existingTasks = tasks.filter((t) => t.existsOnDisk || t.inManifest);
      const totalUniqueChars = tasks.reduce((s, t) => s + t.spoken.length, 0);
      const missingChars = missingTasks.reduce((s, t) => s + t.spoken.length, 0);
      summaryByLocale[locale] = {
        uniqueClips: tasks.length,
        uniqueChars: totalUniqueChars,
        existingClips: existingTasks.length,
        missingClips: missingTasks.length,
        missingChars,
        estSize64kBytes: estimateBytesForChars(totalUniqueChars, 64),
        estSize48kBytes: estimateBytesForChars(totalUniqueChars, 48),
        estSize32kBytes: estimateBytesForChars(totalUniqueChars, 32),
      };
    }

    if (flags.spokenDiffs) {
      fs.mkdirSync(path.dirname(flags.spokenDiffs), { recursive: true });
      fs.writeFileSync(flags.spokenDiffs, `${JSON.stringify(spokenDiffs, null, 2)}\n`, "utf8");
    }

    if (flags.dryRun) {
      const payload = {
        mode: "dry-run",
        modelId,
        format: flags.format,
        configHash,
        cacheDir: flags.cacheDir,
        r2: checkR2Config(process.env),
        lessonsCount: targetLessons.length,
        locales: flags.locales,
        summaryByLocale,
        spokenDiffCount: spokenDiffs.length,
        perMovie: perMovieStats,
      };
      if (flags.json) {
        console.log(JSON.stringify(payload, null, 2));
      } else {
        console.log(
          `Dry run (${targetLessons.length} lessons, locales=${flags.locales.join(",")}, model=${modelId}, format=${flags.format}, configHash=${configHash})`
        );
        console.log(
          `R2 config: ${payload.r2.ok ? `OK (bucket=${payload.r2.bucket}, public=${payload.r2.publicUrl})` : `MISSING: ${payload.r2.missing.join(", ")}`}`
        );
        console.log("");
        console.log(
          "Lesson     Loc Ver Lines (Story/Hint)   Chars  Exist  Miss"
        );
        console.log("-".repeat(62));
        for (const r of perMovieStats) {
          console.log(
            `${r.lesson.padEnd(10)} ${r.locale.padEnd(3)} ${String(r.versions).padStart(3)} ${String(r.lines).padStart(5)} (${String(r.storyLines).padStart(4)}/${String(r.hintCountLines).padStart(4)}) ${String(r.chars).padStart(7)} ${String(r.existing).padStart(6)} ${String(r.missing).padStart(5)}`
          );
        }
        console.log("");
        let grandMissingChars = 0;
        let grandTotalChars = 0;
        for (const locale of flags.locales) {
          const s = summaryByLocale[locale];
          grandMissingChars += s.missingChars;
          grandTotalChars += s.uniqueChars;
          console.log(
            `[${locale}] Unique clips: ${s.uniqueClips} (existing: ${s.existingClips}, missing: ${s.missingClips}), unique chars: ${s.uniqueChars.toLocaleString()} (missing: ${s.missingChars.toLocaleString()})`
          );
          console.log(
            `     Est. size: 64kbps=${formatBytes(s.estSize64kBytes)}, 48kbps=${formatBytes(s.estSize48kBytes)}, 32kbps=${formatBytes(s.estSize32kBytes)}`
          );
        }
        console.log(
          `\nTotal missing chars: ${grandMissingChars.toLocaleString()} (total unique chars: ${grandTotalChars.toLocaleString()})`
        );
        console.log(
          `Estimated ElevenLabs overage cost (missing chars): ~$${((grandMissingChars / 1000) * 0.15).toFixed(2)} (Flash/Turbo 0.5x at $0.30/1k) to ~$${((grandMissingChars / 1000) * 0.3).toFixed(2)} (1.0x at $0.30/1k)`
        );
        console.log(
          `Spoken texts differing from screen text: ${spokenDiffs.length} occurrences`
        );
      }
      return;
    }

    // Paid synthesis (explicit --generate required); uses same selection rule as dry-run.
    if (flags.generate) {
      const nonLegacyUnique = [...uniqueByKey.values()].filter((t) => !t.isLegacy);
      const tasks = nonLegacyUnique.filter((t) => !t.existsOnDisk && !t.inManifest);
      console.log(
        `Generating ${tasks.length} missing unique clips (${nonLegacyUnique.length} total unique) model=${modelId} format=${flags.format} configHash=${configHash}`
      );
      let created = 0;
      let skipped = 0;
      let charsSent = 0;
      let reportedCredits = 0;
      let hasReportedCredits = false;
      let totalBytes = 0;
      await runPool(
        tasks,
        async (task, num, total) => {
          const res = await synthesizeWithRetry({
            apiBase,
            apiKey,
            voiceId,
            modelId,
            format: flags.format,
            locale: task.locale,
            spoken: task.spoken,
            outFile: task.localPath,
          });
          totalBytes += res.bytes;
          if (res.status === "created") {
            created += 1;
            charsSent += task.spoken.length;
            if (Number.isFinite(res.reportedCost)) {
              reportedCredits += res.reportedCost;
              hasReportedCredits = true;
            }
          } else {
            skipped += 1;
          }
          task.existsOnDisk = true;
          console.log(
            `[${num}/${total}] ${res.status} ${task.objectKey} (${formatBytes(res.bytes)})`
          );
        },
        CONCURRENCY
      );
      const creditNote = hasReportedCredits ? ` reportedCredits=${reportedCredits.toLocaleString()}` : "";
      console.log(
        `Synthesis complete: created=${created} skipped=${skipped} charsSent=${charsSent.toLocaleString()}${creditNote} bytes=${formatBytes(totalBytes)}`
      );
    }

    // Upload to Cloudflare R2 if requested
    const confirmedInR2 = new Set();
    if (flags.uploadR2) {
      const r2 = checkR2Config(process.env);
      if (!r2.ok) {
        throw new Error(
          `Missing Cloudflare R2 environment variables in .env: ${r2.missing.join(", ")}`
        );
      }
      const uploadTasks = [...uniqueByKey.values()].filter(
        (t) => !t.isLegacy && fs.existsSync(t.localPath)
      );
      let uploaded = 0;
      let existed = 0;
      await runPool(
        uploadTasks,
        async (task, num, total) => {
          const res = await uploadFileToR2IfAbsent({
            localPath: task.localPath,
            objectKey: task.objectKey,
            env: process.env,
          });
          confirmedInR2.add(task.objectKey);
          if (res.status === "uploaded") uploaded += 1;
          else existed += 1;
          console.log(`[R2 ${num}/${total}] ${res.status} ${task.objectKey}`);
        },
        CONCURRENCY
      );
      console.log(`R2 upload complete: uploaded=${uploaded} alreadyExisted=${existed}`);
    }

    // Emit per-(lesson, locale) manifests only after every referenced clip is verified in R2
    if (flags.uploadR2 || flags.emitManifest) {
      const r2 = checkR2Config(process.env);
      const baseUrl = flags.baseUrl ?? r2.publicUrl;
      if (!baseUrl) {
        throw new Error(
          "Cannot emit manifests without a public base URL (set R2_PUBLIC_URL or pass --base-url)."
        );
      }
      const unconfirmedKeys = new Set();
      for (const col of collections) {
        if (col.code === "g1-wn-l1") continue;
        for (const line of col.lines) {
          const key = clipObjectKey({
            locale: col.locale,
            voiceId: effectiveVoiceId,
            modelId,
            format: flags.format,
            spoken: line.spoken,
          });
          if (!confirmedInR2.has(key)) unconfirmedKeys.add(key);
        }
      }
      if (unconfirmedKeys.size > 0) {
        if (!r2.ok) {
          throw new Error(
            `Cannot emit manifests: ${unconfirmedKeys.size} clip(s) are unconfirmed in R2 and R2 config is missing (${r2.missing.join(", ")}).`
          );
        }
        const missingRemote = [];
        await runPool(
          [...unconfirmedKeys],
          async (objectKey) => {
            const exists = await checkObjectExistsInR2({ objectKey, env: process.env });
            if (exists) confirmedInR2.add(objectKey);
            else missingRemote.push(objectKey);
          },
          CONCURRENCY
        );
        if (missingRemote.length > 0) {
          throw new Error(
            `Refusing to emit manifests: ${missingRemote.length} clip(s) do not exist in R2 (first: ${missingRemote[0]}). Generate and upload them first.`
          );
        }
      }

      for (const col of collections) {
        if (col.code === "g1-wn-l1") continue; // Rocket lift clips stay in repo.
        const clips = {};
        for (const line of col.lines) {
          clips[line.text] = clipObjectKey({
            locale: col.locale,
            voiceId: effectiveVoiceId,
            modelId,
            format: flags.format,
            spoken: line.spoken,
          });
        }
        const outPath = writeLessonManifest({
          lesson: col.code,
          locale: col.locale,
          configHash,
          baseUrl,
          clips,
        });
        console.log(`Wrote manifest ${path.relative(REPO_ROOT, outPath)} (${Object.keys(clips).length} lines)`);
      }
    }

    // Audio quality checks + word-gap overlap checks
    const inspectionByKey = new Map();
    if (flags.checkAudio || flags.previewHtml) {
      const oddClips = [];
      const wordOverflows = [];
      for (const task of uniqueByKey.values()) {
        if (!fs.existsSync(task.localPath)) continue;
        const info = inspectAudioFile(task.localPath, { spokenText: task.spoken });
        inspectionByKey.set(task.objectKey, info);
        if (info.warnings.length > 0) {
          oddClips.push({
            objectKey: task.objectKey,
            spoken: task.spoken,
            ...info,
          });
        }
      }
      for (const col of collections) {
        const rocketMap = col.code === "g1-wn-l1" ? ROCKET_LIFT_RECORDINGS[col.locale] ?? {} : null;
        for (const wg of col.wordGaps) {
          if (wg.gapSec === null) continue;
          const legacyKey =
            rocketMap && rocketMap[wg.text] ? `legacy:${col.locale}:${rocketMap[wg.text]}` : null;
          const objectKey =
            legacyKey && inspectionByKey.has(legacyKey)
              ? legacyKey
              : clipObjectKey({
                  locale: col.locale,
                  voiceId: effectiveVoiceId,
                  modelId,
                  format: flags.format,
                  spoken: wg.spoken,
                });
          const info = inspectionByKey.get(objectKey);
          if (!info) continue;
          const err = checkWordGapOverflow({
            gapSec: wg.gapSec,
            durationSec: info.durationSec,
            activeEndSec: info.activeEndSec,
          });
          if (err) {
            wordOverflows.push({
              lesson: col.code,
              locale: col.locale,
              version: wg.version,
              cueId: wg.cueId,
              text: wg.text,
              err,
            });
          }
        }
      }
      if (flags.checkAudio) {
        console.log(
          `\nAudio quality check: inspected=${inspectionByKey.size} odd=${oddClips.length} wordOverflows=${wordOverflows.length}`
        );
        for (const odd of oddClips) {
          console.log(`  ODD  ${odd.objectKey}: ${odd.warnings.join("; ")} | "${odd.spoken}"`);
        }
        for (const ov of wordOverflows) {
          console.log(
            `  GAP  ${ov.lesson}[v${ov.version}]#${ov.cueId} (${ov.locale}) "${ov.text}": ${ov.err}`
          );
        }
      }
    }

    // Build standalone local review page outside the repo
    if (flags.previewHtml) {
      if (collections.length !== 1) {
        throw new Error("--preview-html expects a single lesson and single locale.");
      }
      const col = collections[0];
      const htmlDir = path.dirname(flags.previewHtml);
      fs.mkdirSync(htmlDir, { recursive: true });
      const rocketMap = col.code === "g1-wn-l1" ? ROCKET_LIFT_RECORDINGS[col.locale] ?? {} : null;
      const entries = col.lines.map((line) => {
        const legacyRel = rocketMap?.[line.text];
        const legacyPath = legacyRel ? path.join(WEB_ROOT, "public", legacyRel.replace(/^\/+/, "")) : null;
        const useLegacy = Boolean(
          legacyPath && fs.existsSync(legacyPath) && fs.statSync(legacyPath).size > 512
        );
        const objectKey = useLegacy
          ? `legacy:${col.locale}:${legacyRel}`
          : clipObjectKey({
              locale: col.locale,
              voiceId: effectiveVoiceId,
              modelId,
              format: flags.format,
              spoken: line.spoken,
            });
        const localPath = useLegacy ? legacyPath : path.join(flags.cacheDir, objectKey);
        const info = inspectionByKey.get(objectKey);
        const relHref = path.relative(htmlDir, localPath).split(path.sep).join("/");
        return {
          text: line.text,
          spoken: line.spoken,
          sources: line.sources,
          audioHref: fs.existsSync(localPath)
            ? relHref.startsWith("..")
              ? pathToFileURL(localPath).href
              : relHref
            : "",
          durationSec: info?.durationSec,
          lufs: info?.lufs,
          bytes: info?.bytes,
          warnings: info?.warnings ?? [],
        };
      });
      const html = buildReviewHtml({
        title: `PlanetLogi Ali Voice Review — ${col.code} (${col.locale})`,
        lesson: col.code,
        locale: col.locale,
        entries,
      });
      fs.writeFileSync(flags.previewHtml, html, "utf8");
      console.log(`Wrote listening review page: ${flags.previewHtml}`);
    }
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
