import type { Locale } from "@planetlogi/i18n";
import { apiClient, resolveApiUrl } from "../store/authStore";

// Valid 44-byte silent mono PCM WAV (8 kHz, 8-bit, 1 sample) used to prime a
// single reusable HTMLAudioElement inside a user tap gesture on iOS Safari.
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const MAX_CACHE_ENTRIES = 256;
const CAPABILITY_RETRY_MS = 30_000;

type TtsCapabilityState = "unknown" | "ready" | "fallback";

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

let sharedAudioEl: HTMLAudioElement | null = null;
let sharedAudioUnlocked = false;
let sharedAudioGen = 0;
let activeAudioCleanup: (() => void) | null = null;

let sharedAudioCtx: AudioContext | null = null;

let ttsCapability: TtsCapabilityState = "unknown";
let capabilityInFlight: Promise<boolean> | null = null;
let lastCapabilityFailureAt = 0;

const ttsUrlCache = new Map<string, string>();
const ttsInFlight = new Map<string, Promise<string | null>>();

let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerAttached = false;

/**
 * Browsers often get stuck when a line starts right after cancel(): they report "speaking", but say nothing and never
 * report an end. A short pause avoids it. In Chromium, Chrome and Opera, 0 ms often failed and 50 ms never did.
 */
const WEB_SPEECH_PAUSE_MS = 120;
let webSpeechReadyAt = 0;
/** Lines that wait for the end of that pause, each with its `onError`. */
const waitingLines = new Map<ReturnType<typeof setTimeout>, (() => void) | undefined>();

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports Macintosh in userAgent with touch points.
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

function cacheKey(text: string, locale: Locale): string {
  return `${locale}|${text.trim()}`;
}

function setCachedUrl(key: string, url: string) {
  if (ttsUrlCache.has(key)) {
    ttsUrlCache.delete(key);
  } else if (ttsUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = ttsUrlCache.keys().next().value;
    if (oldest !== undefined) ttsUrlCache.delete(oldest);
  }
  ttsUrlCache.set(key, url);
}

/**
 * Opt into the "playback" audio session on iOS 17+ Safari so spoken narration
 * and lesson audio keep playing even when the hardware Silent switch is on.
 */
export function enablePlaybackAudioSession() {
  if (typeof navigator === "undefined") return;
  try {
    const nav = navigator as NavigatorWithAudioSession;
    if (nav.audioSession) {
      nav.audioSession.type = "playback";
    }
  } catch {
    // Ignore unsupported or restricted audioSession implementations.
  }
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  if (!sharedAudioEl) {
    const el = new Audio();
    el.preload = "auto";
    (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    el.setAttribute?.("playsinline", "");
    el.setAttribute?.("webkit-playsinline", "");
    sharedAudioEl = el;
  }
  return sharedAudioEl;
}

/**
 * Synchronously primes a single reusable HTMLAudioElement inside a user tap
 * gesture so later async TTS fetches or animation cues can play on iOS Safari.
 */
export function unlockSharedAudio() {
  enablePlaybackAudioSession();
  if (sharedAudioUnlocked) return;
  const el = getSharedAudioElement();
  if (!el) return;
  // Avoid interrupting an active playback session.
  if (activeAudioCleanup) {
    sharedAudioUnlocked = true;
    return;
  }
  try {
    el.src = SILENT_WAV_DATA_URI;
    const playPromise = el.play?.();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise
        .then(() => {
          if (!activeAudioCleanup && el.src === SILENT_WAV_DATA_URI) {
            el.pause?.();
          }
        })
        .catch(() => {
          // Leave unlocked=false so the next user gesture retries priming.
          sharedAudioUnlocked = false;
        });
    } else {
      el.pause?.();
    }
    sharedAudioUnlocked = true;
  } catch {
    sharedAudioUnlocked = false;
  }
}

/** Returns a single shared AudioContext resumed safely for iOS WebKit SFX. */
export function unlockSharedAudioContext(): AudioContext | null {
  enablePlaybackAudioSession();
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioCtx || (sharedAudioCtx.state as string) === "closed") {
      sharedAudioCtx = new Ctx();
    }
    if (
      sharedAudioCtx.state === "suspended" ||
      (sharedAudioCtx.state as string) === "interrupted"
    ) {
      void sharedAudioCtx.resume?.().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    sharedAudioCtx = null;
    return null;
  }
}

