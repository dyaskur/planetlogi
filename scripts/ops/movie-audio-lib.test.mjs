import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildReviewHtml,
  checkObjectExistsInR2,
  checkR2Config,
  checkWordGapOverflow,
  clipObjectKey,
  computeClipHash,
  computeConfigHash,
  evaluateAudioQuality,
  inspectAudioFile,
  isPathInsideDir,
  signAwsV4Request,
  uploadFileToR2IfAbsent,
} from "./movie-audio-lib.mjs";

describe("movie-audio-lib", () => {
  it("hashes spoken text, voice, model, and format deterministically without exposing raw voice IDs", () => {
    const voiceId = "secret-voice-id-123";
    const configHash = computeConfigHash({
      voiceId,
      modelId: "eleven_v4_turbo",
      format: "mp3_44100_64",
    });
    assert.match(configHash, /^[0-9a-f]{12}$/);
    assert.ok(!configHash.includes("secret"));

    const k1 = clipObjectKey({
      locale: "id",
      voiceId,
      modelId: "eleven_v4_turbo",
      format: "mp3_44100_64",
      spoken: "Assalamualaikum, ini Ali!",
    });
    const k2 = clipObjectKey({
      locale: "id",
      voiceId,
      modelId: "eleven_v4_turbo",
      format: "mp3_44100_64",
      spoken: "Assalamualaikum, ini Ali!",
    });
    const kChangedText = clipObjectKey({
      locale: "id",
      voiceId,
      modelId: "eleven_v4_turbo",
      format: "mp3_44100_64",
      spoken: "Assalamualaikum, ini Ali lagi!",
    });
    const kChangedVoice = computeClipHash({
      locale: "id",
      voiceId: "other-voice",
      modelId: "eleven_v4_turbo",
      format: "mp3_44100_64",
      spoken: "Assalamualaikum, ini Ali!",
    });

    assert.equal(k1, k2);
    assert.match(k1, /^movies\/v1\/id\/assalamualaikum-ini-ali-[0-9a-f]{12}\.mp3$/);
    assert.notEqual(k1, kChangedText);
    assert.ok(!k1.includes(kChangedVoice));
  });

  it("reports missing Cloudflare R2 environment variables accurately", () => {
    const missingAll = checkR2Config({});
    assert.equal(missingAll.ok, false);
    assert.deepEqual(missingAll.missing, [
      "R2_ENDPOINT",
      "R2_BUCKET",
      "R2_PUBLIC_URL",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
    ]);

    const ok = checkR2Config({
      R2_ENDPOINT: "https://acct.r2.cloudflarestorage.com/",
      R2_BUCKET: "planetlogi-audio",
      R2_PUBLIC_URL: "https://audio.planetlogi.yaskur.net/",
      R2_ACCESS_KEY_ID: "ak",
      R2_SECRET_ACCESS_KEY: "sk",
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.endpoint, "https://acct.r2.cloudflarestorage.com");
    assert.equal(ok.publicUrl, "https://audio.planetlogi.yaskur.net");
  });

  it("signs AWS SigV4 requests and skips existing R2 objects without overwriting", async () => {
    const headers = signAwsV4Request({
      method: "HEAD",
      url: "https://acct.r2.cloudflarestorage.com/planetlogi-audio/movies/v1/id/test-0123456789ab.mp3",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "SECRETEXAMPLE",
      now: new Date("2027-01-02T10:00:00.000Z"),
    });
    assert.match(
      headers.Authorization,
      /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20270102\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
    );

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "r2-test-"));
    const clipPath = path.join(tmp, "clip.mp3");
    fs.writeFileSync(clipPath, Buffer.alloc(1024, 1));
    const env = {
      R2_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
      R2_BUCKET: "planetlogi-audio",
      R2_PUBLIC_URL: "https://audio.planetlogi.yaskur.net",
      R2_ACCESS_KEY_ID: "ak",
      R2_SECRET_ACCESS_KEY: "sk",
    };

    try {
      const methodsExists = [];
      const resExists = await uploadFileToR2IfAbsent({
        localPath: clipPath,
        objectKey: "movies/v1/id/clip-0123456789ab.mp3",
        env,
        fetchImpl: async (_url, init) => {
          methodsExists.push(init.method);
          return new Response(null, { status: 200 });
        },
      });
      assert.equal(resExists.status, "exists");
      assert.deepEqual(methodsExists, ["HEAD"]);

      const callsUpload = [];
      const resUpload = await uploadFileToR2IfAbsent({
        localPath: clipPath,
        objectKey: "movies/v1/id/clip-0123456789ab.mp3",
        env,
        fetchImpl: async (_url, init) => {
          callsUpload.push({ method: init.method, headers: init.headers });
          return new Response(null, { status: init.method === "HEAD" ? 404 : 200 });
        },
      });
      assert.equal(resUpload.status, "uploaded");
      assert.equal(callsUpload.length, 2);
      assert.equal(callsUpload[1].method, "PUT");
      assert.equal(
        callsUpload[1].headers["cache-control"],
        "public, max-age=31536000, immutable"
      );
      assert.equal(callsUpload[1].headers["content-type"], "audio/mpeg");
      assert.equal(callsUpload[1].headers["if-none-match"], "*");

      // Concurrent race: HEAD returns 404, conditional PUT returns 412 -> treated as existing (never overwrites)
      const resRace = await uploadFileToR2IfAbsent({
        localPath: clipPath,
        objectKey: "movies/v1/id/clip with space-0123456789ab.mp3",
        env,
        fetchImpl: async (url, init) => {
          assert.ok(url.includes("clip%20with%20space-0123456789ab.mp3"));
          return new Response(null, { status: init.method === "HEAD" ? 404 : 412 });
        },
      });
      assert.equal(resRace.status, "exists");

      // checkObjectExistsInR2: 200 -> true, 404 -> false, non-404 -> throws
      assert.equal(
        await checkObjectExistsInR2({
          objectKey: "movies/v1/id/test-0123456789ab.mp3",
          env,
          fetchImpl: async () => new Response(null, { status: 200 }),
        }),
        true
      );
      assert.equal(
        await checkObjectExistsInR2({
          objectKey: "movies/v1/id/test-0123456789ab.mp3",
          env,
          fetchImpl: async () => new Response(null, { status: 404 }),
        }),
        false
      );
      await assert.rejects(
        checkObjectExistsInR2({
          objectKey: "movies/v1/id/test-0123456789ab.mp3",
          env,
          fetchImpl: async () => new Response(null, { status: 500 }),
        }),
        /R2 HEAD .* failed with HTTP 500/
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("reports ffmpeg errors, non-zero exits, and missing LUFS output in inspectAudioFile", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pl-inspect-test-"));
    const clipPath = path.join(tmp, "sample.mp3");
    fs.writeFileSync(clipPath, Buffer.alloc(12000, 1));
    const fakeProbe = () => JSON.stringify({ format: { duration: "1.5", bit_rate: "64000" } });
    try {
      assert.throws(
        () =>
          inspectAudioFile(clipPath, {
            spokenText: "Halo",
            execFileSyncImpl: fakeProbe,
            spawnSyncImpl: () => ({ error: new Error("ENOENT"), status: null, stderr: "" }),
          }),
        /ffmpeg analysis failed/
      );
      assert.throws(
        () =>
          inspectAudioFile(clipPath, {
            spokenText: "Halo",
            execFileSyncImpl: fakeProbe,
            spawnSyncImpl: () => ({ error: null, status: 1, stderr: "invalid data" }),
          }),
        /ffmpeg exited with status 1/
      );
      assert.throws(
        () =>
          inspectAudioFile(clipPath, {
            spokenText: "Halo",
            execFileSyncImpl: fakeProbe,
            spawnSyncImpl: () => ({ error: null, status: 0, stderr: "no loudness header" }),
          }),
        /did not report integrated LUFS/
      );
      const ok = inspectAudioFile(clipPath, {
        spokenText: "Halo",
        execFileSyncImpl: fakeProbe,
        spawnSyncImpl: () => ({ error: null, status: 0, stderr: "Summary:\n  I: -20.4 LUFS\n" }),
      });
      assert.equal(ok.lufs, -20.4);
      assert.deepEqual(ok.warnings, []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("flags audio anomalies and counting-word timing overflows", () => {
    const clean = evaluateAudioQuality({
      bytes: 14000,
      durationSec: 2.1,
      lufs: -20.0,
      maxSilenceSec: 0.2,
      spokenText: "Assalamualaikum, ini Ali!",
    });
    assert.deepEqual(clean, []);

    const bad = evaluateAudioQuality({
      bytes: 120,
      durationSec: 0.1,
      lufs: -31.5,
      maxSilenceSec: 1.8,
      spokenText: "Assalamualaikum, ini Ali! Hari ini aku di peternakan Nenek.",
    });
    assert.ok(bad.some((w) => w.includes("file too small")));
    assert.ok(bad.some((w) => w.includes("empty or invalid duration")));
    assert.ok(bad.some((w) => w.includes("long silence")));
    assert.ok(bad.some((w) => w.includes("loudness outlier")));

    assert.equal(
      checkWordGapOverflow({ gapSec: 0.9, durationSec: 0.85, activeEndSec: 0.7 }),
      null
    );
    assert.match(
      checkWordGapOverflow({ gapSec: 0.9, durationSec: 1.2, activeEndSec: 1.05 }) ?? "",
      /exceeds gap/
    );
  });

  it("builds review HTML and detects paths inside the repository", () => {
    const html = buildReviewHtml({
      title: "Review",
      lesson: "g1-n10-l6",
      locale: "id",
      entries: [
        {
          text: "4 tambah 6",
          spoken: "Empat tambah enam",
          sources: ["cue"],
          audioHref: "file:///tmp/a.mp3",
          durationSec: 1.4,
          lufs: -20.2,
          bytes: 11200,
          warnings: [],
        },
      ],
    });
    assert.ok(html.includes("4 tambah 6"));
    assert.ok(html.includes("Empat tambah enam"));
    assert.ok(html.includes("<audio controls"));
    assert.equal(isPathInsideDir("/repo/foo/bar.html", "/repo"), true);
    assert.equal(isPathInsideDir("/tmp/bar.html", "/repo"), false);
  });
});
