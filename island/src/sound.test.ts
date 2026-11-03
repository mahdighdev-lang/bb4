import { describe, expect, it } from "vitest";
import { type Chirp, SOUNDS, chatter, play, setSoundSettings, soundForTransition, soundSettings } from "./sound";

const length = (chirps: Chirp[]) => Math.max(...chirps.map(c => c.at + c.dur));

// a fixed sequence of "random" numbers, so chatter is the same every run
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

describe("sounds", () => {
  it("stay in a pleasant range and are short", () => {
    for (const [name, chirps] of Object.entries(SOUNDS) as [string, Chirp[]][]) {
      for (const c of chirps) {
        expect(c.from, name).toBeGreaterThanOrEqual(100);
        expect(c.to, name).toBeLessThanOrEqual(3000);
        expect(c.gain ?? 0.16, name).toBeLessThanOrEqual(0.2);
      }
      expect(length(chirps), name).toBeLessThan(0.7);
    }
  });

  it("hover sounds are tiny", () => {
    expect(length(SOUNDS.open)).toBeLessThanOrEqual(0.08);
    expect(length(SOUNDS.close)).toBeLessThanOrEqual(0.08);
    expect(SOUNDS.open[0].to).toBeGreaterThan(SOUNDS.open[0].from); // opening goes up
    expect(SOUNDS.close[0].to).toBeLessThan(SOUNDS.close[0].from);  // closing goes down
  });

  it("the 'work done' chatter is a quick run of chirps that ends rising", () => {
    for (let seed = 1; seed < 30; seed++) {
      const chirps = chatter(seeded(seed));
      expect(chirps.length).toBeGreaterThanOrEqual(5);
      expect(chirps.length).toBeLessThanOrEqual(7);
      expect(length(chirps)).toBeLessThan(1.1);
      const last = chirps[chirps.length - 1];
      expect(last.to).toBeGreaterThan(last.from);
      for (let i = 1; i < chirps.length; i++) expect(chirps[i].at).toBeGreaterThan(chirps[i - 1].at + chirps[i - 1].dur);
    }
  });

  it("each change of shape has its sound", () => {
    expect(soundForTransition("rest", "peek")).toBe("open");
    expect(soundForTransition("peek", "rest")).toBe("close");
    expect(soundForTransition("peek", "expanded")).toBe("expand");
    expect(soundForTransition("expanded", "rest")).toBe("collapse");
    expect(soundForTransition("expanded", "hidden")).toBe("hide");
    expect(soundForTransition("hidden", "peek")).toBe("reveal");
    expect(soundForTransition("rest", "rest")).toBeNull();
  });

  it("remembers on/off and volume, and keeps the volume between 0 and 1", () => {
    setSoundSettings({ on: false, volume: 3 });
    expect(soundSettings()).toEqual({ on: false, volume: 1 });
    expect(JSON.parse(localStorage.getItem("bb4-island-sound")!)).toEqual({ on: false, volume: 1 });
    setSoundSettings({ on: true, volume: 0.6 });
  });

  it("is silent without a sound card (tests) instead of failing", () => {
    expect(() => play("done")).not.toThrow();
  });
});