/** Queries /api/v1/tts/status once (retrying after 30s on network error). */
export function warmTtsCapability(): Promise<boolean> {
  if (ttsCapability === "ready") return Promise.resolve(true);
  if (ttsCapability === "fallback") return Promise.resolve(false);
  if (capabilityInFlight) return capabilityInFlight;
  if (lastCapabilityFailureAt > 0 && Date.now() - lastCapabilityFailureAt < CAPABILITY_RETRY_MS) {
    return Promise.resolve(false);
  }
  if (typeof apiClient?.getTtsStatus !== "function") {
    return Promise.resolve(false);
  }
  capabilityInFlight = apiClient
    .getTtsStatus()
    .then((status) => {
      ttsCapability = status?.audioAvailable ? "ready" : "fallback";
      lastCapabilityFailureAt = 0;
      return ttsCapability === "ready";
    })
    .catch(() => {
      lastCapabilityFailureAt = Date.now();
      return false;
    })
    .finally(() => {
      capabilityInFlight = null;
    });
  return capabilityInFlight;
}

export function isNeuralTtsReady(): boolean {
  return ttsCapability === "ready";
}

export function getCachedTtsUrl(text: string, locale: Locale): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const key = cacheKey(trimmed, locale);
  const hit = ttsUrlCache.get(key);
  if (!hit) return null;
  // Refresh LRU order.
  ttsUrlCache.delete(key);
  ttsUrlCache.set(key, hit);
  return hit;
}

/**
 * Prefetches neural TTS audio URL for a line if backend synthesis is ready.
 * Deduplicates concurrent requests and caches resolved URLs in memory.
 */
export function prefetchTts(text: string, locale: Locale): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed || !isNeuralTtsReady()) return Promise.resolve(null);
  const cached = getCachedTtsUrl(trimmed, locale);
  if (cached) return Promise.resolve(cached);

  const key = cacheKey(trimmed, locale);
  const pending = ttsInFlight.get(key);
  if (pending) return pending;
  if (typeof apiClient?.synthesizeTts !== "function") return Promise.resolve(null);

  const promise = apiClient
    .synthesizeTts(trimmed, locale)
    .then((res) => {
      if (!res?.audioAvailable || !res.audioUrl) return null;
      const resolved = resolveApiUrl(res.audioUrl);
      setCachedUrl(key, resolved);
      return resolved;
    })
    .catch(() => null)
    .finally(() => {
      ttsInFlight.delete(key);
    });

  ttsInFlight.set(key, promise);
  return promise;
}

export interface PlayAudioOptions {
  onDuration?: (durationSec: number) => void;
  onEnd?: () => void;
  onError?: () => void;
}

/** Stops any currently playing clip on the shared HTMLAudioElement. */
export function stopSharedAudio() {
  sharedAudioGen += 1;
  const cleanup = activeAudioCleanup;
  activeAudioCleanup = null;
  if (cleanup) {
    cleanup();
  } else if (sharedAudioEl && sharedAudioEl.src !== SILENT_WAV_DATA_URI) {
    try {
      sharedAudioEl.pause?.();
    } catch {
      // Ignore pause errors on torn-down media elements.
    }
  }
}

/**
 * Plays an audio URL on the single unlocked HTMLAudioElement with generation
 * tracking so superseded clips never fire stale end/error callbacks.
 * Returns a cancel function that stops only this playback.
 */
export function playAudioUrl(url: string, opts: PlayAudioOptions = {}): () => void {
  enablePlaybackAudioSession();
  const el = getSharedAudioElement();
  if (!el || !url) {
    opts.onError?.();
    return () => {};
  }

  stopSharedAudio();
  const gen = ++sharedAudioGen;
  let settled = false;

  const detach = () => {
    el.onended = null;
    el.onerror = null;
    el.onloadedmetadata = null;
  };

  const cleanup = () => {
    if (settled) return;
    settled = true;
    detach();
    try {
      el.pause?.();
    } catch {
      // Ignore pause errors.
    }
  };

  activeAudioCleanup = cleanup;

  const finish = (kind: "end" | "error") => {
    if (gen !== sharedAudioGen || settled) return;
    settled = true;
    activeAudioCleanup = null;
    detach();
    if (kind === "end") opts.onEnd?.();
    else opts.onError?.();
  };

  el.onloadedmetadata = () => {
    if (gen !== sharedAudioGen || settled) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      opts.onDuration?.(el.duration);
    }
  };
  el.onended = () => finish("end");
  el.onerror = () => finish("error");

  try {
    if (el.src !== url) {
      el.src = url;
    } else {
      el.currentTime = 0;
    }
    const playPromise = el.play?.();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.catch(() => finish("error"));
    } else {
      // In non-browser environments (e.g. jsdom), play() may return undefined and never emit ended.
      finish("error");
    }
  } catch {
    finish("error");
  }

  return () => {
    if (gen !== sharedAudioGen) return;
    activeAudioCleanup = null;
    cleanup();
  };
}

