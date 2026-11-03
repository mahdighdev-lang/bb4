// The island's two eyes: what mood they show, when they blink and where they look. Plain
// functions without timers or the DOM, so they are easy to test; Eyes.tsx runs them.
import type { Mode } from "./state";

export const MOODS = [
  "neutral",
  "happy",
  "love",
  "surprised",
  "curious",
  "suspicious",
  "angry",
  "sad",
  "sleepy",
  "dizzy",
] as const;
export type Mood = (typeof MOODS)[number];

export const MOOD_LABELS: Record<Mood, string> = {
  neutral: "Calm",
  happy: "Happy",
  love: "Love",
  surprised: "Surprised",
  curious: "Curious",
  suspicious: "Suspicious",
  angry: "Angry",
  sad: "Sad",
  sleepy: "Sleepy",
  dizzy: "Dizzy",
};

export const SLEEP_AFTER_MS = 45_000;  // no keyboard or mouse for this long: the eyes doze off
export const POKE_WINDOW_MS = 3_000;   // this many pokes inside this window makes them angry
export const POKES_TO_ANGER = 4;
export const STARTLE_MS = 600;         // one poke: a short surprise

export interface MoodInput {
  now: number;
  mode: Mode;
  lastMoveAt: number;                          // last keyboard or mouse input, anywhere
  pokes: readonly number[];                    // times the eyes were clicked
  override?: { mood: Mood; until: number };    // a mood set on purpose (a reaction, the mood picker)
  watching?: boolean;                          // a song or video is playing: you're there, just still
}

export function decideMood({ now, mode, lastMoveAt, pokes, override, watching = false }: MoodInput): Mood {
  const recent = pokes.filter(t => now - t < POKE_WINDOW_MS);
  if (recent.length >= POKES_TO_ANGER) return "angry";
  if (override && now < override.until) return override.mood;
  if (recent.some(t => now - t < STARTLE_MS)) return "surprised";
  if (mode === "peek") return "happy";
  if (mode === "rest" && !watching && now - lastMoveAt > SLEEP_AFTER_MS) return "sleepy";
  return "neutral";
}

/** While you're busy (working, watching), the little moods the eyes show by themselves are
 *  the cheerful ones, and come more often. */
export const BUSY_FLOURISHES: readonly Mood[] = ["happy", "curious", "happy", "curious", "love"];

export const SHAKE_WINDOW_MS = 1500;
const SHAKE_STROKE_PX = 200;   // each swing at least this long
const SHAKE_TURNS = 6;         // and this many swings: a real shake, never ordinary mouse use

/**
 * Is the mouse being shaken left and right? `samples`: recent cursor positions (x, time),
 * oldest first. Counts full-length swings that turn back within SHAKE_WINDOW_MS.
 */
export function isShaking(samples: readonly { x: number; t: number }[], now: number): boolean {
  const recent = samples.filter(s => now - s.t <= SHAKE_WINDOW_MS);
  let turns = 0, direction = 0, start = recent[0]?.x ?? 0, extreme = start;
  for (const { x } of recent.slice(1)) {
    const d = Math.sign(x - extreme);
    if (d === 0) continue;
    if (direction === 0 || d === direction) {
      direction = d;
      extreme = x;
      continue;
    }
    // turning back: count it if the swing that just ended was long enough
    if (Math.abs(extreme - start) >= SHAKE_STROKE_PX) turns++;
    start = extreme;
    extreme = x;
    direction = d;
  }
  if (Math.abs(extreme - start) >= SHAKE_STROKE_PX) turns++; // the last swing
  return turns >= SHAKE_TURNS;
}

/** Waits a natural, uneven time between blinks; now and then it blinks twice. */
export function nextBlink(random: () => number = Math.random): { delay: number; double: boolean } {
  return { delay: 2200 + random() * 4300, double: random() < 0.18 };
}

export const LOOK_X = 3.6; // how far (in px) the eyes can move towards the cursor
export const LOOK_Y = 2.6;

/** Where the eyes look: towards the cursor, quickly at first, then less the further away it is. */
export function lookAt(eye: { x: number; y: number }, cursor: { x: number; y: number }): { x: number; y: number } {
  return {
    x: LOOK_X * Math.tanh((cursor.x - eye.x) / 260),
    y: LOOK_Y * Math.tanh((cursor.y - eye.y) / 180),
  };
}

/** Little moods the eyes show by themselves now and then, so they never look frozen. */
export const IDLE_FLOURISHES: readonly Mood[] = ["happy", "curious", "suspicious", "happy"];
