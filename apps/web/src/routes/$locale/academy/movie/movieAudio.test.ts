// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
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
    audio.startMusic();
    audio.sfx("launch");
    expect(audible()).toBeGreaterThan(2);

    stop(audio);
    expect(audible()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(audible()).toBe(0);

    resume(audio);
    audio.sfx("pop");
    expect(audible()).toBe(1);
    audio.startMusic();
    expect(audible()).toBeGreaterThan(1);
    audio.dispose();
  });

  it("lets the last sound ring out when the movie ends by itself", () => {
    const audio = new MovieAudio();
    audio.unlock();
    audio.sfx("pop");
    audio.stopMusic();
    expect(audible()).toBe(1);
    audio.dispose();
  });
});
