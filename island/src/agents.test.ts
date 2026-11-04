import { describe, expect, it } from "vitest";
import {
  type Agent, type AgentsInfo, type Step, doing, elapsed, handoff, justFinished, nextAgent, phaseLine, phaseOf, stale, until,
} from "./agents";

const step = (kind: Step["kind"], text: string = kind): Step => ({ kind, text, at: null });
const agent = (over: Partial<Agent> = {}): Agent => ({
  id: "claude", name: "Claude", installed: true, state: "working", open_sessions: 1, marked_until: null,
  task: { title: "Fix it", name: "", project: "BB4", started_at: 0, steps: [step("read", "Read a.ts"), step("edit", "Edited b.ts")] },
  limit: { readable: false, windows: [], as_of: null, limited: false, resets_at: null, note: "" },
  ...over,
});
const info = (agents: Agent[], order = agents.map(a => a.id)): AgentsInfo =>
  ({ agents, order, preferred: order[0], active: order[0], working: null });

describe("agents", () => {
  it("says what it is doing in one word", () => {
    expect(doing(agent())).toBe("Editing");
    expect(doing(agent({ task: null }))).toBe("Thinking");
    expect(doing(agent({ state: "waiting" }))).toBe("Waiting");
  });

  it("places the task on Read / Edit / Test / Done", () => {
    expect(phaseOf([])).toBe(0);
    expect(phaseOf([step("read"), step("run")])).toBe(0);
    expect(phaseOf([step("read"), step("edit"), step("read")])).toBe(1);
    expect(phaseOf([step("edit"), step("test")])).toBe(2);
    expect(phaseOf([step("test"), step("edit")])).toBe(1); // a fix after the tests
    expect(phaseOf([step("read")], true)).toBe(3);
    expect(phaseLine([step("edit")])).toBe("Making changes · step 2 of 4");
    expect(phaseLine([], true)).toBe("Done");
  });

  it("writes times", () => {
    expect(elapsed(196_000)).toBe("3:16");
    expect(elapsed(3_729_000)).toBe("1:02:09");
    expect(elapsed(-5)).toBe("0:00");
    expect(until(1000 + 30 * 60_000, 1000)).toBe("in 30 min");
    expect(until(5 * 3600_000, 0)).toBe("in 5 h");
    expect(until(3 * 86_400_000, 0)).toBe("in 3 d");
    expect(until(0, 10)).toBe("now");
    expect(stale({ label: "Week", used: 50, resets_at: 5 }, 10)).toBe(true);
  });

  it("notices a task that just finished, once", () => {
    const before = info([agent()]);
    const after = info([agent({ state: "idle", task: null })]);
    expect(justFinished(null, after)).toBeNull();
    expect(justFinished(before, after)?.task?.title).toBe("Fix it"); // keeps the task it did
    expect(justFinished(after, after)).toBeNull();
    expect(justFinished(before, before)).toBeNull();
  });

  it("falls back to the next one with room, in your order", () => {
    const limited = { readable: false, windows: [], as_of: null, limited: true, resets_at: null, note: "" };
    const all = info([
      agent(),
      agent({ id: "codex", name: "Codex", limit: limited }),
      agent({ id: "antigravity", name: "Antigravity" }),
    ]);
    expect(nextAgent(all, "claude")?.id).toBe("antigravity");
    expect(nextAgent(info([agent(), agent({ id: "codex", installed: false })]), "claude")).toBeNull();
  });

  it("writes a short handoff for the next one", () => {
    const text = handoff(agent(), agent({ id: "codex", name: "Codex" }));
    expect(text).toContain("Carrying on a task from Claude in Codex.");
    expect(text).toContain("Task: Fix it");
    expect(text).toContain("- Edited b.ts");
    expect(text).toContain("Making changes · step 2 of 4");
  });
});
