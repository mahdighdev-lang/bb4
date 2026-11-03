import { describe, expect, it } from "vitest";
import { AUTO_HIDE_MS, type IslandEvent, type IslandState, initialState, reduce, shouldAutoHide } from "./state";

const run = (events: IslandEvent[], from: IslandState = initialState) => events.reduce(reduce, from);

describe("island state", () => {
  it("starts as a resting pill on the home page", () => {
    expect(initialState).toEqual({ mode: "rest", tab: "home", concealed: false });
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
    expect(s).toEqual({ mode: "expanded", tab: "music", concealed: false });
    expect(run([{ type: "escape" }, { type: "click" }], s).tab).toBe("music");
  });

  it("returns the same object when nothing changes, so React skips a render", () => {
    expect(reduce(initialState, { type: "pointerLeave" })).toBe(initialState);
    expect(reduce(initialState, { type: "escape" })).toBe(initialState);
    expect(reduce(initialState, { type: "autoHide" })).toBe(initialState);
  });
});

describe("full screen, shortcut and auto-hide", () => {
  const concealed = run([{ type: "click" }, { type: "conceal" }]);

  it("hides when an app goes full screen, even while open, and comes back after", () => {
    expect(concealed).toMatchObject({ mode: "hidden", concealed: true });
    expect(reduce(concealed, { type: "reveal" })).toMatchObject({ mode: "rest", concealed: false });
  });

  it("can't be hovered or clicked while hidden", () => {
    for (const event of [{ type: "pointerEnter" }, { type: "click" }, { type: "escape" }] as IslandEvent[]) {
      expect(reduce(concealed, event)).toBe(concealed);
    }
  });

  it("drops down with the shortcut, opens with the next press, and goes away with the third", () => {
    const peek = reduce(concealed, { type: "shortcut" });
    expect(peek.mode).toBe("peek");
    const open = reduce(peek, { type: "shortcut" });
    expect(open.mode).toBe("expanded");
    expect(reduce(open, { type: "shortcut" }).mode).toBe("hidden");
  });

  it("stays a peek when the pointer leaves, until the auto-hide", () => {
    const peek = run([{ type: "shortcut" }, { type: "pointerEnter" }, { type: "pointerLeave" }], concealed);
    expect(peek.mode).toBe("peek");
    expect(reduce(peek, { type: "autoHide" }).mode).toBe("hidden");
  });

  it("closing goes back into hiding instead of to the pill", () => {
    const open = run([{ type: "shortcut" }, { type: "click" }], concealed);
    expect(reduce(open, { type: "escape" }).mode).toBe("hidden");
    expect(reduce(open, { type: "blur" }).mode).toBe("hidden");
  });

  it("peeks for a moment to tell something, then settles back", () => {
    const nudged = reduce(initialState, { type: "nudge" });
    expect(nudged.mode).toBe("peek");
    expect(reduce(nudged, { type: "settle" }).mode).toBe("rest");
    const hiddenNudged = reduce(concealed, { type: "nudge" });
    expect(hiddenNudged.mode).toBe("peek");
    expect(reduce(hiddenNudged, { type: "settle" }).mode).toBe("hidden");
    const open = reduce(initialState, { type: "click" });
    expect(reduce(open, { type: "nudge" })).toBe(open); // an open island is left alone
  });

  it("the shortcut opens and closes a normal island too", () => {
    const open = reduce(initialState, { type: "shortcut" });
    expect(open.mode).toBe("expanded");
    expect(reduce(open, { type: "shortcut" }).mode).toBe("rest");
  });

  it("auto-hides only a concealed island, 2 s after you leave it alone, never under the pointer", () => {
    const peek = reduce(concealed, { type: "shortcut" });
    expect(shouldAutoHide(peek, false, AUTO_HIDE_MS - 1)).toBe(false);
    expect(shouldAutoHide(peek, false, AUTO_HIDE_MS)).toBe(true);
    expect(shouldAutoHide(peek, true, 60_000)).toBe(false);
    expect(shouldAutoHide(concealed, false, 60_000)).toBe(false); // already hidden
    expect(shouldAutoHide(initialState, false, 60_000)).toBe(false);
    expect(reduce(initialState, { type: "autoHide" })).toBe(initialState);
  });
});
