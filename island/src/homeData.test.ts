import { describe, expect, it } from "vitest";
import { dayLabel, percent, timeLabel } from "./homeData";

describe("home labels", () => {
  const now = new Date(2026, 10, 4, 10, 0); // Wed 4 Nov

  it("names the day of an event", () => {
    expect(dayLabel(new Date(2026, 10, 4, 18, 0), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 10, 5, 9, 0), now)).toBe("Tomorrow");
    expect(dayLabel(new Date(2026, 10, 7, 9, 0), now)).toBe(new Date(2026, 10, 7).toLocaleDateString([], { weekday: "long" }));
    expect(dayLabel(new Date(2026, 10, 3, 23, 0), now)).toBe("Today"); // started yesterday, still on
  });

  it("gives all-day events no time", () => {
    expect(timeLabel({ title: "x", start: "2026-11-06T00:00:00+01:00", end: null, all_day: true, location: "" })).toBe("All day");
  });

  it("shows unknown numbers as a dash", () => {
    expect(percent(0.234)).toBe("23%");
    expect(percent(null)).toBe("–");
  });
});
