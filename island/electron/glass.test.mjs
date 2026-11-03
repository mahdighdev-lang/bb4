import { describe, expect, it } from "vitest";
import glass from "./glass.cjs";

const { cropFor } = glass;
const display = { width: 1920, height: 1080 };
const islandWindow = { x: 600, y: 0, width: 720, height: 420 };

describe("wallpaper behind the island", () => {
  it("fill: an image the screen's shape maps one to one after scaling", () => {
    expect(cropFor({ width: 3840, height: 2160 }, display, islandWindow, 10)).toEqual({ x: 1200, y: 0, width: 1440, height: 840 });
  });

  it("fill: a wider image is cut at the sides, centred", () => {
    // 3000x1080 scaled 1:1, 540 px cut off each side
    expect(cropFor({ width: 3000, height: 1080 }, display, islandWindow, 10)).toEqual({ x: 1140, y: 0, width: 720, height: 420 });
  });

  it("stretch: each direction scaled on its own", () => {
    expect(cropFor({ width: 960, height: 1080 }, display, islandWindow, 2)).toEqual({ x: 300, y: 0, width: 360, height: 420 });
  });

  it("never reaches outside the image", () => {
    const c = cropFor({ width: 800, height: 300 }, display, { x: 0, y: 0, width: 1920, height: 1080 }, 6);
    expect(c.x + c.width).toBeLessThanOrEqual(800);
    expect(c.y + c.height).toBeLessThanOrEqual(300);
  });
});
