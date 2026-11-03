import { describe, expect, it } from "vitest";
import glass from "./glass.cjs";

const { outline } = glass;

describe("glass outline", () => {
  it("is the body plus two ears, centred in the window", () => {
    const o = outline({ width: 200, height: 34, radius: 17, y: 0, opacity: 1 }, 720, 1);
    expect(o.body).toEqual({ x1: 260, y1: 0, x2: 460, y2: 34, r: 17 });
    expect(o.ears[0]).toMatchObject({ x1: 246, x2: 260, y1: 0, y2: 14 });
    expect(o.ears[1]).toMatchObject({ x1: 460, x2: 474 });
  });

  it("is in real pixels on a scaled display", () => {
    const o = outline({ width: 200, height: 34, radius: 17, y: 0, opacity: 1 }, 720, 1.5);
    expect(o.body).toEqual({ x1: 390, y1: 0, x2: 690, y2: 51, r: 26 });
  });

  it("slides up with the island and is gone once hidden", () => {
    expect(outline({ width: 150, height: 30, radius: 15, y: -10, opacity: 0.5 }, 720, 1).body.y1).toBe(-10);
    expect(outline({ width: 130, height: 26, radius: 13, y: -40, opacity: 0 }, 720, 1)).toBeNull();
  });

  it("never rounds more than the shape allows", () => {
    expect(outline({ width: 20, height: 10, radius: 40, y: 0, opacity: 1 }, 720, 1).body.r).toBe(10);
  });
});
