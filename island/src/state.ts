// What the island is doing, as a small state machine (no timers or Electron in here, so it is
// easy to test). Part 2 adds the full-screen and shortcut events on top of these.

export type Mode = "hidden" | "rest" | "peek" | "expanded";

export const TABS = ["home", "music", "agents", "chat", "focus", "tray", "clipboard", "note"] as const;
export type Tab = (typeof TABS)[number];

export interface IslandState {
  mode: Mode;
  tab: Tab;
}

export type IslandEvent =
  | { type: "pointerEnter" }
  | { type: "pointerLeave" }
  | { type: "click" }
  | { type: "escape" }
  | { type: "blur" }
  | { type: "hide" }
  | { type: "show" }
  | { type: "selectTab"; tab: Tab };

export const initialState: IslandState = { mode: "rest", tab: "home" };

export function reduce(state: IslandState, event: IslandEvent): IslandState {
  const to = (mode: Mode): IslandState => (mode === state.mode ? state : { ...state, mode });

  if (event.type === "hide") return to("hidden");
  if (state.mode === "hidden") return event.type === "show" ? to("rest") : state;

  switch (event.type) {
    case "pointerEnter":
      return state.mode === "rest" ? to("peek") : state;
    case "pointerLeave":
      return state.mode === "peek" ? to("rest") : state; // an open island stays open
    case "click":
      return to("expanded");
    case "escape":
    case "blur":
      return state.mode === "expanded" ? to("rest") : state;
    case "selectTab":
      return { mode: "expanded", tab: event.tab };
    case "show":
      return state;
  }
}
