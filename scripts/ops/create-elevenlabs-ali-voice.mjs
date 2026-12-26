#!/usr/bin/env node
/**
 * Creates Ali's cheerful bilingual (Indonesian + English) child boy voice in ElevenLabs
 * via Voice Design API, saves it permanently to your account, and generates EN/ID sample MP3s.
 *
 * Usage:
 *   ELEVENLABS_API_KEY="sk_..." node scripts/ops/create-elevenlabs-ali-voice.mjs
 *   # or:
 *   ELEVENLABS_API_KEY_FILE=/path/to/keyfile OUT_DIR=./tmp-ali-voice node scripts/ops/create-elevenlabs-ali-voice.mjs
 *
 * Never prints or writes the API key.
 */

import fs from "node:fs";
import path from "node:path";

const API_BASE = "https://api.elevenlabs.io";
const OUT_DIR = process.env.OUT_DIR || "./tmp-ali-voice";
const VOICE_NAME = "Ali - PlanetLogi Kid Explorer";
const VOICE_DESCRIPTION =
  "Native Indonesian. Male, very youthful animated mascot character, bright higher-pitched clear voice, lively friendly pacing, warm curious and enthusiastic delivery for an educational space-adventure animation. Clean studio recording, crisp Indonesian pronunciation, no background noise.";
const PREVIEW_TEXT =
  "Halo! Aku Ali, si penjelajah bintang! Hari ini roketku mau meluncur ke planet ungu. Yuk kita hitung bersama-sama: satu, dua, tiga, empat, lima! Seru sekali belajar matematika di antariksa!";

const SAMPLE_ID =
  "Halo, aku Ali! Roketku punya dua puluh lantai! Yuk kita belajar matematika bersama!";
const SAMPLE_EN =
  "Hi, I'm Ali! My rocket has twenty floors! Let's learn math together!";

function loadApiKey() {
  const inline = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (inline) return inline;
  const keyFile = (process.env.ELEVENLABS_API_KEY_FILE || "").trim();
  if (keyFile) {
    const content = fs.readFileSync(keyFile, "utf8").trim();
    if (content) return content;
  }
  throw new Error("Provide ELEVENLABS_API_KEY or ELEVENLABS_API_KEY_FILE.");
}

async function apiJson(apiKey, route, body) {
  const res = await fetch(`${API_BASE}${route}`, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`ElevenLabs ${route} failed (${res.status}): ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return JSON.parse(text);
}

async function synthesizeSample(apiKey, voiceId, locale, text, outPath) {
  const res = await fetch(
    `${API_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_v4_turbo",
        language_code: locale,
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.78,
        },
      }),
    }
  );
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`TTS sample (${locale}) failed (${res.status}): ${detail}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) {
    throw new Error(`TTS sample (${locale}) is unexpectedly small (${buf.length} bytes).`);
  }
  fs.writeFileSync(outPath, buf);
  console.log(`Saved ${outPath} (${buf.length} bytes)`);
}

async function main() {
  const apiKey = loadApiKey();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let design;
  for (const modelId of ["eleven_ttv_v4", "eleven_multilingual_ttv_v2", "eleven_ttv_v3"]) {
    try {
      console.log(`Designing voice previews with ${modelId}...`);
      design = await apiJson(apiKey, "/v1/text-to-voice/design", {
        model_id: modelId,
        voice_description: VOICE_DESCRIPTION,
        text: PREVIEW_TEXT,
      });
      break;
    } catch (err) {
      if (modelId === "eleven_ttv_v3") throw err;
      console.warn(`Model ${modelId} failed (${err.status ?? "err"}), trying next model...`);
    }
  }

  const previews = Array.isArray(design?.previews) ? design.previews : [];
  if (previews.length === 0) {
    throw new Error("Voice Design returned no previews.");
  }

  previews.forEach((preview, i) => {
    const outPath = path.join(OUT_DIR, `ali-preview-${i + 1}.mp3`);
    fs.writeFileSync(outPath, Buffer.from(preview.audio_base_64, "base64"));
    console.log(
      `Preview ${i + 1}: id=${preview.generated_voice_id} duration=${preview.duration_secs ?? "?"}s -> ${outPath}`
    );
  });

  const chosen = previews[0];
  console.log(`Saving permanent voice "${VOICE_NAME}" from preview ${chosen.generated_voice_id}...`);
  const created = await apiJson(apiKey, "/v1/text-to-voice", {
    voice_name: VOICE_NAME,
    voice_description:
      "Native Indonesian. Male, very youthful animated mascot character, bright higher-pitched clear voice, lively friendly pacing, warm curious and enthusiastic delivery for an educational space-adventure animation.",
    generated_voice_id: chosen.generated_voice_id,
  });

  const voiceId = created?.voice_id;
  if (!voiceId) {
    throw new Error("Voice creation response did not include voice_id.");
  }
  console.log(`Created voice_id: ${voiceId}`);

  await synthesizeSample(apiKey, voiceId, "id", SAMPLE_ID, path.join(OUT_DIR, "ali-sample-id.mp3"));
  await synthesizeSample(apiKey, voiceId, "en", SAMPLE_EN, path.join(OUT_DIR, "ali-sample-en.mp3"));

  console.log("\nAdd these to your gitignored .env / .env.prod (never commit your API key):");
  console.log(`ELEVENLABS_VOICE_ID=${voiceId}`);
  console.log("ELEVENLABS_MODEL_ID=eleven_v4_turbo");
  console.log("ELEVENLABS_OUTPUT_FORMAT=mp3_44100_128");
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
