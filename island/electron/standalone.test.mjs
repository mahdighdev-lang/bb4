import path from "node:path";
import { describe, expect, it } from "vitest";
import standalone from "./standalone.cjs";

const { candidates, findRoot, backendCommand, savedRootFile } = standalone;
const home = "/Users/ana";

describe("the packaged app finds BB4 Agents' folder", () => {
  it("tries BB4_ROOT, then the folder the start script noted, then usual places", () => {
    const list = candidates({ BB4_ROOT: "/opt/bb4" }, home, "/Users/ana/src/BB4-agents\n");
    expect(list.slice(0, 3)).toEqual(["/opt/bb4", "/Users/ana/src/BB4-agents", path.join(home, "BB4-Agents")]);
    expect(new Set(list).size).toBe(list.length);
    expect(candidates({}, home, null)[0]).toBe(path.join(home, "BB4-Agents"));
  });

  it("takes only a folder with the start script and its Python environment", () => {
    const files = new Set(["/a/scripts/start-bb4.sh", "/b/scripts/start-bb4.sh", "/b/backend/.venv/bin/python"]);
    expect(findRoot(["/a", "/b"], p => files.has(p))).toBe("/b");
    expect(findRoot(["/a"], p => files.has(p))).toBeNull();
  });

  it("starts the backend like start-bb4.sh: loopback port, no local model, Homebrew on PATH", () => {
    const cmd = backendCommand("/b", 8010, { PATH: "/usr/bin:/bin", HOME: home });
    expect(cmd.file).toBe("/b/backend/.venv/bin/python");
    expect(cmd.args).toEqual(["-m", "bb4"]);
    expect(cmd.cwd).toBe("/b/backend");
    expect(cmd.env).toMatchObject({ BB4_PORT: "8010", BB4_EMBED_MODEL: "off", BB4_CODE_MODEL: "off", HOME: home });
    expect(cmd.env.PATH.startsWith("/usr/bin:/bin:")).toBe(true);
    expect(cmd.env.PATH).toContain("/opt/homebrew/bin");
  });

  it("reads the noted folder from Application Support", () => {
    expect(savedRootFile(home)).toBe(path.join(home, "Library", "Application Support", "BB4 Agents", "root"));
  });
});
