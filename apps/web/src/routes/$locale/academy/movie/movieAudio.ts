import type { Locale } from "@planetlogi/i18n";
import { endSpeechTurn, takeSpeechTurn } from "../../../../components/speechTurn";
import {
  cancelWebSpeechIfActive,
  enablePlaybackAudioSession,
  getCachedTtsUrl,
  isNeuralTtsReady,
  isWebSpeechBusy,
  playAudioUrl,
  prefetchTts,
  speakWebSpeech,
  unlockSharedAudio,
} from "../../../../components/ttsAudio";
import { AMBIENCE_RATE, ambienceSamples, type Ambience } from "./ambience";
import { readingSeconds, type SfxKind } from "./timeline";

/** Narration, sound effects and quiet nature sounds for one movie. There is never music. Every method is safe without audio support. */
export class MovieAudio {
  private ctx: AudioContext | null = null;
  /** Every sound passes through here, so cutting it silences sounds that are already scheduled. */
  private out: GainNode | null = null;
  /** Lines of ours still in the speech queue. Lets us avoid cancelling other components' speech. */
  private pending = new Set<SpeechSynthesisUtterance>();
  private speechDeadline = 0;
  private clipCancel: (() => void) | null = null;
  private fetchGen = 0;
  private fetchActive = false;
  private pendingSay: { text: string; locale: Locale } | null = null;
  private readonly prefetchedUrls = new Set<string>();
  private readonly giveUpTurn = () => this.onTurnTaken();
  private onTurnTaken = () => this.hush();
  muted = false;

  /** `recordings` maps a narration line to its audio file. Other lines use neural TTS or the device voice. */
  constructor(private recordings: Readonly<Record<string, string>> = {}) {}

  /** Updates the active recording map (for example after lazy-loading a movie's locale manifest). */
  setRecordings(recordings: Readonly<Record<string, string>>) {
    this.recordings = recordings;
    // If a neural TTS fetch is in flight and the newly loaded manifest has a clip for that line,
    // cancel the pending fetch and switch straight to the recorded clip instead of dropping the line.
    if (this.fetchActive && this.pendingSay && recordings[this.pendingSay.text]) {
      const { text, locale } = this.pendingSay;
      this.fetchGen += 1;
      this.fetchActive = false;
      this.pendingSay = null;
      if (!this.muted) this.say(text, locale);
    }
  }

