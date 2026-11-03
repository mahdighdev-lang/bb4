import { describe, expect, it } from "vitest";
import fullscreen from "./fullscreen.cjs";

const { isFullScreen } = fullscreen;
const monitor = { left: 0, top: 0, right: 1920, bottom: 1080 };
const other = { left: 1920, top: 0, right: 4480, bottom: 1440 };
const base = {
  own: false,
  className: "Chrome_WidgetWin_1",
  style: 0x16000000, // WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN, no title bar
  windowRect: monitor,
  monitorRect: monitor,
  islandMonitorRect: monitor,
};

describe("full screen", () => {
  it("is a borderless window covering the island's whole monitor", () => {
    expect(isFullScreen(base)).toBe(true);
    // games often sit a few pixels past the edges
    expect(isFullScreen({ ...base, windowRect: { left: -8, top: -8, right: 1928, bottom: 1088 } })).toBe(true);
  });

  it("is not a maximized window with a title bar, or one smaller than the screen", () => {
    expect(isFullScreen({ ...base, style: 0x16cf0000 })).toBe(false);
    expect(isFullScreen({ ...base, windowRect: { left: 0, top: 0, right: 1920, bottom: 1040 } })).toBe(false);
  });

  it("is not the desktop or the taskbar", () => {
    expect(isFullScreen({ ...base, className: "Progman" })).toBe(false);
    expect(isFullScreen({ ...base, className: "WorkerW" })).toBe(false);
    expect(isFullScreen({ ...base, className: "Shell_TrayWnd" })).toBe(false);
  });

  it("also counts a maximized window, when asked to", () => {
    const maximized = { ...base, style: 0x16cf0000, zoomed: true, windowRect: { left: -8, top: -8, right: 1928, bottom: 1040 } };
    expect(isFullScreen(maximized)).toBe(false);
    expect(isFullScreen({ ...maximized, hideMaximized: true })).toBe(true);
    expect(isFullScreen({ ...maximized, hideMaximized: true, className: "Progman" })).toBe(false);
    expect(isFullScreen({ ...maximized, hideMaximized: true, monitorRect: other, windowRect: other })).toBe(false);
  });

  it("ignores full screen on another monitor", () => {
    expect(isFullScreen({ ...base, windowRect: other, monitorRect: other })).toBe(false);
  });

  it("keeps its earlier answer while the island itself is in front", () => {
    expect(isFullScreen({ ...base, own: true })).toBeNull();
  });
});
