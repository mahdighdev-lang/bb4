import { describe, expect, it } from "vitest";
import power from "./power.cjs";

const { powerCommand, powerActions, failure } = power;

describe("power buttons", () => {
  it("Windows keeps its four commands", () => {
    expect(powerActions("win32")).toEqual(["sleep", "hibernate", "restart", "shutdown"]);
    expect(powerCommand("win32", "shutdown")).toEqual(["shutdown.exe", ["/s", "/t", "0"]]);
    expect(powerCommand("win32", "hibernate")).toEqual(["shutdown.exe", ["/h"]]);
    expect(failure("win32", "hibernate")).toBe("off");
  });

  it("a Mac sleeps with pmset and restarts or shuts down through System Events, with no hibernate", () => {
    expect(powerActions("darwin")).toEqual(["sleep", "restart", "shutdown"]);
    expect(powerCommand("darwin", "sleep")).toEqual(["/usr/bin/pmset", ["sleepnow"]]);
    expect(powerCommand("darwin", "restart")).toEqual(["/usr/bin/osascript", ["-e", 'tell application "System Events" to restart']]);
    expect(powerCommand("darwin", "shutdown")).toEqual(["/usr/bin/osascript", ["-e", 'tell application "System Events" to shut down']]);
    expect(powerCommand("darwin", "hibernate")).toBeNull();
    expect(failure("darwin", "sleep")).toBe("failed");
  });

  it("refuses anything else", () => {
    expect(powerCommand("darwin", "toString")).toBeNull();
    expect(powerCommand("linux", "sleep")).toBeNull();
    expect(powerCommand("win32", "__proto__")).toBeNull();
  });
});
