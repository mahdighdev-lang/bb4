import { describe, expect, it } from "vitest";
import { LOOK_X, LOOK_Y, type MoodInput, SLEEP_AFTER_MS, decideMood, isShaking, lookAt, nextBlink } from "./mood";

const T = 1_000_000;
const base: MoodInput = { now: T, mode: "rest", lastMoveAt: T - 1000, pokes: [] };

describe("moods", () => {
  it("is calm by default and happy when you hover", () => {
    expect(decideMood(base)).toBe("neutral");
    expect(decideMood({ ...base, mode: "peek" })).toBe("happy");
  });

  it("dozes off when the mouse hasn't moved for a while, only on the resting pill", () => {
    const idle = { ...base, lastMoveAt: T - SLEEP_AFTER_MS - 1 };
    expect(decideMood(idle)).toBe("sleepy");
    expect(decideMood({ ...idle, mode: "expanded" })).toBe("neutral");
  });

  it("is startled by one poke and angry after several quick ones", () => {
    expect(decideMood({ ...base, pokes: [T - 100] })).toBe("surprised");
    expect(decideMood({ ...base, pokes: [T - 2000] })).toBe("neutral");
    expect(decideMood({ ...base, pokes: [T - 900, T - 600, T - 300, T - 50] })).toBe("angry");
    // calms down once the pokes are old
    expect(decideMood({ ...base, now: T + 4000, pokes: [T - 900, T - 600, T - 300, T - 50] })).toBe("neutral");
  });

  it("shows a chosen mood until its time is up, but anger wins", () => {
    const override = { mood: "love" as const, until: T + 500 };
    expect(decideMood({ ...base, override })).toBe("love");
    expect(decideMood({ ...base, override, now: T + 600 })).toBe("neutral");
    expect(decideMood({ ...base, override, pokes: [T - 40, T - 30, T - 20, T - 10] })).toBe("angry");
  });
});

describe("busy and dizzy", () => {
  it("stays awake while something plays, even without input", () => {
    const idle = { ...base, lastMoveAt: T - SLEEP_AFTER_MS - 1 };
    expect(decideMood({ ...idle, watching: true })).toBe("neutral");
    expect(decideMood(idle)).toBe("sleepy");
  });

  const shake = (swing: number, turns: number, stepMs: number) => {
    const samples = [];
    let x = 500, t = T - turns * stepMs * 4;
    for (let i = 0; i <= turns; i++) {
      const dir = i % 2 ? -1 : 1;
      for (let k = 0; k < 4; k++) {
        x += (dir * swing) / 4;
        t += stepMs;
        samples.push({ x, t });
      }
    }
    return samples;
  };

  it("knows a fast left-right shake", () => {
    expect(isShaking(shake(300, 7, 40), T)).toBe(true);
  });

  it("ignores small wiggles, a few quick swings, slow back-and-forth and ordinary moves", () => {
    expect(isShaking(shake(120, 8, 40), T)).toBe(false);  // too small
    expect(isShaking(shake(300, 4, 40), T)).toBe(false);  // only a few swings
    expect(isShaking(shake(300, 7, 200), T)).toBe(false); // too slow: most of it is older than the window
    expect(isShaking([{ x: 0, t: T - 300 }, { x: 900, t: T - 100 }], T)).toBe(false); // one long move
  });
});

describe("blinking", () => {
  it("waits between about 2 and 6.5 seconds, sometimes blinking twice", () => {
    expect(nextBlink(() => 0)).toEqual({ delay: 2200, double: true });
    const late = nextBlink(() => 0.999);
    expect(late.delay).toBeLessThan(6500);
    expect(late.double).toBe(false);
  });
});

describe("looking", () => {
  it("looks towards the cursor, never further than its limits", () => {
    const eye = { x: 360, y: 18 };
    const right = lookAt(eye, { x: 1500, y: 18 });
    expect(right.x).toBeGreaterThan(LOOK_X * 0.95);
    expect(right.y).toBeCloseTo(0);
    const downLeft = lookAt(eye, { x: -3000, y: 2000 });
    expect(downLeft.x).toBeGreaterThanOrEqual(-LOOK_X);
    expect(downLeft.x).toBeLessThan(0);
    expect(downLeft.y).toBeLessThanOrEqual(LOOK_Y);
    expect(downLeft.y).toBeGreaterThan(0);
    expect(lookAt(eye, eye)).toEqual({ x: 0, y: 0 });
  });
});
