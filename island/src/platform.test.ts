import { describe, expect, it } from "vitest";
import { pickInput } from "./audio";
import { batteryToShow, wifiLabel } from "./homeData";
import { isMac, platformText, powerActions, shortcutLabel } from "./platform";

describe("platform words", () => {
  it("are Windows' unless it's a Mac", () => {
    expect(isMac("darwin")).toBe(true);
    expect(isMac(undefined)).toBe(false);
    expect(platformText(undefined).startLabel).toBe("Start BB4 with Windows");
    expect(platformText("win32").shareLabel).toBe("Open Quick Share");
    expect(platformText("darwin")).toMatchObject({ computer: "Mac", startLabel: "Start at login", shareLabel: "Open AirDrop" });
  });

  it("offer no hibernate on a Mac", () => {
    expect(powerActions("win32")).toEqual(["sleep", "hibernate", "restart", "shutdown"]);
    expect(powerActions("darwin")).toEqual(["sleep", "restart", "shutdown"]);
  });

  it("write shortcuts each system's way", () => {
    expect(shortcutLabel("Control+Alt+A")).toBe("Ctrl+Alt+A");
    expect(shortcutLabel("CommandOrControl+Shift+Space", "win32")).toBe("Ctrl+Shift+Space");
    expect(shortcutLabel("Control+Alt+A", "darwin")).toBe("⌃⌥A");
    expect(shortcutLabel("CommandOrControl+Shift+Space", "darwin")).toBe("⌘⇧Space");
  });
});

describe("Home on a Mac", () => {
  const browser = { level: 1, charging: true }; // what Chromium says on a Mac without a battery
  it("believes pmset over the browser engine", () => {
    expect(batteryToShow({ wifi: null, bluetooth: null, battery: { present: false, level: null, charging: false } }, browser)).toBeNull();
    expect(batteryToShow({ wifi: null, bluetooth: null, battery: { present: true, level: 0.72, charging: false } }, browser))
      .toEqual({ level: 0.72, charging: false });
  });

  it("keeps the browser's battery where BB4 doesn't read one (Windows)", () => {
    expect(batteryToShow({ wifi: null, bluetooth: null, battery: null }, browser)).toBe(browser);
    expect(batteryToShow({ wifi: null, bluetooth: null }, browser)).toBe(browser);
    expect(batteryToShow(null, null)).toBeNull();
  });

  it("says Wi-Fi connected when macOS hides the network's name", () => {
    expect(wifiLabel({ connected: true, name: null, signal: 84 })).toBe("Wi-Fi connected · 84%");
    expect(wifiLabel({ connected: true, name: "Home", signal: 84 })).toBe("Home · 84%");
    expect(wifiLabel({ connected: true, name: "Home", signal: null })).toBe("Home · ?%"); // as before
    expect(wifiLabel({ connected: false, name: null, signal: null })).toBe("Wi-Fi not connected");
    expect(wifiLabel(null)).toBe("No Wi-Fi");
  });
});

describe("a named sound input (BlackHole)", () => {
  const devices = [
    { kind: "audioinput", label: "MacBook Pro Microphone", deviceId: "mic" },
    { kind: "audiooutput", label: "BlackHole 2ch", deviceId: "out" },
    { kind: "audioinput", label: "BlackHole 2ch (Virtual)", deviceId: "bh" },
  ] as MediaDeviceInfo[];
  it("is found by part of its name, inputs only", () => {
    expect(pickInput(devices, "blackhole")).toBe("bh");
    expect(pickInput(devices, "Loopback")).toBeNull();
    expect(pickInput(devices, "  ")).toBeNull();
  });
});
