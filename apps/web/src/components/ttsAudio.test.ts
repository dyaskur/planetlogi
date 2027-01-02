// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../store/authStore";
import {
  cancelWebSpeechIfActive,
  enablePlaybackAudioSession,
  isWebSpeechBusy,
  playAudioUrl,
  prefetchTts,
  resetTtsAudioForTest,
  setTtsCapabilityForTest,
  speakWebSpeech,
  stopSharedAudio,
  unlockSharedAudio,
  warmTtsCapability,
} from "./ttsAudio";

class FakeAudioElement {
  static instances: FakeAudioElement[] = [];
  src = "";
  preload = "";
  playsInline = false;
  currentTime = 0;
  duration = 2.5;
  paused = true;
  attrs = new Map<string, string>();
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onloadedmetadata: (() => void) | null = null;
  playCalls: string[] = [];
  pauseCalls = 0;

  constructor() {
    FakeAudioElement.instances.push(this);
  }

  setAttribute(name: string, val: string) {
    this.attrs.set(name, val);
  }

  play() {
    this.paused = false;
    this.playCalls.push(this.src);
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
    this.pauseCalls += 1;
  }
}

describe("ttsAudio (iOS unlock & ElevenLabs client cache)", () => {
  beforeEach(() => {
    FakeAudioElement.instances = [];
    resetTtsAudioForTest();
    vi.stubGlobal("Audio", FakeAudioElement);
  });

  afterEach(() => {
    stopSharedAudio();
    resetTtsAudioForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sets navigator.audioSession.type to playback for iOS silent-switch bypass", () => {
    const audioSession = { type: "ambient" };
    Object.defineProperty(navigator, "audioSession", {
      value: audioSession,
      configurable: true,
    });
    enablePlaybackAudioSession();
    expect(audioSession.type).toBe("playback");
    delete (navigator as unknown as { audioSession?: unknown }).audioSession;
  });

  it("primes one persistent playsInline HTMLAudioElement and reuses it across clips", async () => {
    unlockSharedAudio();
    expect(FakeAudioElement.instances).toHaveLength(1);
    const el = FakeAudioElement.instances[0]!;
    expect(el.playsInline).toBe(true);
    expect(el.attrs.get("playsinline")).toBe("");
    expect(el.playCalls[0]).toMatch(/^data:audio\/wav;base64,/);

    const onDuration = vi.fn();
    const onEnd = vi.fn();
    playAudioUrl("/api/v1/tts/audio/aaa.mp3", { onDuration, onEnd });
    expect(FakeAudioElement.instances).toHaveLength(1);
    expect(el.src).toBe("/api/v1/tts/audio/aaa.mp3");
    el.onloadedmetadata?.();
    expect(onDuration).toHaveBeenCalledWith(2.5);
    el.onended?.();
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Second clip reuses the exact same unlocked element.
    const onEnd2 = vi.fn();
    playAudioUrl("/api/v1/tts/audio/bbb.mp3", { onEnd: onEnd2 });
    expect(FakeAudioElement.instances).toHaveLength(1);
    expect(el.src).toBe("/api/v1/tts/audio/bbb.mp3");
    el.onended?.();
    expect(onEnd2).toHaveBeenCalledTimes(1);
  });

  it("warms capability from /api/v1/tts/status and deduplicates prefetch calls", async () => {
    vi.spyOn(apiClient, "getTtsStatus").mockResolvedValue({
      status: "READY",
      providerConfigured: true,
      cdnUploadConfigured: true,
      audioAvailable: true,
      durableStorage: true,
      cacheScope: "POSTGRES_AUDIO_CACHE",
      fallbackMode: "NEURAL_CDN",
      notice: "ok",
    });
    const synthSpy = vi.spyOn(apiClient, "synthesizeTts").mockResolvedValue({
      hash: "abc",
      locale: "id",
      voiceId: "ali-voice",
      verbalized: "Halo Ali!",
      audioUrl: "/api/v1/tts/audio/abc.mp3",
      audioAvailable: true,
      status: "READY",
      providerConfigured: true,
      cdnUploadConfigured: true,
      storageScope: "POSTGRES_AUDIO_CACHE",
      cacheHit: false,
      cacheControl: "public, max-age=31536000, immutable",
      fallbackMode: "NEURAL_CDN",
    });

    expect(await warmTtsCapability()).toBe(true);
    const [u1, u2] = await Promise.all([
      prefetchTts("Halo Ali!", "id"),
      prefetchTts("Halo Ali!", "id"),
    ]);
    expect(synthSpy).toHaveBeenCalledTimes(1);
    expect(u1).toBe(u2);
    expect(u1).toContain("/api/v1/tts/audio/abc.mp3");

    // Subsequent call hits client LRU cache.
    const u3 = await prefetchTts("Halo Ali!", "id");
    expect(synthSpy).toHaveBeenCalledTimes(1);
    expect(u3).toBe(u1);
  });

  it("skips speechSynthesis.cancel() when idle and neutralizes pitch on iOS", () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        voice = null;
        rate = 1;
        pitch = 1;
        onend = null;
        onerror = null;
        constructor(text: string) {
          this.text = text;
        }
      }
    );
    vi.stubGlobal("speechSynthesis", {
      speaking: false,
      pending: false,
      getVoices: () => [],
      cancel,
      speak,
    });
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      configurable: true,
    });

    const utter = speakWebSpeech("Halo Ali!", "id", { pitch: 1.15 });
    expect(cancel).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(utter?.pitch).toBe(1.0);
    setTtsCapabilityForTest("unknown");
  });

  it("waits a moment after stopping a line, because browsers get stuck otherwise", () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const synth = {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: (line: { text: string }) => {
        spoken.push(line.text);
        synth.speaking = true;
      },
      cancel: vi.fn(() => {
        synth.speaking = false;
      }),
    };
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      constructor(readonly text: string) {}
    });
    vi.stubGlobal("speechSynthesis", synth);

    speakWebSpeech("one", "en");
    expect(spoken).toEqual(["one"]);

    // Two quick taps while the first line is read. Only the last one counts.
    speakWebSpeech("two", "en");
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60);
    speakWebSpeech("three", "en");
    expect(spoken).toEqual(["one"]);
    expect(isWebSpeechBusy()).toBe(true);
    // A queued line keeps its place, also when it comes less than a millisecond later.
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 0.5);
    speakWebSpeech("four", "en", { interrupt: false });
    clock.mockRestore();
    vi.advanceTimersByTime(200);
    expect(spoken).toEqual(["one", "three", "four"]);

    // Stopping also drops a line that still waits, and tells its reader.
    const onError = vi.fn();
    speakWebSpeech("five", "en", { onError });
    expect(onError).not.toHaveBeenCalled();
    cancelWebSpeechIfActive();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(isWebSpeechBusy()).toBe(false);
    vi.advanceTimersByTime(500);
    expect(spoken).toHaveLength(3);

    // With nothing to stop, a line starts at once. iPhones need that inside a tap.
    speakWebSpeech("six", "en");
    expect(spoken.at(-1)).toBe("six");
    vi.useRealTimers();
  });
});
