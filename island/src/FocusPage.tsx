// The Focus page: two scroll wheels (hours, minutes), presets, Reset and Start, "Done at"; and
// the little ring on the pill while it runs. Its Alarm side: a time of day, weekdays, Stop/Snooze.
import { type KeyboardEvent, type WheelEvent, useRef, useState } from "react";
import { type AlarmControl, DAY_LETTERS, DAY_NAMES, nextRing, repeatLabel, ringsIn } from "./alarm";
import { type FocusControl, MINUTE, PRESETS, clock, doneAt, remaining, share } from "./focus";
import { play } from "./sound";

/** One column of the picker: the value large, its neighbours above and below fading out.
 *  Scroll, drag or use the arrow keys; click a neighbour to pick it. */
function Wheel({ label, unit, value, max, onChange }: {
  label: string;
  unit: string;
  value: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const acc = useRef(0);
  // which way the last step went (and to what): the numbers roll in from that side; a preset or
  // reset lands on another value, so it just swaps
  const roll = useRef({ to: -1, dir: 0 });
  const dir = roll.current.to === value ? roll.current.dir : 0;
  const wrap = (v: number) => (v + max + 1) % (max + 1);
  const step = (by: number) => {
    roll.current = { to: wrap(value + by), dir: Math.sign(by) };
    play("tick");
    onChange(wrap(value + by));
  };
  const onWheel = (e: WheelEvent) => {
    acc.current += e.deltaY;
    const steps = Math.trunc(acc.current / 40);
    if (steps) {
      acc.current -= steps * 40;
      step(steps);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    step(by);
  };
  return (
    <div
      className="wheel"
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} ${unit}`}
      onWheel={onWheel}
      onKeyDown={onKey}
    >
      <div className={`wheel-track${dir > 0 ? " up" : dir < 0 ? " down" : ""}`} key={value}>
        {[-2, -1, 0, 1, 2].map(d => {
          const v = wrap(value + d);
          return (
            <button
              key={d}
              tabIndex={-1}
              className={`wheel-item d${Math.abs(d)}`}
              aria-hidden={d !== 0}
              onPointerEnter={() => play("hover")}
              onClick={() => d && step(d)}
            >
              <b>{v}</b>
              {d === 0 && <span>{unit}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A countdown whose digits roll in as they change (each digit is its own element, re-made
 *  only when it changes, so only the digits that tick move). */
function Ticking({ text, className }: { text: string; className: string }) {
  return (
    <span className={className} aria-label={text}>
      {[...text].map((c, i) => (
        <span key={`${text.length - i}:${c}`} className={/\d/.test(c) ? "digit" : undefined} aria-hidden="true">{c}</span>
      ))}
    </span>
  );
}

const fmt = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Focus | Alarm, at the bottom left of the page. */
function ViewSwitch({ view, onView }: { view: "focus" | "alarm"; onView: (v: "focus" | "alarm") => void }) {
  return (
    <div className="segmented" role="group" aria-label="Timer or alarm">
      {(["focus", "alarm"] as const).map(v => (
        <button key={v} aria-pressed={view === v} onClick={() => onView(v)}>
          {v === "focus" ? "Focus" : "Alarm"}
        </button>
      ))}
    </div>
  );
}

const BELL = (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />
  </svg>
);

function AlarmView({ alarm: control, onView }: { alarm: AlarmControl; onView: (v: "focus" | "alarm") => void }) {
  const { alarm, now, ringing } = control;
  const next = nextRing(alarm, now);
  const order = [1, 2, 3, 4, 5, 6, 0]; // Monday first
  return (
    <div className="focus alarm">
      <div className="focus-main">
        <button className={`pill-button alarm-switch${alarm.on ? " on" : ""}`} aria-pressed={alarm.on} onClick={control.toggle} disabled={ringing}>
          {BELL}
          {alarm.on ? "On" : "Off"}
        </button>

        {ringing ? (
          <div className="countdown ringing" role="alert">
            <span className="alarm-bell">{BELL}</span>
            <span className="countdown-time">{fmt(new Date(2000, 0, 1, alarm.hour, alarm.minute))}</span>
          </div>
        ) : (
          <div className="picker">
            <Wheel label="Alarm hour" unit="h" value={alarm.hour} max={23} onChange={h => control.set(h, alarm.minute)} />
            <Wheel label="Alarm minute" unit="m" value={alarm.minute} max={59} onChange={m => control.set(alarm.hour, m)} />
          </div>
        )}

        {ringing ? (
          <div className="alarm-actions">
            <button className="pill-button primary" onClick={control.stop}>Stop</button>
            <button className="pill-button" onClick={control.snooze}>Snooze 5 min</button>
          </div>
        ) : (
          <button className="pill-button primary" onClick={alarm.on ? control.toggle : () => control.set(alarm.hour, alarm.minute)}>
            {alarm.on ? "Turn off" : "Set alarm"}
          </button>
        )}
      </div>

      <div className="focus-bottom">
        <ViewSwitch view="alarm" onView={onView} />
        <div className="presets" role="group" aria-label="Repeat on">
          {order.map(d => (
            <button key={d} className="mood day" title={DAY_NAMES[d]} aria-label={DAY_NAMES[d]} aria-pressed={alarm.days.includes(d)} onClick={() => control.toggleDay(d)}>
              {DAY_LETTERS[d]}
            </button>
          ))}
        </div>
        <span className="muted small">
          {ringing ? "Ringing" : next != null
            ? `${alarm.snoozeUntil ? "Snoozed, rings" : repeatLabel(alarm.days) + ", rings"} ${ringsIn(next - now)}`
            : "Off"}
        </span>
      </div>
    </div>
  );
}

export function FocusPage({ timer, alarm }: { timer: FocusControl; alarm: AlarmControl }) {
  const [view, setView] = useState<"focus" | "alarm">(() => (alarm.ringing ? "alarm" : remembered()));
  const onView = (v: "focus" | "alarm") => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered */
    }
  };
  if (view === "alarm" || alarm.ringing) return <AlarmView alarm={alarm} onView={onView} />;
  return <FocusView timer={timer} onView={onView} />;
}

const VIEW_KEY = "bb4-island-focus-view";
function remembered(): "focus" | "alarm" {
  try {
    return localStorage.getItem(VIEW_KEY) === "alarm" ? "alarm" : "focus";
  } catch {
    return "focus";
  }
}

function FocusView({ timer, onView }: { timer: FocusControl; onView: (v: "focus" | "alarm") => void }) {
  const { focus, now } = timer;
  const minutes = Math.round(focus.durationMs / MINUTE);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const setHM = (hours: number, mins: number) => timer.set(Math.max(1, hours * 60 + mins) * MINUTE);
  const going = focus.phase === "running" || focus.phase === "paused";

  return (
    <div className="focus">
      <div className="focus-main">
        <button className="pill-button" onClick={timer.reset} disabled={focus.phase === "idle"}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />
          </svg>
          Reset
        </button>

        {going || focus.phase === "done" ? (
          <div className="countdown" role="timer" aria-label="Time left">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="52" className="ring-track" />
              <circle cx="60" cy="60" r="52" className="ring-fill" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - share(focus, now)} />
            </svg>
            {focus.phase === "done"
              ? <span className="countdown-time done">Done!</span>
              : <Ticking className="countdown-time" text={clock(remaining(focus, now))} />}
          </div>
        ) : (
          <div className="picker">
            <Wheel label="Hours" unit="hr" value={h} max={9} onChange={v => setHM(v, m)} />
            <Wheel label="Minutes" unit="min" value={m} max={59} onChange={v => setHM(h, v)} />
          </div>
        )}

        {focus.phase === "running" ? (
          <button className="pill-button primary" onClick={timer.pause}>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M7 5h3v14H7zM14 5h3v14h-3z" /></svg>
            Pause
          </button>
        ) : (
          <button className="pill-button primary" onClick={focus.phase === "done" ? timer.reset : timer.start}>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M7 5v14l11-7z" /></svg>
            {focus.phase === "paused" ? "Resume" : focus.phase === "done" ? "Again" : "Start"}
          </button>
        )}
      </div>

      <div className="focus-bottom">
        <ViewSwitch view="focus" onView={onView} />
        <div className="presets" role="group" aria-label="Quick lengths">
          {PRESETS.map(p => (
            <button key={p} className="mood" disabled={going} aria-pressed={!going && minutes === p} onClick={() => timer.set(p * MINUTE)}>
              {p} min
            </button>
          ))}
        </div>
        <span className="muted small">
          {focus.phase === "done" ? "Time's up. Nice work!" : focus.phase === "paused" ? "Paused" : `Done at ${fmt(doneAt(focus, now))}`}
        </span>
      </div>
    </div>
  );
}

/** On the pill while an alarm is set: a small bell (swinging while it rings). */
export function PillAlarm({ alarm: control }: { alarm: AlarmControl }) {
  const { alarm, ringing } = control;
  const at = fmt(new Date(2000, 0, 1, alarm.hour, alarm.minute));
  const label = ringing ? "Alarm ringing" : `Alarm set for ${at}${alarm.snoozeUntil ? " (snoozed)" : ""}`;
  return (
    <span className={`pill-alarm${ringing ? " ringing" : ""}`} role="img" aria-label={label} title={label}>
      {BELL}
    </span>
  );
}

/** On the pill while the timer runs: a ring that empties, and the minutes left. */
export function PillFocus({ timer }: { timer: FocusControl }) {
  const { focus, now } = timer;
  return (
    <span className="pill-focus" title="Focus timer">
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" className="ring-track" />
        <circle cx="10" cy="10" r="7.5" className="ring-fill" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - share(focus, now)} />
      </svg>
      <Ticking className="time" text={clock(remaining(focus, now))} />
    </span>
  );
}
