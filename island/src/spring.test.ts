import { describe, expect, it } from "vitest";
import { type SpringState, settled, step } from "./spring";

const FRAME = 1 / 60;

function simulate(from: SpringState, target: number, frames: number) {
  const values: number[] = [];
  let s = from;
  for (let i = 0; i < frames; i++) {
    s = step(s, target, FRAME);
    values.push(s.value);
  }
  return { state: s, values };
}

describe("spring", () => {
  it("settles on its target in well under a second", () => {
    const { state } = simulate({ value: 200, velocity: 0 }, 680, 40);
    expect(settled(state, 680)).toBe(true);
  });

  it("overshoots a little, but not much", () => {
    const { values } = simulate({ value: 200, velocity: 0 }, 680, 60);
    const peak = Math.max(...values);
    expect(peak).toBeGreaterThan(680);
    expect(peak - 680).toBeLessThan((680 - 200) * 0.05);
  });

  it("keeps its speed when the target changes halfway", () => {
    const { state: mid } = simulate({ value: 200, velocity: 0 }, 680, 6);
    expect(mid.velocity).toBeGreaterThan(0);
    const next = step(mid, 360, FRAME);
    // still moving forward for a moment instead of snapping back
    expect(next.value).toBeGreaterThan(mid.value);
  });

  it("stays stable after a long pause (a hidden window, a slow frame)", () => {
    const s = step({ value: 0, velocity: 0 }, 100, 5);
    expect(Number.isFinite(s.value)).toBe(true);
    expect(s.value).toBeLessThan(100 * 1.2);
  });

  it("does nothing for a zero or negative time step", () => {
    const s = { value: 3, velocity: 1 };
    expect(step(s, 10, 0)).toEqual(s);
    expect(step(s, 10, -1)).toEqual(s);
  });
});
