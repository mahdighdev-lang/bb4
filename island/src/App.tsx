import { useEffect, useReducer, useRef, useState } from "react";
import { bridge } from "./bridge";
import { SHAPES, useMorph } from "./morph";
import { type IslandState, TABS, initialState, reduce } from "./state";
import { TAB_INFO } from "./tabs";

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // wake just after each new minute starts
    const schedule = (d: Date) => {
      timer = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    const tick = () => {
      const d = new Date();
      setNow(d);
      schedule(d);
    };
    schedule(new Date());
    return () => clearTimeout(timer);
  }, []);
  return now;
}

const time = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const date = (d: Date) => d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

function Content({ state, now, onOpen, onTab, onClose }: {
  state: IslandState;
  now: Date;
  onOpen: () => void;
  onTab: (tab: IslandState["tab"]) => void;
  onClose: () => void;
}) {
  const shape = SHAPES[state.mode];
  // Laid out at the mode's final size, so nothing reflows while the shape springs around it.
  const style = { width: shape.width, height: shape.height };

  if (state.mode === "expanded") {
    const info = TAB_INFO[state.tab];
    return (
      <div className="content expanded" style={style}>
        <div className="tabs" role="tablist" aria-label="Island pages">
          {TABS.map(tab => (
            <button
              key={tab}
              role="tab"
              id={`tab-${tab}`}
              aria-selected={tab === state.tab}
              aria-controls="island-panel"
              title={TAB_INFO[tab].label}
              className="tab"
              onClick={() => onTab(tab)}
            >
              {TAB_INFO[tab].icon}
              <span className="tab-label">{TAB_INFO[tab].label}</span>
            </button>
          ))}
          <button className="close" aria-label="Close the island" title="Close (Esc)" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <section id="island-panel" role="tabpanel" aria-labelledby={`tab-${state.tab}`} className="panel" key={state.tab}>
          <h1>{info.label}</h1>
          <p>{info.blurb}</p>
          <p className="soon">Coming in part {info.part} of the island plan.</p>
        </section>
      </div>
    );
  }

  return (
    <button
      className={`content ${state.mode}`}
      style={style}
      onClick={onOpen}
      aria-label="Open BB4 Island"
      aria-expanded={false}
      tabIndex={state.mode === "hidden" ? -1 : 0}
    >
      <span className="mark" aria-hidden="true" />
      {state.mode === "peek" ? (
        <>
          <span className="peek-text">
            <span className="title">BB4</span>
            <span className="sub">Click to open</span>
          </span>
          <span className="peek-time">
            <span className="time">{time(now)}</span>
            <span className="sub">{date(now)}</span>
          </span>
        </>
      ) : (
        <span className="time">{time(now)}</span>
      )}
    </button>
  );
}

export function Island() {
  const [state, dispatch] = useReducer(reduce, initialState);
  const shapeRef = useRef<HTMLDivElement>(null);
  const now = useClock();
  useMorph(shapeRef, SHAPES[state.mode]);

  const expanded = state.mode === "expanded";
  useEffect(() => {
    bridge().setFocused(expanded);
  }, [expanded]);

  // Is the pointer over the island? Asked on every pointer move instead of trusting enter/leave
  // events: the content is swapped under the pointer when the mode changes, and while the window
  // is click-through Electron only forwards moves.
  const inside = useRef(false);
  useEffect(() => {
    const set = (now: boolean) => {
      if (now === inside.current) return;
      inside.current = now;
      bridge().setInteractive(now);
      dispatch({ type: now ? "pointerEnter" : "pointerLeave" });
    };
    const onMove = (e: PointerEvent) => set(Boolean(shapeRef.current?.contains(e.target as Node)));
    const onLeaveWindow = () => set(false);
    document.addEventListener("pointerover", onMove);
    document.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeaveWindow);
    return () => {
      document.removeEventListener("pointerover", onMove);
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeaveWindow);
    };
  }, []);

  useEffect(() => {
    if (state.mode !== "hidden") return;
    inside.current = false;
    bridge().setInteractive(false);
  }, [state.mode]);

  useEffect(() => {
    const onBlur = () => dispatch({ type: "blur" });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dispatch({ type: "escape" });
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      ref={shapeRef}
      className="island"
      data-mode={state.mode}
    >
      <Content
        key={state.mode}
        state={state}
        now={now}
        onOpen={() => dispatch({ type: "click" })}
        onTab={tab => dispatch({ type: "selectTab", tab })}
        onClose={() => dispatch({ type: "escape" })}
      />
    </div>
  );
}
