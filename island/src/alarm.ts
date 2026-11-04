// The alarm (Focus page → Alarm): a time of day, once or on chosen weekdays, with a 5-minute snooze.
// Plain functions over its state (tested in alarm.test.ts) and a hook that watches the clock and
// remembers it on this PC. It rings only while the island runs.
import { useCallback, useEffect, useRef, useState } from "react";

export interface Alarm {
  on: boolean;
  hour: number;               // 0..23
  minute: number;             // 0..59
  days: number[];             // 0 = Sunday .. 6; empty: once, at the next such time
  snoozeUntil: number | null; // ms since 1970
}

export const SNOOZE_MS = 5 * 60_000;
export const RING_FOR_MS = 60_000; // it gives up after a minute
export const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const defaultAlarm = (): Alarm => ({ on: false, hour: 7, minute: 0, days: [], snoozeUntil: null });

/** The next time it rings at or after `now` (a snooze first), or null when it's off. */
export function nextRing(a: Alarm, now: number): number | null {
  if (!a.on) return null;
  if (a.snoozeUntil != null && a.snoozeUntil >= now) return a.snoozeUntil;
  const d = new Date(now);
  for (let i = 0; i <= 7; i++) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, a.hour, a.minute, 0, 0);
    if (at.getTime() < now) continue;
    if (a.days.length && !a.days.includes(at.getDay())) continue;
    return at.getTime();
  }
  return null;
}

/** Does it ring between the last check (exclusive) and now (inclusive)? */
export function isDue(a: Alarm, lastCheck: number, now: number): boolean {
  const at = nextRing(a, lastCheck + 1);
  return at != null && at <= now;
}

/** After it rang (stopped or given up): a one-off alarm turns itself off; a snooze is over. */
export const afterRing = (a: Alarm): Alarm => ({ ...a, on: a.days.length > 0, snoozeUntil: null });

export const snooze = (a: Alarm, now: number): Alarm => ({ ...a, snoozeUntil: now + SNOOZE_MS });

export function toggleDay(a: Alarm, day: number): Alarm {
  const days = a.days.includes(day) ? a.days.filter(d => d !== day) : [...a.days, day].sort();
  return { ...a, days, snoozeUntil: null };
}

/** "in 7 h 20 min" / "in 5 min" / "in less than a minute". */
export function ringsIn(ms: number): string {
  const m = Math.ceil(ms / 60_000);
  if (m <= 1) return ms < 60_000 ? "in less than a minute" : "in 1 min";
  const h = Math.floor(m / 60), rest = m % 60;
  return h ? `in ${h} h${rest ? ` ${rest} min` : ""}` : `in ${m} min`;
}

/** "Every day", "Weekdays", "Weekends", "Mon, Wed", or "Once". */
export function repeatLabel(days: number[]): string {
  const s = [...days].sort().join("");
  if (!days.length) return "Once";
  if (s === "0123456") return "Every day";
  if (s === "12345") return "Weekdays";
  if (s === "06") return "Weekends";
  return [...days].sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)).map(d => DAY_NAMES[d].slice(0, 3)).join(", ");
}

const KEY = "bb4-island-alarm";

function saved(): Alarm {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (a && typeof a.on === "boolean" && Number.isInteger(a.hour) && Number.isInteger(a.minute) && Array.isArray(a.days)) {
      return { ...defaultAlarm(), ...a };
    }
  } catch {
    /* fresh */
  }
  return defaultAlarm();
}

export interface AlarmControl {
  alarm: Alarm;
  now: number;
  ringing: boolean;
  set(hour: number, minute: number): void;
  toggle(): void;
  toggleDay(day: number): void;
  stop(): void;
  snooze(): void;
}

/** `onRing(true)` when it starts ringing, `onRing(false)` when it stops (or gives up). */
export function useAlarm(onRing: (ringing: boolean) => void): AlarmControl {
  const [alarm, setAlarm] = useState(saved);
  const [now, setNow] = useState(() => Date.now());
  const [ringingSince, setRingingSince] = useState<number | null>(null);
  const ringRef = useRef(onRing);
  ringRef.current = onRing;
  const lastCheck = useRef(Date.now());

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(alarm));
    } catch {
      /* not remembered */
    }
  }, [alarm]);

  const ring = (on: boolean) => {
    setRingingSince(on ? Date.now() : null);
    ringRef.current(on);
  };

  useEffect(() => {
    if (!alarm.on && ringingSince == null) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (ringingSince != null) {
        if (n - ringingSince >= RING_FOR_MS) {
          setAlarm(afterRing);
          ring(false);
        }
      } else if (isDue(alarm, lastCheck.current, n)) {
        ring(true);
      }
      lastCheck.current = n;
    }, 1000);
    return () => clearInterval(t);
  }, [alarm, ringingSince]);

  const change = useCallback((fn: (a: Alarm) => Alarm) => {
    setNow(Date.now());
    lastCheck.current = Date.now();
    setAlarm(fn);
  }, []);

  return {
    alarm,
    now,
    ringing: ringingSince != null,
    set: (hour, minute) => change(a => ({ ...a, hour, minute, on: true, snoozeUntil: null })),
    toggle: () => change(a => ({ ...a, on: !a.on, snoozeUntil: null })),
    toggleDay: day => change(a => toggleDay(a, day)),
    stop: () => {
      change(afterRing);
      ring(false);
    },
    snooze: () => {
      change(a => snooze(a, Date.now()));
      ring(false);
    },
  };
}
