// What the island is doing, as a small state machine (no timers or Electron in here, so it is
// easy to test).

export type Mode = "hidden" | "rest" | "peek" | "expanded";

export const TABS = ["home", "music", "agents", "chat", "focus", "tray", "clipboard", "note"] as const;
/** The pages in the tab bar, plus Settings (opened with the gear). */
export type Tab = (typeof TABS)[number] | "settings";

export interface IslandState {
  mode: Mode;
  tab: Tab;
  /** An app is full screen (or "keep hidden" is on): the island stays out of sight and only the
   *  shortcut brings it down, until it hides itself again. */
  concealed: boolean;
}

export type IslandEvent =
  | { type: "pointerEnter" }
  | { type: "pointerLeave" }
  | { type: "click" }
  | { type: "escape" }
  | { type: "blur" }
  | { type: "conceal" }
  | { type: "reveal" }
  | { type: "shortcut" }
  | { type: "autoHide" }
  | { type: "nudge" }   // something to tell (a timer ended): peek for a moment
  | { type: "settle" }  // ...and go back to the pill (or hiding)
  | { type: "selectTab"; tab: Tab };

export const initialState: IslandState = { mode: "rest", tab: "home", concealed: false };

/** How long a concealed island stays after you stop using it. */
export const AUTO_HIDE_MS = 2000;

export function reduce(state: IslandState, event: IslandEvent): IslandState {
  const to = (mode: Mode): IslandState => (mode === state.mode ? state : { ...state, mode });
  const away: Mode = state.concealed ? "hidden" : "rest"; // where a closing island goes

  switch (event.type) {
    case "conceal":
      return state.concealed && state.mode === "hidden" ? state : { ...state, concealed: true, mode: "hidden" };
    case "reveal":
      if (!state.concealed) return state;
      return { ...state, concealed: false, mode: state.mode === "hidden" ? "rest" : state.mode };
    case "shortcut":
      // first press brings it down, the next opens it, the next puts it away again
      if (state.mode === "hidden") return to("peek");
      return to(state.mode === "expanded" ? away : "expanded");
    case "autoHide":
      return state.concealed ? to("hidden") : state;
    case "nudge":
      return state.mode === "hidden" || state.mode === "rest" ? to("peek") : state;
    case "settle":
      return state.mode === "peek" ? to(away) : state;
  }

  if (state.mode === "hidden") return state;

  switch (event.type) {
    case "pointerEnter":
      return state.mode === "rest" ? to("peek") : state;
    case "pointerLeave":
      // a concealed peek waits for the auto-hide instead of shrinking to a pill
      return state.mode === "peek" && !state.concealed ? to("rest") : state;
    case "click":
      return to("expanded");
    case "escape":
    case "blur":
      return state.mode === "expanded" ? to(away) : state;
    case "selectTab":
      return { ...state, mode: "expanded", tab: event.tab };
  }
}

/** A concealed island hides once you have left it alone for AUTO_HIDE_MS. */
export function shouldAutoHide(state: IslandState, pointerInside: boolean, idleMs: number): boolean {
  return state.concealed && state.mode !== "hidden" && !pointerInside && idleMs >= AUTO_HIDE_MS;
}