function getVoicesCached(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const synth = window.speechSynthesis;
  const fresh = synth.getVoices?.() ?? [];
  if (fresh.length > 0) {
    cachedVoices = fresh;
  }
  if (!voicesListenerAttached && typeof synth.addEventListener === "function") {
    voicesListenerAttached = true;
    synth.addEventListener("voiceschanged", () => {
      const updated = synth.getVoices?.() ?? [];
      if (updated.length > 0) cachedVoices = updated;
    });
  }
  return cachedVoices.length > 0 ? cachedVoices : fresh;
}

export interface WebSpeechOptions {
  rate?: number;
  pitch?: number;
  interrupt?: boolean;
  onEnd?: () => void;
  onError?: () => void;
}

/**
 * Stops the browser voice and drops lines that wait to start. Always use this and not
 * speechSynthesis.cancel(), so the next line knows that it has to wait a moment.
 * It cancels only when Web Speech is actually active (or when a minimal mock does not
 * expose speaking/pending booleans) to avoid the iOS WebKit silent-speech bug
 * caused by calling cancel() immediately before speak().
 */
export function cancelWebSpeechIfActive() {
  const dropped = [...waitingLines];
  waitingLines.clear();
  for (const [timer, onError] of dropped) {
    clearTimeout(timer);
    // Browsers report a cancelled line as an error, so its reader does not wait for it.
    onError?.();
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  const hasState = typeof synth.speaking === "boolean" || typeof synth.pending === "boolean";
  if (hasState && !synth.speaking && !synth.pending) return;
  if (hasState) webSpeechReadyAt = performance.now() + WEB_SPEECH_PAUSE_MS;
  synth.cancel?.();
}

/** Whether the browser voice speaks or is about to. */
export function isWebSpeechBusy(): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  return waitingLines.size > 0 || window.speechSynthesis.speaking || window.speechSynthesis.pending;
}

/**
 * Speaks text via browser Web Speech API with iOS-safe voice caching,
 * conditional cancel-before-speak, and neutral pitch on iOS/iPadOS.
 * The line starts at once, or after a short pause when another line was just cancelled.
 */
export function speakWebSpeech(
  text: string,
  locale: Locale,
  opts: WebSpeechOptions = {}
): SpeechSynthesisUtterance | null {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    opts.onError?.();
    return null;
  }

  const synth = window.speechSynthesis;
  if (opts.interrupt !== false) {
    cancelWebSpeechIfActive();
  }

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = locale === "id" ? "id-ID" : "en-US";
  const voices = getVoicesCached().filter((v) =>
    v.lang.replace("_", "-").toLowerCase().startsWith(locale)
  );
  utter.voice =
    voices.find((v) => /natural|google|premium|enhanced/i.test(v.name)) ?? voices[0] ?? null;
  utter.rate = opts.rate ?? 0.96;
  utter.pitch = isIosDevice() ? 1.0 : (opts.pitch ?? 1.0);
  utter.onend = () => opts.onEnd?.();
  utter.onerror = () => opts.onError?.();
  const wait = webSpeechReadyAt - performance.now();
  if (wait <= 0 && waitingLines.size === 0) {
    synth.speak(utter);
    return utter;
  }
  const timer = setTimeout(() => {
    waitingLines.delete(timer);
    synth.speak(utter);
  }, Math.max(0, wait));
  waitingLines.set(timer, opts.onError);
  // Timers drop parts of a millisecond. This keeps lines that wait together in order.
  webSpeechReadyAt += 1;
  return utter;
}

/** Test-only helper to reset module state between unit tests. */
export function resetTtsAudioForTest() {
  stopSharedAudio();
  sharedAudioEl = null;
  sharedAudioUnlocked = false;
  sharedAudioGen = 0;
  activeAudioCleanup = null;
  sharedAudioCtx = null;
  ttsCapability = "unknown";
  capabilityInFlight = null;
  lastCapabilityFailureAt = 0;
  ttsUrlCache.clear();
  ttsInFlight.clear();
  cachedVoices = [];
  voicesListenerAttached = false;
  webSpeechReadyAt = 0;
  waitingLines.forEach((_, timer) => clearTimeout(timer));
  waitingLines.clear();
}

/** Test-only helper to force neural TTS capability state. */
export function setTtsCapabilityForTest(state: TtsCapabilityState) {
  ttsCapability = state;
  lastCapabilityFailureAt = 0;
}
