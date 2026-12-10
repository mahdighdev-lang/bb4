import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import autostart from "./autostart-mac.cjs";

const { loginCommand, plist, isOn, set, available } = autostart;

function folder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bb4 agents & co-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.writeFileSync(path.join(root, "scripts", "start-bb4.sh"), "#!/bin/bash\n");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "home-"));
  return { root, home };
}

describe("Start at login on a Mac", () => {
  it("runs the start script through the login shell, its path passed safely as $0", () => {
    expect(loginCommand("/Users/ana/BB4 Agents", false)).toEqual(
      ["/bin/zsh", "-lc", 'exec /bin/bash "$0" --background', "/Users/ana/BB4 Agents/scripts/start-bb4.sh"]);
  });

  it("opens BB4 Agents.app instead when it was built", () => {
    expect(loginCommand("/Users/ana/BB4", true)).toEqual(["/usr/bin/open", "-a", "/Users/ana/BB4/BB4 Agents.app", "--args", "--background"]);
  });

  it("writes a LaunchAgent with escaped text, run once at login", () => {
    const text = plist("/Users/a&b/<BB4>", false, "/Users/a&b/Library/Logs/BB4 Agents");
    expect(text).toContain("<string>com.bb4.agents</string>");
    expect(text).toContain("<string>/Users/a&amp;b/&lt;BB4&gt;/scripts/start-bb4.sh</string>");
    expect(text).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(text).not.toContain("KeepAlive"); // quitting BB4 must not start it again
  });

  it("turns on and off for this folder only", () => {
    const { root, home } = folder();
    expect(available(root)).toBe(true);
    expect(isOn(root, home)).toBe(false);
    expect(set(root, true, home)).toBe(true);
    expect(fs.existsSync(path.join(home, "Library", "LaunchAgents", "com.bb4.agents.plist"))).toBe(true);
    expect(isOn(path.join(root, "elsewhere"), home)).toBe(false);
    expect(set(root, false, home)).toBe(false);
    expect(set(root, false, home)).toBe(false); // twice is fine
  });

  it("isn't offered outside a BB4 Agents folder", () => {
    expect(available(os.tmpdir())).toBe(false);
  });
});
