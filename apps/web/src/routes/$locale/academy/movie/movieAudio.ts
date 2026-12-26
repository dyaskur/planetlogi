import type { Locale } from "@planetlogi/i18n";
import { endSpeechTurn, takeSpeechTurn } from "../../../../components/speechTurn";
import {
  enablePlaybackAudioSession,
  getCachedTtsUrl,
  isNeuralTtsReady,
  playAudioUrl,
  prefetchTts,
  speakWebSpeech,
  unlockSharedAudio,
} from "../../../../components/ttsAudio";
import { readingSeconds, type SfxKind } from "./timeline";

const CHORDS = [
  [261.63, 329.63, 392.0, 523.25],
  [220.0, 261.63, 329.63, 440.0],
  [174.61, 261.63, 349.23, 440.0],
  [196.0, 246.94, 392.0, 493.88],
];
const BEAT_SEC = 0.42;

/** Narration, music and sound effects for one movie. Every method is safe without audio support. */
export class MovieAudio {
  private ctx: AudioContext | null = null;
  /** Every sound passes through here, so cutting it silences sounds that are already scheduled. */
  private out: GainNode | null = null;
  private music: GainNode | null = null;
  private musicTimer: number | null = null;
  private nextBeat = 0;
  private beat = 0;
  /** Lines of ours still in the speech queue. Lets us avoid cancelling other components' speech. */
  private pending = new Set<SpeechSynthesisUtterance>();
  private speechDeadline = 0;
  private clipCancel: (() => void) | null = null;
  private fetchGen = 0;
  private fetchActive = false;
  private readonly giveUpTurn = () => this.onTurnTaken();
  private onTurnTaken = () => this.hush();
  muted = false;

  /** `recordings` maps a narration line to its audio file. Other lines use neural TTS or the device voice. */
  constructor(private readonly recordings: Readonly<Record<string, string>> = {}) {}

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
    this.music = this.ctx.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.out);
  }

  /** `react` runs when another reader on the page, such as the question player, starts to speak. */
  whenTurnTaken(react: () => void) {
    this.onTurnTaken = react;
  }

  /** Prefetches upcoming narration lines from neural TTS so playback starts without gaps. */
  prefetch(texts: readonly string[], locale: Locale) {
    if (!isNeuralTtsReady()) return;
    for (const text of texts) {
      if (!text || this.recordings[text]) continue;
      void prefetchTts(text, locale);
    }
  }

  get speaking(): boolean {
    if (performance.now() >= this.speechDeadline) return false;
    if (this.clipCancel !== null || this.fetchActive) return true;
    // Some phones drop a line, or never report its end. Then the synthesizer is idle, so do not wait for it.
    // The deadline covers a synthesizer that stays busy.
    return (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      this.pending.size > 0 &&
      (window.speechSynthesis.speaking || window.speechSynthesis.pending)
    );
  }

  say(text: string, locale: Locale, interrupt = true) {
    if (this.muted || typeof window === "undefined") return;
    unlockSharedAudio();
    takeSpeechTurn(this.giveUpTurn);
    const recording = this.recordings[text];
    if (recording) {
      this.hush();
      this.playRecording(recording, text);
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
      this.speechDeadline = performance.now() + (readingSeconds(text) * 1.8 + 3.0) * 1000;
      this.duck(true);
      void prefetchTts(text, locale).then((url) => {
        if (gen !== this.fetchGen || this.muted) return;
        this.fetchActive = false;
        if (url) {
          this.playRecording(url, text, () => this.speakFallback(text, locale, true));
        } else {
          this.duck(false);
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
      this.duck(this.pending.size > 0);
    };
    const from = Math.max(performance.now(), !interrupt && this.pending.size > 0 ? this.speechDeadline : 0);
    this.speechDeadline = from + (readingSeconds(text) * 1.8 + 1.5) * 1000;
    this.duck(true);
    line = speakWebSpeech(text, locale, {
      rate: 0.96,
      pitch: 1.15,
      interrupt,
      onEnd: done,
      onError: done,
    });
    if (line) {
      this.pending.add(line);
    } else {
      this.duck(this.pending.size > 0);
    }
  }

  private playRecording(url: string, text: string, onFailure?: () => void) {
    this.speechDeadline = performance.now() + (readingSeconds(text) * 1.8 + 1.5) * 1000;
    this.duck(true);
    let active = true;
    const done = (failed: boolean) => {
      if (!active) return;
      active = false;
      this.clipCancel = null;
      this.duck(false);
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
      this.clipCancel = cancel;
    }
  }

  hush() {
    this.fetchGen += 1;
    this.fetchActive = false;
    if (this.clipCancel) {
      const cancel = this.clipCancel;
      this.clipCancel = null;
      cancel();
      this.duck(false);
    }
    if (this.pending.size === 0) return;
    this.pending.clear();
    this.duck(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  private duck(down: boolean) {
    if (!this.ctx || !this.music) return;
    this.music.gain.setTargetAtTime(down ? 0.22 : 0.5, this.ctx.currentTime, 0.15);
  }

  private tone(freq: number, at: number, len: number, vol: number, type: OscillatorType = "sine", to?: number, out?: AudioNode) {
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
    osc.connect(gain).connect(out ?? this.out!);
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

  startMusic() {
    const ctx = this.ctx;
    if (!ctx || this.muted || this.musicTimer !== null) return;
    void ctx.resume?.().catch(() => {});
    this.nextBeat = ctx.currentTime + 0.1;
    const schedule = () => {
      while (this.nextBeat < ctx.currentTime + 0.6) {
        const chord = CHORDS[Math.floor(this.beat / 8) % CHORDS.length]!;
        const note = chord[[0, 2, 1, 3, 2, 1, 3, 2][this.beat % 8]!]!;
        this.tone(note, this.nextBeat, 0.6, 0.05, "triangle", undefined, this.music!);
        if (this.beat % 8 === 0) this.tone(chord[0]! / 2, this.nextBeat, 2.6, 0.07, "sine", undefined, this.music!);
        this.nextBeat += BEAT_SEC;
        this.beat += 1;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 200);
  }

  stopMusic() {
    if (this.musicTimer === null) return;
    window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  /** Cuts narration, music and sound effects at once. Later sounds play normally. */
  silence() {
    this.hush();
    this.stopMusic();
    this.connectOutput();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.silence();
  }

  dispose() {
    this.hush();
    this.stopMusic();
    endSpeechTurn(this.giveUpTurn);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.out = null;
    this.music = null;
  }
}
