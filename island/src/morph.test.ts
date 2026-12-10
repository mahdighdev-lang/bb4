import { describe, expect, it } from "vitest";
import { EAR, NOTCH_MARGIN, SHAPES, notchPath, shapeFor, withNotch } from "./morph";

/** The points a path passes through (the end of every command). */
function points(d: string): [number, number][] {
  const numbers = (cmd: string) => cmd.trim().split(/\s+/).slice(1).map(Number);
  return d.split(/(?=[MLAZ])/).filter(c => !c.startsWith("Z")).map(c => {
    const v = numbers(c);
    return [v[v.length - 2], v[v.length - 1]];
  });
}

describe("notch outline", () => {
  it("is one closed shape: curve in, body, two round corners, curve in", () => {
    const d = notchPath(190, 34, 17);
    expect(d.startsWith("M 0 0")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(points(d)).toEqual([
      [0, 0], [218, 0],          // along the top edge, body plus both curves
      [204, EAR],                // right curve ends at the body's side
      [204, 17], [187, 34],      // down, bottom-right corner
      [31, 34], [EAR, 17],       // along the bottom, bottom-left corner
      [EAR, EAR], [0, 0],        // up, left curve back to the start
    ]);
  });

  it("curves inwards at the top and outwards at the bottom", () => {
    const arcs = notchPath(190, 34, 17).match(/A [^A-Z]+/g)!;
    const sweep = (arc: string) => arc.trim().split(/\s+/)[5];
    expect(arcs.map(sweep)).toEqual(["0", "1", "1", "0"]);
  });

  it("never rounds more than the shape has room for", () => {
    const tiny = points(notchPath(130, 26, 40));
    expect(tiny[3][1]).toBeGreaterThanOrEqual(EAR); // the side never goes above the curve
    expect(notchPath(100, 30, 15)).not.toMatch(/NaN|-/);
  });
});

describe("the resting pill's width", () => {
  it("grows for lyrics, and again at its end for the focus countdown", () => {
    const rest = shapeFor("rest").width;
    expect(shapeFor("rest", true).width).toBeGreaterThan(rest);
    expect(shapeFor("rest", false, true).width).toBeGreaterThan(rest);
    expect(shapeFor("rest", true, true).width - shapeFor("rest", true).width).toBe(shapeFor("rest", false, true).width - rest);
    // an agent at work: room for its mark, a word and its time
    expect(shapeFor("rest", false, false, false, true).width).toBeGreaterThan(rest + 100);
    expect(shapeFor("rest", false, false, false, true)).toBe(shapeFor("rest", false, false, false, true));
    expect(shapeFor("rest", true, true)).toBe(shapeFor("rest", true, true)); // the same shape, so the spring isn't restarted
    expect(shapeFor("rest", false, true, true).width).toBeGreaterThan(shapeFor("rest", false, true).width); // and for the alarm bell
    expect(shapeFor("expanded", true, true)).toBe(SHAPES.expanded);
  });
});
describe("around a Mac's notch", () => {
  const notch = { top: 38, width: 189 };

  it("adds the notch's height on top and is at least the notch's width plus a margin", () => {
    const rest = withNotch(SHAPES.rest, notch);
    expect(rest).toMatchObject({ height: 34 + 38, width: 189 + 2 * NOTCH_MARGIN, y: 0, radius: SHAPES.rest.radius });
    const expanded = withNotch(SHAPES.expanded, notch);
    expect(expanded).toMatchObject({ width: 680, height: 370 + 38 }); // already wider than the notch
  });

  it("still slides fully out of sight when hidden", () => {
    const hidden = withNotch(SHAPES.hidden, notch);
    expect(hidden.height + hidden.y).toBeLessThanOrEqual(0);
    expect(hidden.width).toBe(SHAPES.hidden.width); // invisible: no need to widen it
  });

  it("changes nothing without a notch, and gives the same object each time (the spring isn't restarted)", () => {
    expect(withNotch(SHAPES.peek, null)).toBe(SHAPES.peek);
    expect(withNotch(SHAPES.peek, { top: 0, width: 0 })).toBe(SHAPES.peek);
    expect(withNotch(SHAPES.peek, notch)).toBe(withNotch(SHAPES.peek, { ...notch }));
  });
});
