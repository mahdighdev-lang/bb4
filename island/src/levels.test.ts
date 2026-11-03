import { describe, expect, it } from "vitest";
import { BANDS, PLAYING_AFTER, SILENT_AFTER, bandLevels, isPlaying, newMeter, stepMeter } from "./levels";

const RATE = 48000;
const BINS = 1024;
const binOf = (hz: number) => Math.round(hz / (RATE / 2 / BINS));

/** A spectrum that is silent except for a loud tone at `hz`. */
function tone(hz: number, db = -20): Float32Array {
  const s = new Float32Array(BINS).fill(-Infinity);
  for (let i = binOf(hz) - 1; i <= binOf(hz) + 1; i++) s[i] = db;
  return s;
}

describe("bands", () => {
  it("puts a bass note in the first bar and a hi-hat in the last", () => {
    const bass = bandLevels(tone(60), RATE);
    expect(bass[0]).toBeGreaterThan(0.3);
    expect(Math.max(...bass.slice(1))).toBe(0);

    const hat = bandLevels(tone(8000), RATE);
    expect(hat[BANDS - 1]).toBeGreaterThan(0.1);
    expect(Math.max(...hat.slice(0, BANDS - 1))).toBe(0);
  });

  it("is zero in silence and never above 1", () => {
    expect([...bandLevels(new Float32Array(BINS).fill(-Infinity), RATE)]).toEqual(new Array(BANDS).fill(0));
    const loud = bandLevels(new Float32Array(BINS).fill(10), RATE);
    expect(Math.max(...loud)).toBeLessThanOrEqual(1);
  });
});

describe("meter", () => {
  const frames = (meter: ReturnType<typeof newMeter>, raw: number[], seconds: number, ownSound = false) => {
    const levels = Float32Array.from(raw);
    for (let t = 0; t < seconds; t += 1 / 60) stepMeter(meter, levels, 1 / 60, ownSound);
  };

  it("rises fast and falls slowly", () => {
    const m = newMeter();
    frames(m, [0.8, 0, 0, 0, 0, 0], 0.1);
    expect(m.shown[0]).toBeGreaterThan(0.85);
    frames(m, [0, 0, 0, 0, 0, 0], 0.1);
    expect(m.shown[0]).toBeGreaterThan(0.4); // still on its way down
  });

  it("fills the bars for a quiet song too", () => {
    const m = newMeter();
    frames(m, [0.35, 0.3, 0.2, 0.1, 0.05, 0.02], 2);
    expect(m.shown[0]).toBeGreaterThan(0.9);
  });

  it("knows when the music stopped", () => {
    const m = newMeter();
    frames(m, [0.5, 0.4, 0.3, 0.2, 0.1, 0.1], 1);
    expect(isPlaying(m)).toBe(true);
    frames(m, [0, 0, 0, 0, 0, 0], SILENT_AFTER + 0.1);
    expect(isPlaying(m)).toBe(false);
    frames(m, [0.5, 0, 0, 0, 0, 0], PLAYING_AFTER + 0.05);
    expect(isPlaying(m)).toBe(true);
  });

  it("doesn't count a click or a notification as music", () => {
    const m = newMeter();
    frames(m, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1], 0.3);
    expect(isPlaying(m)).toBe(false);
    frames(m, [0, 0, 0, 0, 0, 0], 0.5);
    frames(m, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1], 0.4);
    expect(isPlaying(m)).toBe(false); // starts counting again after silence
  });

  it("doesn't count the island's own sounds as music, but the bars still move", () => {
    const m = newMeter();
    frames(m, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1], 2, true);
    expect(isPlaying(m)).toBe(false);
    expect(m.shown[0]).toBeGreaterThan(0.5);
    // music that was already playing keeps playing through a chirp
    frames(m, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1], 1);
    expect(isPlaying(m)).toBe(true);
    frames(m, [0.6, 0.5, 0.4, 0.3, 0.2, 0.1], 0.5, true);
    expect(isPlaying(m)).toBe(true);
  });
});
