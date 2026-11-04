import { afterEach, describe, expect, it, vi } from "vitest";
import { START, STEP_MS, TURN_MS, hueAt, startHueDrift } from "./hue";

describe("hue drift", () => {
  afterEach(() => vi.useRealTimers());

  it("turns once a minute from where it always started", () => {
    expect(hueAt(0)).toBe(START);
    expect(hueAt(TURN_MS / 2)).toBe(START + 180);
    expect(hueAt(TURN_MS)).toBe(START);
    expect(hueAt(TURN_MS / 4) - hueAt(TURN_MS / 4 - STEP_MS)).toBeCloseTo(1.5, 1); // small steps
  });

  it("sets --hue on the page 4 times a second, and stops", () => {
    vi.useFakeTimers();
    const root = document.createElement("div");
    const stop = startHueDrift(root);
    const first = root.style.getPropertyValue("--hue");
    expect(Number(first)).toBeGreaterThanOrEqual(START);
    vi.advanceTimersByTime(STEP_MS * 4); // a second
    expect(root.style.getPropertyValue("--hue")).not.toBe(first);
    stop();
    const last = root.style.getPropertyValue("--hue");
    vi.advanceTimersByTime(STEP_MS * 8);
    expect(root.style.getPropertyValue("--hue")).toBe(last);
  });
});
