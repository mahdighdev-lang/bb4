import { describe, expect, it } from "vitest";
import { afterRing, defaultAlarm, isDue, nextRing, repeatLabel, ringsIn, snooze, toggleDay } from "./alarm";

const at = (d: number, h: number, m: number) => new Date(2026, 10, d, h, m).getTime(); // Nov 2026; the 4th is a Wednesday

describe("alarm", () => {
  it("rings at the next such time: today if still ahead, else tomorrow", () => {
    const a = { ...defaultAlarm(), on: true, hour: 7, minute: 30 };
    expect(nextRing(a, at(4, 6, 0))).toBe(at(4, 7, 30));
    expect(nextRing(a, at(4, 8, 0))).toBe(at(5, 7, 30));
    expect(nextRing({ ...a, on: false }, at(4, 6, 0))).toBeNull();
  });

  it("on chosen days only", () => {
    const weekends = { ...defaultAlarm(), on: true, hour: 9, minute: 0, days: [0, 6] };
    expect(new Date(nextRing(weekends, at(4, 10, 0))!).getDay()).toBe(6);
    expect(nextRing(weekends, at(4, 10, 0))).toBe(at(7, 9, 0));
  });

  it("is due once, when the clock passes the time", () => {
    const a = { ...defaultAlarm(), on: true, hour: 7, minute: 0 };
    expect(isDue(a, at(4, 6, 59), at(4, 7, 0))).toBe(true);
    expect(isDue(a, at(4, 7, 0), at(4, 7, 1))).toBe(false);
    expect(isDue(a, at(4, 6, 0), at(4, 6, 30))).toBe(false);
  });

  it("snoozes for 5 minutes; a one-off turns itself off after ringing, a repeating one stays on", () => {
    const a = { ...defaultAlarm(), on: true, hour: 7, minute: 0 };
    expect(nextRing(snooze(a, at(4, 7, 0)), at(4, 7, 1))).toBe(at(4, 7, 5));
    expect(afterRing(a).on).toBe(false);
    expect(afterRing({ ...a, days: [1] }).on).toBe(true);
  });

  it("says when and how often", () => {
    expect(ringsIn(30_000)).toBe("in less than a minute");
    expect(ringsIn(5 * 60_000)).toBe("in 5 min");
    expect(ringsIn((7 * 60 + 20) * 60_000)).toBe("in 7 h 20 min");
    expect(repeatLabel([])).toBe("Once");
    expect(repeatLabel([1, 2, 3, 4, 5])).toBe("Weekdays");
    expect(repeatLabel([6, 0])).toBe("Weekends");
    expect(repeatLabel([0, 3, 1])).toBe("Mon, Wed, Sun");
    expect(toggleDay(toggleDay(defaultAlarm(), 2), 2).days).toEqual([]);
  });
});
