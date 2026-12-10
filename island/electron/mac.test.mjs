import { describe, expect, it } from "vitest";
import mac from "./mac.cjs";

const { hasNotch, menuBarHeight, notchWidth, placement, fullScreenFromWindows, airdropApp } = mac;

// Electron's displays, in points, as a Mac reports them
const MBP14 = { internal: true, bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 38, width: 1512, height: 870 } };
const MBP16 = { internal: true, bounds: { x: 0, y: 0, width: 1728, height: 1117 }, workArea: { x: 0, y: 37, width: 1728, height: 1006 } };
const AIR13_HIDDEN_BAR = { internal: true, bounds: { x: 0, y: 0, width: 1470, height: 956 }, workArea: { x: 0, y: 0, width: 1470, height: 900 } };
const OLD_AIR = { internal: true, bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 25, width: 1440, height: 800 } };
const IMAC = { internal: true, bounds: { x: 0, y: 0, width: 2240, height: 1260 }, workArea: { x: 0, y: 25, width: 2240, height: 1160 } };
const STUDIO = { internal: false, bounds: { x: -2560, y: -300, width: 2560, height: 1440 }, workArea: { x: -2560, y: -275, width: 2560, height: 1340 } };

describe("the notch", () => {
  it("is found on notched MacBooks, by the menu bar's height or the screen's shape", () => {
    expect(menuBarHeight(MBP14)).toBe(38);
    expect(hasNotch(MBP14)).toBe(true);
    expect(hasNotch(MBP16)).toBe(true);
    expect(hasNotch(AIR13_HIDDEN_BAR)).toBe(true); // menu bar hidden: the shape still tells
  });

  it("is not found on Macs and screens without one", () => {
    expect(hasNotch(OLD_AIR)).toBe(false);
    expect(hasNotch(IMAC)).toBe(false);
    expect(hasNotch(STUDIO)).toBe(false); // an external display has none, whatever its menu bar
  });

  it("has a width estimate that covers the real notch (about 187 pt) without being silly", () => {
    expect(notchWidth(MBP14)).toBe(189);
    expect(notchWidth(MBP16)).toBe(216);
    expect(notchWidth(AIR13_HIDDEN_BAR)).toBe(184);
    expect(notchWidth({ ...MBP14, bounds: { ...MBP14.bounds, width: 3000 } })).toBe(240);
    expect(notchWidth(MBP14, "200")).toBe(200);
    expect(notchWidth(MBP14, "nonsense")).toBe(189);
  });
});

describe("placement", () => {
  it("around the notch by default: at the very top, and the page makes room for the notch", () => {
    expect(placement(MBP14, 800)).toEqual({ x: 356, y: 0, notch: { top: 38, width: 189 }, hasNotch: true });
    expect(placement(AIR13_HIDDEN_BAR, 800).notch).toEqual({ top: 32, width: 184 });
  });

  it("under the notch, or ignoring it, when asked", () => {
    expect(placement(MBP14, 800, "under")).toEqual({ x: 356, y: 38, notch: null, hasNotch: true });
    expect(placement(MBP14, 800, "off")).toEqual({ x: 356, y: 0, notch: null, hasNotch: true });
  });

  it("at the top of a screen without a notch, on any display position", () => {
    expect(placement(OLD_AIR, 800)).toEqual({ x: 320, y: 0, notch: null, hasNotch: false });
    expect(placement(STUDIO, 800)).toEqual({ x: -1680, y: -300, notch: null, hasNotch: false });
  });
});

describe("full screen from the window list", () => {
  const display = MBP14;
  const app = (over = {}) => ({ number: 812, pid: 4321, layer: 0, x: 0, y: 38, width: 1512, height: 870, alpha: 1, ...over });
  const menuBar = { number: 3, pid: 300, layer: 24, x: 0, y: 0, width: 1512, height: 38, alpha: 1 };
  const own = 999;

  it("hides for a window covering the whole screen, menu bar included", () => {
    const now = fullScreenFromWindows({ windows: [menuBar, app({ y: 0, height: 982 })], ownPid: own, display });
    expect(now.hide).toBe(true);
    expect(now.front).toEqual({ hwnd: 812, rect: { left: 0, top: 0, right: 1512, bottom: 982 } });
  });

  it("stays for a window that only fills the work area, unless maximized ones count", () => {
    expect(fullScreenFromWindows({ windows: [app()], ownPid: own, display }).hide).toBe(false);
    expect(fullScreenFromWindows({ windows: [app()], ownPid: own, display, hideMaximized: true }).hide).toBe(true);
    expect(fullScreenFromWindows({ windows: [app({ width: 900 })], ownPid: own, display, hideMaximized: true }).hide).toBe(false);
  });

  it("ignores menus, the Dock, invisible and tiny windows; nothing in front means show", () => {
    const tiny = app({ width: 20, height: 20 });
    const ghost = app({ alpha: 0, y: 0, height: 982 });
    expect(fullScreenFromWindows({ windows: [menuBar, tiny, ghost], ownPid: own, display })).toEqual({ hide: false, front: null });
  });

  it("keeps the last answer while one of the island's own windows is in front", () => {
    expect(fullScreenFromWindows({ windows: [app({ pid: own })], ownPid: own, display }).hide).toBeNull();
  });

  it("ignores full screen on another display", () => {
    const other = app({ x: 1512, y: 0, width: 1920, height: 1080 });
    expect(fullScreenFromWindows({ windows: [other], ownPid: own, display }).hide).toBe(false);
  });
});

describe("AirDrop", () => {
  it("opens the first AirDrop app that exists, or none", () => {
    expect(airdropApp(p => p.endsWith("Finder.app/Contents/Applications/AirDrop.app"))).toContain("AirDrop.app");
    expect(airdropApp(() => false)).toBeNull();
  });
});
