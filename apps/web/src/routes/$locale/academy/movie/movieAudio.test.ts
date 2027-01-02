// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../../../store/authStore";
import { resetTtsAudioForTest, setTtsCapabilityForTest } from "../../../../components/ttsAudio";
import { MovieAudio } from "./movieAudio";

class FakeNode {
  outs = new Set<FakeNode>();
  gain = param();
  frequency = param();
  start = () => void sources.push(this);
  stop = () => {};
  connect(to: FakeNode) {
    this.outs.add(to);
    return to;
  }
  disconnect() {
    this.outs.clear();
  }
  reaches(target: FakeNode): boolean {
    return this === target || [...this.outs].some((out) => out.reaches(target));
  }
}
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
let sources: FakeNode[] = [];
let speakers: FakeNode;

describe("MovieAudio", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sources = [];
    speakers = new FakeNode();
    const node = () => new FakeNode();
    vi.stubGlobal("AudioContext", class {
      currentTime = 0;
      sampleRate = 10;
      destination = speakers;
      createGain = node;
      createOscillator = node;
      createBiquadFilter = node;
      createBufferSource = node;
      createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
      resume = async () => {};
      close = async () => {};
    });
  });
  afterEach(() => {
    resetTtsAudioForTest();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const audible = () => sources.filter((source) => source.reaches(speakers)).length;

  it.each([
    { how: "pausing", stop: (audio: MovieAudio) => audio.silence(), resume: () => {} },
    { how: "muting", stop: (audio: MovieAudio) => audio.setMuted(true), resume: (audio: MovieAudio) => audio.setMuted(false) },
  ])("$how cuts sounds that are already scheduled, and later sounds play again", ({ stop, resume }) => {
    const audio = new MovieAudio();
    audio.unlock();
    audio.sfx("launch");
    expect(audible()).toBe(2);

    stop(audio);
    expect(audible()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(audible()).toBe(0);

    resume(audio);
    audio.sfx("pop");
    expect(audible()).toBe(1);
    audio.dispose();
  });

  it.each(["silence", "stop"])("loops the sounds of a place until %s, and plays none while muted", (end) => {
    const audio = new MovieAudio();
    audio.unlock();
    const stop = audio.startAmbience("river");
    expect(audible()).toBe(1);
    expect((sources[0] as FakeNode & { loop?: boolean }).loop).toBe(true);
    if (end === "stop") stop();
    else audio.silence();
    expect(audible()).toBe(0);
    stop();

    audio.setMuted(true);
    audio.startAmbience("river");
    expect(audible()).toBe(0);
    audio.dispose();
  });

  it("starts no nature sound, and does not fail, in a browser without audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    const audio = new MovieAudio();
    audio.unlock();
    expect(() => audio.startAmbience("river")()).not.toThrow();
    expect(sources).toHaveLength(0);
    audio.dispose();
  });

  it("resumes a suspended or interrupted AudioContext on subsequent unlock calls", () => {
    const resume = vi.fn(async () => {});
    const node = () => new FakeNode();
    vi.stubGlobal("AudioContext", class {
      state = "interrupted";
      currentTime = 0;
      sampleRate = 10;
      destination = speakers;
      createGain = node;
      createOscillator = node;
      createBiquadFilter = node;
      createBufferSource = node;
      createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
      resume = resume;
      close = async () => {};
    });
    const audio = new MovieAudio();
    audio.unlock();
    expect(resume).toHaveBeenCalledTimes(1);
    audio.unlock();
    expect(resume).toHaveBeenCalledTimes(2);
    audio.dispose();
  });

  it("uses neural TTS when ready and falls back to Web Speech API if synthesis fails", async () => {
    vi.useRealTimers();
    const spoken: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: (u: { text: string }) => spoken.push(u.text),
      cancel: () => {},
    });

    class FakeAudio {
      src = "";
      preload = "";
      playsInline = false;
      currentTime = 0;
      duration = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      setAttribute() {}
      play() {
        return Promise.resolve();
      }
      pause() {}
    }
    vi.stubGlobal("Audio", FakeAudio);
    setTtsCapabilityForTest("ready");

    const synthSpy = vi.spyOn(apiClient, "synthesizeTts").mockResolvedValueOnce({
      hash: "h1",
      locale: "id",
      voiceId: "ali-voice",
      verbalized: "Halo, aku Ali!",
      audioUrl: "/api/v1/tts/audio/h1.mp3",
      audioAvailable: true,
      status: "READY",
      providerConfigured: true,
      cdnUploadConfigured: true,
      storageScope: "POSTGRES_AUDIO_CACHE",
      cacheHit: false,
      cacheControl: "public, max-age=31536000, immutable",
      fallbackMode: "NEURAL_CDN",
    }).mockRejectedValueOnce(new Error("network down"));

    const audio = new MovieAudio();
    audio.say("Halo, aku Ali!", "id");
    await Promise.resolve();
    await Promise.resolve();
    expect(synthSpy).toHaveBeenCalledWith("Halo, aku Ali!", "id");
    expect(spoken).toHaveLength(0);

    audio.say("Gagal sintesis", "id");
    await new Promise((r) => setTimeout(r, 10));
    expect(spoken).toEqual(["Gagal sintesis"]);
    audio.dispose();
  });

  it("falls back to device voice when a recorded clip fails to load", async () => {
    vi.useRealTimers();
    const spoken: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: (u: { text: string }) => spoken.push(u.text),
      cancel: () => {},
    });

    class FailingAudio {
      src = "";
      preload = "";
      playsInline = false;
      currentTime = 0;
      duration = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      setAttribute() {}
      play() {
        return Promise.reject(new Error("404 Not Found"));
      }
      pause() {}
    }
    vi.stubGlobal("Audio", FailingAudio);

    const audio = new MovieAudio({
      "Assalamualaikum, ini Ali!": "https://cdn.example.com/movies/v1/id/missing.mp3",
    });
    audio.say("Assalamualaikum, ini Ali!", "id");
    await new Promise((r) => setTimeout(r, 10));
    expect(spoken).toEqual(["Assalamualaikum, ini Ali!"]);
    audio.dispose();
  });

  it("does not fall back to device voice if a failing recording was muted or hushed first", async () => {
    vi.useRealTimers();
    const spoken: string[] = [];
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: (u: { text: string }) => spoken.push(u.text),
      cancel: () => {},
    });

    const rejectors: Array<(err: Error) => void> = [];
    class DeferredFailingAudio {
      src = "";
      preload = "";
      playsInline = false;
      currentTime = 0;
      duration = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      setAttribute() {}
      play() {
        return new Promise<void>((_, reject) => {
          rejectors.push(reject);
        });
      }
      pause() {}
    }
    vi.stubGlobal("Audio", DeferredFailingAudio);

    const audio = new MovieAudio({
      "Line one": "https://cdn.example.com/line-one.mp3",
    });
    audio.say("Line one", "en");
    audio.hush();
    for (const reject of rejectors) reject(new Error("aborted"));
    await new Promise((r) => setTimeout(r, 10));
    expect(spoken).toEqual([]);
    audio.dispose();
  });

  it("uses updated recordings after setRecordings is called", async () => {
    vi.useRealTimers();
    const playedUrls: string[] = [];
    class RecordingAudio {
      src = "";
      preload = "";
      playsInline = false;
      currentTime = 0;
      duration = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      setAttribute() {}
      play() {
        playedUrls.push(this.src);
        return Promise.resolve();
      }
      pause() {}
    }
    vi.stubGlobal("Audio", RecordingAudio);

    const audio = new MovieAudio();
    audio.setRecordings({
      "Hello Ali": "https://cdn.example.com/movies/v1/en/hello-ali-abc123456789.mp3",
    });
    audio.say("Hello Ali", "en");
    expect(playedUrls.filter((u) => !u.startsWith("data:"))).toEqual([
      "https://cdn.example.com/movies/v1/en/hello-ali-abc123456789.mp3",
    ]);
    audio.dispose();
  });

  it("prefetches recorded clip URLs once even when neural TTS is unavailable", () => {
    const fetched: Array<{ url: string; mode?: RequestMode }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        fetched.push({ url, mode: init?.mode });
        return new Response(null, { status: 200 });
      })
    );

    const audio = new MovieAudio({
      "Satu!": "https://cdn.example.com/movies/v1/id/satu-0123456789ab.mp3",
      "Dua!": "https://cdn.example.com/movies/v1/id/dua-0123456789ab.mp3",
    });
    audio.prefetch(["Satu!", "Dua!", "Satu!"], "id");
    expect(fetched).toEqual([
      { url: "https://cdn.example.com/movies/v1/id/satu-0123456789ab.mp3", mode: "no-cors" },
      { url: "https://cdn.example.com/movies/v1/id/dua-0123456789ab.mp3", mode: "no-cors" },
    ]);
    audio.dispose();
  });

  it("skips neural TTS calls when prefetch runs with recordedOnly before a manifest arrives", () => {
    setTtsCapabilityForTest("ready");
    const synthSpy = vi.spyOn(apiClient, "synthesizeTts").mockResolvedValue({
      hash: "h-pref",
      locale: "id",
      voiceId: "ali-voice",
      verbalized: "Assalamualaikum, ini Ali!",
      audioUrl: "/api/v1/tts/audio/h-pref.mp3",
      audioAvailable: true,
      status: "READY",
      providerConfigured: true,
      cdnUploadConfigured: true,
      storageScope: "POSTGRES_AUDIO_CACHE",
      cacheHit: false,
      cacheControl: "public, max-age=31536000, immutable",
      fallbackMode: "NEURAL_CDN",
    });
    const fetched: Array<{ url: string; mode?: RequestMode }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        fetched.push({ url, mode: init?.mode });
        return new Response(null, { status: 200 });
      })
    );

    const audio = new MovieAudio();
    audio.prefetch(["Assalamualaikum, ini Ali!"], "id", { recordedOnly: true });
    expect(synthSpy).not.toHaveBeenCalled();
    expect(fetched).toEqual([]);

    audio.setRecordings({
      "Assalamualaikum, ini Ali!": "https://cdn.example.com/movies/v1/id/assalamualaikum-ini-ali-0123456789ab.mp3",
    });
    audio.prefetch(["Assalamualaikum, ini Ali!"], "id", { recordedOnly: true });
    expect(synthSpy).not.toHaveBeenCalled();
    expect(fetched).toEqual([
      { url: "https://cdn.example.com/movies/v1/id/assalamualaikum-ini-ali-0123456789ab.mp3", mode: "no-cors" },
    ]);
    audio.dispose();
  });

  it("switches an in-flight neural TTS line to the recorded clip when setRecordings arrives, without dropping it", async () => {
    vi.useRealTimers();
    setTtsCapabilityForTest("ready");
    const playedUrls: string[] = [];
    class RecordingAudio {
      src = "";
      preload = "";
      playsInline = false;
      currentTime = 0;
      duration = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      setAttribute() {}
      play() {
        playedUrls.push(this.src);
        return Promise.resolve();
      }
      pause() {}
    }
    vi.stubGlobal("Audio", RecordingAudio);

    const resolvers: Array<() => void> = [];
    vi.spyOn(apiClient, "synthesizeTts").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(() =>
            resolve({
              hash: "h-race",
              locale: "id",
              voiceId: "ali-voice",
              verbalized: "Halo Ali!",
              audioUrl: "https://tts.example.com/halo-ali.mp3",
              audioAvailable: true,
              status: "READY",
              providerConfigured: true,
              cdnUploadConfigured: true,
              storageScope: "POSTGRES_AUDIO_CACHE",
              cacheHit: false,
              cacheControl: "public, max-age=31536000, immutable",
              fallbackMode: "NEURAL_CDN",
            })
          );
        })
    );

    const audio = new MovieAudio();
    audio.say("Halo Ali!", "id");
    // Unrelated manifest update must NOT drop the in-flight TTS line
    audio.setRecordings({
      "Baris lain": "https://cdn.example.com/movies/v1/id/baris-lain-0123456789ab.mp3",
    });
    // Matching manifest arrives before TTS resolves: switch straight to the recorded clip
    audio.setRecordings({
      "Halo Ali!": "https://cdn.example.com/movies/v1/id/halo-ali-0123456789ab.mp3",
    });
    // Late TTS response resolves after the switch and must not overwrite the recording
    for (const finish of resolvers) finish();
    await new Promise((r) => setTimeout(r, 10));

    expect(playedUrls.filter((u) => !u.startsWith("data:"))).toEqual([
      "https://cdn.example.com/movies/v1/id/halo-ali-0123456789ab.mp3",
    ]);
    audio.dispose();
  });
});