  /** Call from a tap or key press, because browsers block audio until then. */
  unlock() {
    enablePlaybackAudioSession();
    unlockSharedAudio();
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      try {
        this.ctx = new Ctx();
        this.connectOutput();
      } catch {
        this.ctx = null;
        return;
      }
    }
    const state = this.ctx.state as string | undefined;
    if (state === "suspended" || state === "interrupted") {
      void this.ctx.resume?.().catch(() => {});
      // Play a 1-sample silent buffer inside the tap gesture to wake WebKit's audio engine.
      if (this.out && typeof this.ctx.createBuffer === "function" && typeof this.ctx.createBufferSource === "function") {
        try {
          const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 22050);
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.connect(this.out);
          src.start(0);
        } catch {
          // Ignore unlock buffer failures.
        }
      }
    }
  }

  private connectOutput() {
    if (!this.ctx) return;
    this.out?.disconnect();
    this.out = this.ctx.createGain();
    this.out.connect(this.ctx.destination);
  }

  /** `react` runs when another reader on the page, such as the question player, starts to speak. */
  whenTurnTaken(react: () => void) {
    this.onTurnTaken = react;
  }

  /** Prefetches upcoming recorded clips (into browser cache) and, unless `recordedOnly`, neural TTS lines. */
  prefetch(texts: readonly string[], locale: Locale, options?: { recordedOnly?: boolean }) {
    for (const text of texts) {
      if (!text) continue;
      const recordedUrl = this.recordings[text];
      if (recordedUrl) {
        if (typeof fetch === "function" && !this.prefetchedUrls.has(recordedUrl)) {
          this.prefetchedUrls.add(recordedUrl);
          void fetch(recordedUrl, { mode: "no-cors" }).catch(() => {
            this.prefetchedUrls.delete(recordedUrl);
          });
        }
        continue;
      }
      if (!options?.recordedOnly && isNeuralTtsReady()) {
        void prefetchTts(text, locale);
      }
    }
  }

  get speaking(): boolean {
    if (performance.now() >= this.speechDeadline) return false;
    if (this.clipCancel !== null || this.fetchActive) return true;
    // Some phones drop a line, or never report its end. Then the synthesizer is idle, so do not wait for it.
    // The deadline covers a synthesizer that stays busy.
    return this.pending.size > 0 && isWebSpeechBusy();
  }

  say(text: string, locale: Locale, interrupt = true) {
    if (this.muted || typeof window === "undefined") return;
    unlockSharedAudio();
    takeSpeechTurn(this.giveUpTurn);
    const recording = this.recordings[text];
    if (recording) {
      this.hush();
      this.playRecording(recording, text, () => this.speakFallback(text, locale, true));
      return;
    }

    if (isNeuralTtsReady()) {
      if (interrupt) this.hush();
      const cached = getCachedTtsUrl(text, locale);
      if (cached) {
        this.playRecording(cached, text, () => this.speakFallback(text, locale, true));
        return;
      }
      const gen = ++this.fetchGen;
      this.fetchActive = true;
      this.pendingSay = { text, locale };
      this.speechDeadline = performance.now() + (readingSeconds(text) * 1.8 + 3.0) * 1000;
      void prefetchTts(text, locale).then((url) => {
        if (gen !== this.fetchGen || this.muted) return;
        this.fetchActive = false;
        this.pendingSay = null;
        if (url) {
          this.playRecording(url, text, () => this.speakFallback(text, locale, true));
        } else {
          this.speakFallback(text, locale, interrupt);
        }
      });
      return;
    }

    if (interrupt) this.hush();
    this.speakFallback(text, locale, interrupt);
  }

  private speakFallback(text: string, locale: Locale, interrupt = true) {
    if (this.muted || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    let line: SpeechSynthesisUtterance | null = null;
    const done = () => {
      if (line) this.pending.delete(line);
    };
    const from = Math.max(performance.now(), !interrupt && this.pending.size > 0 ? this.speechDeadline : 0);
    this.speechDeadline = from + (readingSeconds(text) * 1.8 + 1.5) * 1000;
    line = speakWebSpeech(text, locale, {
      rate: 0.96,
      pitch: 1.15,
      interrupt,
      onEnd: done,
      onError: done,
    });
    if (line) this.pending.add(line);
  }

  private playRecording(url: string, text: string, onFailure?: () => void) {
    this.speechDeadline = performance.now() + (readingSeconds(text) * 1.8 + 1.5) * 1000;
    let active = true;
    const done = (failed: boolean) => {
      if (!active) return;
      active = false;
      this.clipCancel = null;
      if (failed && !this.muted) onFailure?.();
    };
    const cancel = playAudioUrl(url, {
      onDuration: (sec) => {
        if (!active) return;
        this.speechDeadline = performance.now() + (sec + 0.6) * 1000;
      },
      onEnd: () => done(false),
      onError: () => done(true),
    });
    if (active) {
      this.clipCancel = () => {
        active = false;
        cancel();
      };
    }
  }

  hush() {
    this.fetchGen += 1;
    this.fetchActive = false;
    this.pendingSay = null;
    if (this.clipCancel) {
      const cancel = this.clipCancel;
      this.clipCancel = null;
      cancel();
    }
    if (this.pending.size === 0) return;
    this.pending.clear();
    cancelWebSpeechIfActive();
  }

  private tone(freq: number, at: number, len: number, vol: number, type: OscillatorType = "sine", to?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + len);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
    osc.connect(gain).connect(this.out!);
    osc.start(at);
    osc.stop(at + len + 0.02);
  }

  private noise(at: number, len: number, vol: number, from: number, to: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + len);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + len * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
    src.connect(filter).connect(gain).connect(this.out!);
    src.start(at);
  }

  /** `step` raises the pitch, so counting up can be heard. */
  sfx(kind: SfxKind, step = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    if (kind === "pop") this.tone(392 * 2 ** (step / 12), now, 0.14, 0.14, "triangle", 392 * 2 ** ((step + 5) / 12));
    else if (kind === "thud") this.tone(150, now, 0.18, 0.12, "sine", 55);
    else if (kind === "whoosh") this.noise(now, 0.5, 0.12, 400, 2200);
    else if (kind === "zip") this.tone(300, now, 0.28, 0.08, "sawtooth", 1300);
    else if (kind === "oops") {
      this.tone(330, now, 0.18, 0.1, "triangle", 262);
      this.tone(247, now + 0.18, 0.3, 0.1, "triangle", 196);
    } else if (kind === "idea") {
      [659.25, 880, 1318.5].forEach((f, i) => this.tone(f, now + i * 0.09, 0.3, 0.08));
    } else if (kind === "tada") {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, now + i * 0.1, 0.4, 0.1, "triangle"));
    } else {
      this.noise(now, 3, 0.35, 90, 500);
      this.tone(70, now, 2.6, 0.18, "sawtooth", 210);
    }
  }

  /** Plays the sounds of a place in a loop, until the returned function is called. Call `unlock` first. */
  startAmbience(kind: Ambience): () => void {
    const ctx = this.ctx;
    if (!ctx || !this.out || this.muted) return () => {};
    const samples = ambienceSamples(kind);
    const buffer = ctx.createBuffer(1, samples.length, AMBIENCE_RATE);
    buffer.getChannelData(0).set(samples);
    const loop = ctx.createBufferSource();
    const gain = ctx.createGain();
    loop.buffer = buffer;
    loop.loop = true;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 1);
    loop.connect(gain).connect(this.out);
    loop.start();
    return () => {
      loop.stop();
      gain.disconnect();
    };
  }

  /** Cuts narration, sound effects and nature sounds at once. Later sounds play normally. */
  silence() {
    this.hush();
    this.connectOutput();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.silence();
  }

  dispose() {
    this.hush();
    endSpeechTurn(this.giveUpTurn);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.out = null;
  }
}
