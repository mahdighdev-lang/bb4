import { describe, expect, it } from "vitest";
import { AWAY_MS, SLEEP_MS, type BrainInput, decide, isOut } from "./brain";
import { KEEP_AWAY, NOTCH_ZONE, arrived, avoid, bed, clamp, nextWaypoint, offscreen, step, tilt } from "./flight";

const input = (over: Partial<BrainInput> = {}): BrainInput => ({
  enabled: true, concealed: false, expanded: false, idleMs: 0, music: false, errand: null, party: false, demand: false, ...over,
});

describe("BB's brain", () => {
  it("stays home while you're there, goes for a fly when you're away, and sleeps after long", () => {
    expect(decide(input())).toBe("home");
    expect(decide(input({ idleMs: AWAY_MS - 1 }))).toBe("home");
    expect(decide(input({ idleMs: AWAY_MS }))).toBe("away");
    expect(decide(input({ idleMs: SLEEP_MS }))).toBe("sleep");
  });

  it("dances while music plays (and doesn't sleep through it)", () => {
    expect(decide(input({ idleMs: AWAY_MS, music: true }))).toBe("dance");
    expect(decide(input({ idleMs: SLEEP_MS * 2, music: true }))).toBe("dance");
    expect(decide(input({ music: true }))).toBe("home"); // you're there: it bobs in the notch
  });

  it("runs errands even while you work, but never over a full-screen app or when switched off", () => {
    expect(decide(input({ errand: "fetch" }))).toBe("fetch");
    expect(decide(input({ errand: "send", expanded: true }))).toBe("send");
    expect(decide(input({ errand: "fetch", concealed: true }))).toBe("home");
    expect(decide(input({ idleMs: SLEEP_MS, enabled: false }))).toBe("home");
    expect(decide(input({ idleMs: AWAY_MS, expanded: true }))).toBe("home");
    expect(isOut("home")).toBe(false);
    expect(isOut("skip")).toBe(true);
  });
});

describe("Dance, BB!", () => {
  it("dances on request even while you're there and the island is open, or asks for music", () => {
    expect(decide(input({ party: true, expanded: true }))).toBe("dance");
    expect(decide(input({ demand: true }))).toBe("demand");
    expect(decide(input({ party: true, errand: "fetch" }))).toBe("fetch"); // a file comes first
    expect(decide(input({ party: true, concealed: true }))).toBe("home");
  });
});

describe("BB's flight", () => {
  const area = { width: 1920, height: 1080 };

  it("flies to a target smoothly, within its top speed, and settles there", () => {
    let body = { pos: { x: 100, y: 500 }, vel: { x: 0, y: 0 } };
    const target = { x: 900, y: 300 };
    let fastest = 0;
    for (let i = 0; i < 60 * 12 && !arrived(body, target); i++) {
      body = step(body, target, 1 / 60);
      fastest = Math.max(fastest, Math.hypot(body.vel.x, body.vel.y));
    }
    expect(arrived(body, target)).toBe(true);
    expect(fastest).toBeLessThanOrEqual(220.001);
    expect(fastest).toBeGreaterThan(150); // it really flew, not crawled
  });

  it("leans into the flight, a little", () => {
    expect(tilt({ x: 200, y: 0 })).toBeGreaterThan(0);
    expect(tilt({ x: -9999, y: 0 })).toBe(-18);
  });

  it("picks somewhere new on the screen, below the notch and away from the pointer", () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 50; i++) {
      const from = { x: 960, y: 540 }, pointer = { x: 300, y: 300 };
      const p = nextWaypoint(area, from, pointer, random);
      expect(p.y).toBeGreaterThanOrEqual(NOTCH_ZONE);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(area.width);
      expect(Math.hypot(p.x - pointer.x, p.y - pointer.y)).toBeGreaterThanOrEqual(KEEP_AWAY * 1.5);
    }
  });

  it("moves aside from the pointer, staying on the screen", () => {
    const pos = { x: 500, y: 500 }, target = { x: 520, y: 500 };
    expect(avoid(target, pos, { x: 1500, y: 500 }, area)).toEqual(target); // far: no change
    const away = avoid(target, pos, { x: 560, y: 500 }, area);
    expect(away.x).toBeLessThan(pos.x); // pointer on its right: it goes left
    const edge = avoid(target, { x: 20, y: 500 }, { x: 60, y: 500 }, area);
    expect(edge.x).toBeGreaterThanOrEqual(32); // never off the screen
    expect(clamp({ x: -50, y: 5000 }, area)).toEqual({ x: 32, y: 1048 });
  });

  it("leaves by the nearest side for errands, and sleeps in the bottom-right corner", () => {
    expect(offscreen({ x: 300, y: 400 }, area).x).toBeLessThan(0);
    expect(offscreen({ x: 1700, y: 400 }, area).x).toBeGreaterThan(area.width);
    const b = bed(area);
    expect(b.x).toBeGreaterThan(area.width * 0.8);
    expect(b.y).toBeGreaterThan(area.height * 0.8);
  });
});

describe("the beat BB dances to", () => {
  // a kick drum every `gap` ms on top of some bass, sampled 40 times a second
  const song = (gap: number, seconds: number, level = 0.8, skip = (_n: number) => false) => {
    const out: { t: number; v: number }[] = [];
    for (let t = 0; t < seconds * 1000; t += 25) {
      const n = Math.floor(t / gap), since = t - n * gap;
      const kick = !skip(n) && since < 75 ? level : 0.25 + 0.05 * Math.sin(t / 37);
      out.push({ t, v: kick });
    }
    return out;
  };

  it("finds the beats and learns the tempo", async () => {
    const { BeatTracker } = await import("./beat");
    const tracker = new BeatTracker();
    const beats = song(500, 10).map(s => tracker.feed(s.v, s.t)).filter(b => b && !b.predicted);
    expect(beats.length).toBeGreaterThanOrEqual(18); // 20 kicks in 10 s
    expect(beats.length).toBeLessThanOrEqual(21);
    expect(tracker.interval).toBeGreaterThan(470);
    expect(tracker.interval).toBeLessThan(530);
  });

  it("works for quiet songs too, and other tempos", async () => {
    const { BeatTracker } = await import("./beat");
    const tracker = new BeatTracker();
    const beats = song(400, 10, 0.45).map(s => tracker.feed(s.v, s.t)).filter(b => b && !b.predicted);
    expect(beats.length).toBeGreaterThanOrEqual(20);
    expect(Math.abs(tracker.interval - 400)).toBeLessThan(40);
  });

  it("keeps the groove through a missed kick, and stays still in a steady hum", async () => {
    const { BeatTracker } = await import("./beat");
    const tracker = new BeatTracker();
    const all = song(500, 8, 0.8, n => n === 10).map(s => tracker.feed(s.v, s.t)).filter(Boolean);
    expect(all.some(b => b!.predicted)).toBe(true);
    const hum = new BeatTracker();
    const still = Array.from({ length: 200 }, (_, i) => hum.feed(0.5, i * 25)).filter(Boolean);
    expect(still.length).toBeLessThanOrEqual(1);
  });
});
