import { describe, expect, it } from "vitest";
import { gentle, mainColor } from "./tint";

const pixels = (...colors: [number, number, number, number][]) => colors.flatMap(c => c);

describe("main colour", () => {
  it("picks the colour that stands out, not the grey average", () => {
    const black = [10, 10, 12, 255] as [number, number, number, number];
    const red = [200, 30, 40, 255] as [number, number, number, number];
    const c = mainColor(pixels(black, black, black, black, black, black, red))!;
    expect(c.r).toBeGreaterThan(150);
    expect(c.g).toBeLessThan(60);
  });

  it("has nothing to say about an all-grey image", () => {
    expect(mainColor(pixels([128, 128, 128, 255], [40, 40, 40, 255]))).toBeNull();
    expect(mainColor(pixels([0, 0, 0, 255], [255, 255, 255, 255]))).toBeNull();
    expect(mainColor(pixels([200, 0, 0, 0]))).toBeNull(); // see-through
  });

  it("keeps colours readable behind white text", () => {
    expect(gentle({ r: 255, g: 240, b: 10 }).r).toBeLessThanOrEqual(190);
    expect(Math.max(...Object.values(gentle({ r: 20, g: 5, b: 30 })))).toBe(70);
  });
});
