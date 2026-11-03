import { describe, expect, it } from "vitest";
import { MINUTE, clock, doneAt, idle, pause, remaining, reset, setDuration, share, start, tick } from "./focus";

const T = 1_800_000_000_000;

describe("focus timer", () => {
  it("counts down from what was set, and is done at the end", () => {
    const f = start(idle(25 * MINUTE), T);
    expect(remaining(f, T + 60_000)).toBe(24 * MINUTE);
    expect(share(f, T + 12.5 * MINUTE)).toBe(0.5);
    expect(tick(f, T + 24 * MINUTE)).toBe(f);
    expect(tick(f, T + 25 * MINUTE).phase).toBe("done");
  });

  it("pauses and resumes where it was", () => {
    const paused = pause(start(idle(10 * MINUTE), T), T + 3 * MINUTE);
    expect(paused.phase).toBe("paused");
    expect(remaining(paused, T + 60 * MINUTE)).toBe(7 * MINUTE); // time stands still
    const resumed = start(paused, T + 60 * MINUTE);
    expect(remaining(resumed, T + 61 * MINUTE)).toBe(6 * MINUTE);
  });

  it("resets to what was set", () => {
    const f = reset(pause(start(idle(15 * MINUTE), T), T + MINUTE));
    expect(f).toEqual(idle(15 * MINUTE));
  });

  it("is set in whole minutes, between 1 minute and 9:59, and not while running", () => {
    expect(setDuration(idle(), 90 * 1000).durationMs).toBe(2 * MINUTE);
    expect(setDuration(idle(), 0).durationMs).toBe(MINUTE);
    expect(setDuration(idle(), 99 * 60 * MINUTE).durationMs).toBe(599 * MINUTE);
    const running = start(idle(), T);
    expect(setDuration(running, 5 * MINUTE)).toBe(running);
  });

  it("knows when it will be done", () => {
    expect(doneAt(idle(25 * MINUTE), T).getTime()).toBe(T + 25 * MINUTE);
    expect(doneAt(start(idle(25 * MINUTE), T), T + 10 * MINUTE).getTime()).toBe(T + 25 * MINUTE);
  });

  it("shows time like a clock", () => {
    expect(clock(25 * MINUTE)).toBe("25:00");
    expect(clock(59_001)).toBe("1:00");
    expect(clock(65 * MINUTE)).toBe("1:05:00");
  });
});
