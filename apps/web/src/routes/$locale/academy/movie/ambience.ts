import { noise } from "./props";

/** Quiet sounds of a real place. They are never music. */
export type Ambience = "birds" | "river" | "airport" | "farm" | "crickets" | "harbor";

export const AMBIENCE_RATE = 22050;
const SECONDS = 12;
/** The end fades into the start, so the loop has no click. */
const FADE = 0.6;

const made: Partial<Record<Ambience, Float32Array<ArrayBuffer>>> = {};
/** One loop of a place, from -1 to 1. It is made once, because that takes a moment on a slow phone. */
export const ambienceSamples = (kind: Ambience) => (made[kind] ??= makeSamples(kind));

/** Makes the sound here, so there is no audio file to load. */
function makeSamples(kind: Ambience): Float32Array<ArrayBuffer> {
  const length = SECONDS * AMBIENCE_RATE;
  const fade = FADE * AMBIENCE_RATE;
  const raw = new Float32Array(length + fade);

  /** Hiss with the high part taken away. A small `soft` leaves only a deep rumble. */
  const hiss = (soft: number, volume: (second: number) => number) => {
    let low = 0;
    for (let i = 0; i < raw.length; i++) {
      low += soft * (Math.random() * 2 - 1 - low);
      raw[i]! += (low / Math.sqrt(soft)) * volume(i / AMBIENCE_RATE);
    }
  };
  /** A short note that slides from one pitch to another. */
  const slide = (at: number, seconds: number, from: number, to: number, volume: number) => {
    const start = Math.floor(at * AMBIENCE_RATE);
    const n = Math.floor(seconds * AMBIENCE_RATE);
    let phase = 0;
    for (let i = 0; i < n && start + i < raw.length; i++) {
      const k = i / n;
      phase += (2 * Math.PI * (from + (to - from) * k)) / AMBIENCE_RATE;
      raw[start + i]! += Math.sin(phase) * Math.sin(Math.PI * k) ** 2 * volume;
    }
  };

  if (kind === "birds") {
    hiss(0.08, (s) => 0.006 + 0.003 * Math.sin(s * 0.8));
    // Each bird calls a few times in a row. No two calls have the same pitch or rhythm.
    for (let call = 0; call < 15; call++) {
      const at = 0.3 + call * 0.76 + noise(call, 21) * 0.4;
      const pitch = 2300 + noise(call, 22) * 2200;
      const far = 0.25 + 0.75 * noise(call, 23);
      const gap = 0.1 + noise(call, 24) * 0.09;
      for (let i = 0; i < 2 + Math.floor(noise(call, 25) * 4); i++) {
        const low = pitch * (0.9 + noise(call * 9 + i, 26) * 0.2);
        const high = pitch * (1.1 + noise(call * 9 + i, 27) * 0.35);
        const up = noise(call, 28) < 0.6;
        slide(at + i * gap, gap * 0.8, up ? low : high, up ? high : low, 0.05 * far);
      }
    }
  } else if (kind === "river") {
    hiss(0.16, (s) => 0.03 + 0.008 * Math.sin(s * 1.3) * Math.sin(s * 0.47));
    for (let drop = 0; drop < 300; drop++) {
      const pitch = 350 + noise(drop, 31) ** 2 * 1100;
      slide(noise(drop, 32) * (SECONDS + FADE), 0.03 + noise(drop, 33) * 0.06, pitch, pitch * 1.5, 0.012 + 0.03 * noise(drop, 34) ** 2);
    }
  } else if (kind === "farm") {
    hiss(0.08, (s) => 0.006 + 0.002 * Math.sin(s * 0.9));
    // A hen's voice is rough, so each cluck has a few higher copies of itself.
    const cluck = (at: number, seconds: number, from: number, to: number, volume: number) => {
      for (let h = 1; h <= 4; h++) slide(at, seconds, from * h, to * h, volume / h);
    };
    for (let hen = 0; hen < 7; hen++) {
      const at = 0.3 + hen * 1.65 + noise(hen, 41) * 0.5;
      const pitch = 400 + noise(hen, 42) * 170;
      const far = 0.35 + 0.65 * noise(hen, 43);
      const gap = 0.17 + noise(hen, 44) * 0.09;
      const clucks = 3 + Math.floor(noise(hen, 45) * 3);
      for (let i = 0; i < clucks; i++) cluck(at + i * gap, 0.08, pitch * 1.25, pitch * 0.85, 0.05 * far);
      // Some hens end with a long, rising call.
      if (hen % 3 === 1) cluck(at + clucks * gap, 0.36, pitch * 1.2, pitch * 1.8, 0.055 * far);
    }
  } else if (kind === "crickets") {
    hiss(0.06, () => 0.003);
    // Three crickets, each with its own pitch and pace. A chirp is three short pulses.
    for (const [cricket, [pitch, volume, pace]] of [[4300, 0.036, 0.62], [3750, 0.02, 0.83], [4850, 0.012, 0.51]].entries()) {
      for (let i = 0; i * pace! < SECONDS; i++) {
        const at = 0.1 + i * pace! + noise(i, 51 + cricket) * 0.12;
        for (let pulse = 0; pulse < 3; pulse++) slide(at + pulse * 0.045, 0.036, pitch!, pitch! * 1.01, volume!);
      }
    }
  } else if (kind === "harbor") {
    // Two waves in every loop, and the slow engines of waiting cars.
    hiss(0.14, (s) => 0.008 + 0.02 * Math.sin((Math.PI * s) / 6) ** 4);
    hiss(0.03, (s) => 0.014 + 0.007 * Math.sin(2 * Math.PI * 12 * s));
    for (const [start, far] of [[2.2, 1], [8.3, 0.5]]) {
      for (let i = 0; i < 4; i++) {
        for (let h = 1; h <= 2; h++) slide(start! + i * 0.34, 0.26, 1250 * h, 880 * h, (0.028 * far!) / h);
      }
    }
  } else {
    hiss(0.05, () => 0.014);
    // One plane flies over in every loop.
    const near = (s: number) => Math.exp(-(((s - 6) / 2.2) ** 2));
    hiss(0.02, (s) => 0.045 * near(s));
    hiss(0.3, (s) => 0.012 * near(s));
  }

  const loop = raw.slice(0, length);
  for (let i = 0; i < fade; i++) loop[i] = raw[i]! * (i / fade) + raw[length + i]! * (1 - i / fade);
  return loop.map((v) => Math.max(-1, Math.min(1, v)));
}
