#!/usr/bin/env node
/**
 * Pre-generates bilingual (ID + EN) ElevenLabs MP3 recordings for RocketLiftMovie (g1-wn-l1)
 * and emits apps/web/src/routes/$locale/academy/movie/rocketLiftRecordings.ts.
 *
 * Reads ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, and ELEVENLABS_MODEL_ID from process.env
 * or local gitignored .env. Never logs or writes the API key.
 *
 * Usage:
 *   node scripts/ops/generate-movie-audio.mjs [--force]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const ENV_PATH = path.join(REPO_ROOT, ".env");
const PUBLIC_AUDIO_ROOT = path.join(REPO_ROOT, "apps/web/public/audio/movies/g1-wn-l1");
const RECORDINGS_TS_PATH = path.join(
  REPO_ROOT,
  "apps/web/src/routes/$locale/academy/movie/rocketLiftRecordings.ts"
);
const FORCE = process.argv.includes("--force");
const API_BASE = (process.env.ELEVENLABS_BASE_URL || "https://api.elevenlabs.io").replace(/\/+$/, "");
const OUTPUT_FORMAT = "mp3_44100_64";
const CONCURRENCY = 2;

function loadDotEnv() {
  if (!fs.existsSync(ENV_PATH)) return {};
  const map = {};
  for (const raw of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (k && !(k in map)) map[k] = v;
  }
  return map;
}

const dotEnv = loadDotEnv();
const API_KEY = (process.env.ELEVENLABS_API_KEY || dotEnv.ELEVENLABS_API_KEY || "").trim();
const VOICE_ID = (process.env.ELEVENLABS_VOICE_ID || dotEnv.ELEVENLABS_VOICE_ID || "").trim();
const MODEL_ID = (process.env.ELEVENLABS_MODEL_ID || dotEnv.ELEVENLABS_MODEL_ID || "eleven_v4_turbo").trim();

if (!API_KEY || !VOICE_ID) {
  console.error("Missing ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID (env or .env).");
  process.exit(1);
}

const NUMBERS_ID = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas",
  "Dua belas",
  "Tiga belas",
  "Empat belas",
  "Lima belas",
  "Enam belas",
  "Tujuh belas",
  "Delapan belas",
  "Sembilan belas",
  "Dua puluh",
];

const NUMBERS_EN = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
  "Twenty",
];

function interpolate(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(vars[name] ?? `{{${name}}}`));
}

function buildEntriesForLocale(locale) {
  const academyJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, `packages/i18n/locales/${locale}/academy.json`), "utf8")
  );
  const lift = academyJson.movie.lift;
  const nums = locale === "id" ? NUMBERS_ID : NUMBERS_EN;

  const fullCues =
    locale === "id"
      ? [
          ["cue-salam", "Assalamualaikum, aku Ali! Roketku punya dua puluh lantai!"],
          ["cue-stop", "Aku mau terbang ke planet ungu itu. Tapi baterai roketku habis!"],
          ["cue-need", "Ada tiga baterai cadangan di balik pintu, di lantai berbeda."],
          ["cue-note", "Catatan ini petunjuk lantainya. Yuk, naik lift dan ambil semuanya!"],
          ["cue-first", "Baterai pertama di lantai empat tambah tiga. Tekan Naik tiga kali!"],
          ["cue-found1", "Tujuh! Empat tambah tiga sama dengan tujuh."],
          ["cue-ride", "Baterai kedua di lantai tujuh tambah lima. Naik, lalu tekan Buka!"],
          ["cue-found2", "Dua belas! Tujuh tambah lima sama dengan dua belas."],
          ["cue-order", "Yang terakhir di lantai lima tambah tiga belas! Kita bisa mulai dari lima, atau dari tiga belas."],
          ["cue-choose", "Mulai dari lantai mana supaya cepat sampai? Pilih satu!"],
          ["cue-found3", "Delapan belas! Tiga baterai sudah lengkap!"],
          ["cue-ways", "Dari lima, naik tiga belas lantai. Dari tiga belas, cukup lima! Hasilnya sama, tapi lebih cepat."],
          ["cue-go", "Ketiga baterai terpasang. Roketnya siap terbang! Tekan Luncurkan!"],
          ["cue-bye", "Ingat ya, mulai dari angka yang lebih besar, lalu hitung maju. Sampai jumpa!"],
        ]
      : [
          ["cue-hello", "Hi, I'm Ali! My rocket has twenty floors!"],
          ["cue-stop", "I want to fly to that purple planet. But my rocket's batteries are empty!"],
          ["cue-need", "There are three spare ones, kept behind doors on different floors."],
          ["cue-note", "This note tells us which floors. Let's take the lift and get them all!"],
          ["cue-first", "The first battery is on floor four plus three. Press Up three times!"],
          ["cue-found1", "Seven! Four plus three makes seven."],
          ["cue-ride", "The second battery is on floor seven plus five. Go up, then press Open!"],
          ["cue-found2", "Twelve! Seven plus five makes twelve."],
          ["cue-order", "The last one is on floor five plus thirteen! We can start from five, or from thirteen."],
          ["cue-choose", "Which start gets us there quicker? Choose one!"],
          ["cue-found3", "Eighteen! That's all three batteries!"],
          ["cue-ways", "From five, it's thirteen floors up. From thirteen, only five! Same floor, less work."],
          ["cue-go", "All three batteries are in. Ready to fly! Press Launch!"],
          ["cue-bye", "Remember: start with the bigger number, then count on. See you next time!"],
        ];

  const wordLines =
    locale === "id"
      ? [
          ["word-up-intro", "Kita naik lift!"],
          ["word-steps-intro", "Kita mulai di lantai empat. Lalu naik:"],
          ["word-top-cockpit", "Sampai di kokpit!"],
          ["word-launch-3", "Tiga"],
          ["word-launch-2", "Dua"],
          ["word-launch-1", "Satu"],
          ["word-launch-go", "Meluncur!"],
        ]
      : [
          ["word-up-intro", "We take the lift!"],
          ["word-steps-intro", "We start on floor four. Then we go up:"],
          ["word-top-cockpit", "We're in the cockpit!"],
          ["word-launch-3", "Three"],
          ["word-launch-2", "Two"],
          ["word-launch-1", "One"],
          ["word-launch-go", "Blast off!"],
        ];

  const items = [];
  for (const [slug, text] of fullCues) {
    items.push({ slug, key: text, spoken: text });
  }
  for (const [slug, text] of wordLines) {
    items.push({ slug, key: text, spoken: text });
  }
  for (let n = 1; n <= 20; n++) {
    items.push({ slug: `num-${String(n).padStart(2, "0")}`, key: String(n), spoken: nums[n] });
  }

  const reactions = [
    ["react-quick-13-5", interpolate(lift.quick, { start: 13, count: 5 })],
    ["react-slow-5-13", interpolate(lift.slow, { start: 5, count: 13 })],
    ["react-which-start", lift.whichStart],
    ["react-go-up", lift.goUp],
    ["react-press-open-7", interpolate(lift.pressOpen, { floor: 7 })],
    ...[4, 5, 7, 13].map((start) => [`react-not-moved-${start}`, interpolate(lift.notMoved, { start })]),
    ...[4, 5, 7, 13].map((start) => [
      `react-start-not-counted-${start}`,
      interpolate(lift.startNotCounted, { start }),
    ]),
    ...[3, 5, 13].map((need) => [`react-count-arrows-${need}`, interpolate(lift.countArrows, { need })]),
    ["react-switch-start-13-5", interpolate(lift.switchStart, { big: 13, count: 5 })],
  ];
  for (const [slug, text] of reactions) {
    items.push({ slug, key: text, spoken: text });
  }

  // Deduplicate identical spoken texts per locale so we never pay twice for the same audio clip.
  const spokenToSlug = new Map();
  const synthTasks = [];
  const keyToUrl = {};

  for (const item of items) {
    const normalized = item.spoken.trim().toLowerCase();
    let slug = spokenToSlug.get(normalized);
    if (!slug) {
      slug = item.slug;
      spokenToSlug.set(normalized, slug);
      synthTasks.push({ locale, slug, spoken: item.spoken });
    }
    keyToUrl[item.key] = `/audio/movies/g1-wn-l1/${locale}/${slug}.mp3`;
  }

  return { synthTasks, keyToUrl };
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

async function synthesizeWithRetry(task, attempt = 1) {
  const outDir = path.join(PUBLIC_AUDIO_ROOT, task.locale);
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${task.slug}.mp3`);

  if (!FORCE && fs.existsSync(outFile) && fs.statSync(outFile).size > 512) {
    return { status: "skipped", bytes: fs.statSync(outFile).size };
  }

  const voiceSettings = {
    stability: 0.5,
    similarity_boost: 0.78,
  };
  if (!isV4Model(MODEL_ID)) {
    voiceSettings.use_speaker_boost = true;
  }

  const body = {
    text: task.spoken,
    model_id: MODEL_ID,
    voice_settings: voiceSettings,
  };
  if (modelSupportsLanguageCode(MODEL_ID)) {
    body.language_code = task.locale;
  }

  const res = await fetch(
    `${API_BASE}/v1/text-to-speech/${encodeURIComponent(VOICE_ID)}?output_format=${encodeURIComponent(OUTPUT_FORMAT)}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": API_KEY,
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
      return synthesizeWithRetry(task, attempt + 1);
    }
    const err = new Error(`ElevenLabs ${res.status} on ${task.locale}/${task.slug}: ${errText}`);
    err.status = res.status;
    throw err;
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 512) {
    throw new Error(`Audio too small (${buf.length} bytes) for ${task.locale}/${task.slug}`);
  }
  fs.writeFileSync(outFile, buf);
  return { status: "created", bytes: buf.length };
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

function emitRecordingsTs(recordingsByLocale) {
  const lines = [
    "// Generated by scripts/ops/generate-movie-audio.mjs — do not edit by hand.",
    'import type { Locale } from "@planetlogi/i18n";',
    "",
    "export const ROCKET_LIFT_RECORDINGS: Partial<Record<Locale, Record<string, string>>> = {",
  ];
  for (const locale of ["en", "id"]) {
    lines.push(`  ${locale}: {`);
    for (const [k, v] of Object.entries(recordingsByLocale[locale])) {
      lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
    }
    lines.push("  },");
  }
  lines.push("};", "");
  fs.writeFileSync(RECORDINGS_TS_PATH, lines.join("\n"), "utf8");
}

async function main() {
  const enData = buildEntriesForLocale("en");
  const idData = buildEntriesForLocale("id");
  const allTasks = [...idData.synthTasks, ...enData.synthTasks];

  console.log(
    `Generating g1-wn-l1 (RocketLiftMovie) audio: ${allTasks.length} unique clips (ID=${idData.synthTasks.length}, EN=${enData.synthTasks.length}) model=${MODEL_ID} voice=${VOICE_ID} format=${OUTPUT_FORMAT}`
  );

  let created = 0;
  let skipped = 0;
  let totalBytes = 0;

  await runPool(
    allTasks,
    async (task, num, total) => {
      const res = await synthesizeWithRetry(task);
      totalBytes += res.bytes;
      if (res.status === "created") created += 1;
      else skipped += 1;
      console.log(`[${num}/${total}] ${res.status} ${task.locale}/${task.slug}.mp3 (${res.bytes} B)`);
    },
    CONCURRENCY
  );

  emitRecordingsTs({ en: enData.keyToUrl, id: idData.keyToUrl });
  console.log(
    `\nDone! created=${created} skipped=${skipped} total=${allTasks.length} size=${(totalBytes / 1024 / 1024).toFixed(2)} MB`
  );
  console.log(`Emitted ${path.relative(REPO_ROOT, RECORDINGS_TS_PATH)}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
