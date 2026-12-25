import type { Locale } from "@planetlogi/i18n";
import { pickText, type LocalizedText } from "../conceptWalkthroughs";

export type SfxKind = "pop" | "thud" | "whoosh" | "tada" | "oops" | "idea" | "zip" | "launch";

export type MovieCue = {
  id: string;
  /** Narration, also shown as the subtitle. */
  say: LocalizedText;
  /** Spoken at exact moments instead of reading `say` in one go. */
  words?: { at: number; say: LocalizedText }[];
  sfx?: { at: number; kind: SfxKind; step?: number }[];
  /** Shortest time the animation needs, in seconds. */
  min?: number;
  /** The movie waits here until the learner finishes the challenge. */
  turn?: boolean;
};

export type TimedCue = MovieCue & { start: number; end: number };
export type Timeline = { cues: TimedCue[]; duration: number };

const HOLD_GAP = 0.001;

/** Seconds a young reader needs for a subtitle, also close to the narration length. */
export function readingSeconds(text: string): number {
  return 0.9 + text.length / 14;
}

export function buildTimeline(cues: MovieCue[], locale: Locale): Timeline {
  let clock = 0;
  const timed = cues.map((cue) => {
    const start = clock;
    clock += Math.max(cue.min ?? 0, readingSeconds(pickText(cue.say, locale)));
    return { ...cue, start, end: clock };
  });
  return { cues: timed, duration: clock };
}

export function cueIndexAt(timeline: Timeline, t: number): number {
  const next = timeline.cues.findIndex((cue) => cue.start > t);
  return next === -1 ? timeline.cues.length - 1 : Math.max(0, next - 1);
}

/** Moves the clock forward, but never past the current cue while `hold` is true. */
export function advance(timeline: Timeline, t: number, dt: number, hold: boolean): number {
  const cue = timeline.cues[cueIndexAt(timeline, t)]!;
  const next = t + dt;
  if (next < cue.end) return next;
  return hold ? Math.max(t, cue.end - HOLD_GAP) : Math.min(next, timeline.duration);
}

/** Learners can jump anywhere they have already unlocked, up to the next open challenge. */
export function seekLimit(timeline: Timeline, unlocked: ReadonlySet<string>): number {
  const open = timeline.cues.find((cue) => cue.turn && !unlocked.has(cue.id));
  return open ? open.start : timeline.duration;
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** 0 → 1 while `e` runs from `from` to `from + duration`. */
export const ramp = (e: number, from: number, duration: number) => clamp01((e - from) / duration);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const easeOut = (k: number) => 1 - (1 - k) ** 3;
export const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
/** Overshoots a little, so things appear with a bounce. */
export const backOut = (k: number) => (k <= 0 ? 0 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2);
export const bounce = (k: number) => {
  if (k < 0.64) return (k / 0.64) ** 2;
  if (k < 0.86) return 1 - 0.16 * (1 - ((k - 0.75) / 0.11) ** 2);
  return 1 - 0.04 * (1 - ((k - 0.93) / 0.07) ** 2);
};
