// The focus timer: plain functions over its state (tested in focus.test.ts) and a hook that keeps
// it running while the island is closed and across restarts (remembered on this PC).
import { useCallback, useEffect, useRef, useState } from "react";

export type FocusPhase = "idle" | "running" | "paused" | "done";

export interface Focus {
  phase: FocusPhase;
  durationMs: number;   // what was set
  endsAt: number | null; // while running: when it ends (ms since 1970)
  leftMs: number;       // while idle or paused: what's left
}

export const MINUTE = 60_000;
export const PRESETS = [5, 15, 25, 50];
export const MAX_MS = 9 * 60 * MINUTE + 59 * MINUTE;

export const idle = (durationMs = 25 * MINUTE): Focus => ({ phase: "idle", durationMs, endsAt: null, leftMs: durationMs });

export function setDuration(f: Focus, ms: number): Focus {
  if (f.phase === "running") return f;
  const d = Math.min(MAX_MS, Math.max(MINUTE, Math.round(ms / MINUTE) * MINUTE));
  return idle(d);
}

export function start(f: Focus, now: number): Focus {
  if (f.phase === "running") return f;
  const left = f.phase === "paused" ? f.leftMs : f.durationMs;
  return { ...f, phase: "running", endsAt: now + left, leftMs: left };
}

export function pause(f: Focus, now: number): Focus {
  if (f.phase !== "running" || f.endsAt == null) return f;
  return { ...f, phase: "paused", endsAt: null, leftMs: Math.max(0, f.endsAt - now) };
}

export const reset = (f: Focus): Focus => idle(f.durationMs);

export function remaining(f: Focus, now: number): number {
  return f.phase === "running" && f.endsAt != null ? Math.max(0, f.endsAt - now) : f.leftMs;
}

/** Running past its end: done. */
export function tick(f: Focus, now: number): Focus {
  return f.phase === "running" && f.endsAt != null && now >= f.endsAt ? { ...f, phase: "done", endsAt: null, leftMs: 0 } : f;
}

/** When it will be done: the end while running, else now plus what's left. */
export function doneAt(f: Focus, now: number): Date {
  return new Date(f.phase === "running" && f.endsAt != null ? f.endsAt : now + f.leftMs);
}

/** 1 when it starts, 0 at the end. */
export function share(f: Focus, now: number): number {
  return f.durationMs ? remaining(f, now) / f.durationMs : 0;
}

/** 1_500_000 -> "25:00"; an hour or more -> "1:05:00". */
export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const KEY = "bb4-island-focus";

function saved(): Focus {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (f && ["idle", "running", "paused", "done"].includes(f.phase) && typeof f.durationMs === "number") return f;
  } catch {
    /* fresh */
  }
  return idle();
}

export interface FocusControl {
  focus: Focus;
  now: number;
  set(ms: number): void;
  start(): void;
  pause(): void;
  reset(): void;
}

/** `onDone`: called once when time is up (also if it ran out while the island was closed). */
export function useFocus(onDone: () => void): FocusControl {
  const [focus, setFocus] = useState(saved);
  const [now, setNow] = useState(() => Date.now());
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(focus));
    } catch {
      /* not remembered */
    }
  }, [focus]);

  useEffect(() => {
    if (focus.phase !== "running") return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      setFocus(f => {
        const next = tick(f, n);
        if (next !== f) doneRef.current();
        return next;
      });
    }, 250);
    return () => clearInterval(t);
  }, [focus.phase]);

  const change = useCallback((fn: (f: Focus, n: number) => Focus) => {
    const n = Date.now();
    setNow(n);
    setFocus(f => fn(f, n));
  }, []);

  return {
    focus,
    now,
    set: ms => change(f => setDuration(f, ms)),
    start: () => change(start),
    pause: () => change(pause),
    reset: () => change(reset),
  };
}
