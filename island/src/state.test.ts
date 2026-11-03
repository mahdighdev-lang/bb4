import { describe, expect, it } from "vitest";
import { type IslandEvent, type IslandState, initialState, reduce } from "./state";

const run = (events: IslandEvent[], from: IslandState = initialState) => events.reduce(reduce, from);

describe("island state", () => {
  it("starts as a resting pill on the home page", () => {
    expect(initialState).toEqual({ mode: "rest", tab: "home" });
  });

  it("peeks on hover and rests again when the pointer leaves", () => {
    expect(run([{ type: "pointerEnter" }]).mode).toBe("peek");
    expect(run([{ type: "pointerEnter" }, { type: "pointerLeave" }]).mode).toBe("rest");
  });

  it("opens on click from the pill or the peek", () => {
    expect(run([{ type: "click" }]).mode).toBe("expanded");
    expect(run([{ type: "pointerEnter" }, { type: "click" }]).mode).toBe("expanded");
  });

  it("stays open when the pointer leaves, and closes on Escape or losing focus", () => {
    const open = run([{ type: "click" }, { type: "pointerLeave" }]);
    expect(open.mode).toBe("expanded");
    expect(reduce(open, { type: "escape" }).mode).toBe("rest");
    expect(reduce(open, { type: "blur" }).mode).toBe("rest");
  });

  it("picking a page opens the island on that page and remembers it", () => {
    const s = run([{ type: "selectTab", tab: "music" }]);
    expect(s).toEqual({ mode: "expanded", tab: "music" });
    expect(run([{ type: "escape" }, { type: "click" }], s).tab).toBe("music");
  });

  it("ignores everything but show while hidden", () => {
    const hidden = run([{ type: "click" }, { type: "hide" }]);
    expect(hidden.mode).toBe("hidden");
    for (const event of [{ type: "pointerEnter" }, { type: "click" }, { type: "escape" }] as IslandEvent[]) {
      expect(reduce(hidden, event)).toBe(hidden);
    }
    expect(reduce(hidden, { type: "show" }).mode).toBe("rest");
  });

  it("returns the same object when nothing changes, so React skips a render", () => {
    expect(reduce(initialState, { type: "pointerLeave" })).toBe(initialState);
    expect(reduce(initialState, { type: "escape" })).toBe(initialState);
  });
});
