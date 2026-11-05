// The island's voice: little droid chirps, made on the fly with Web Audio (no sound files).
// Every sound is a short list of "chirps": one tone gliding from one pitch to another, sometimes
// with a warble. The lists are plain data (tested in sound.test.ts); play() turns them into sound.
import type { Mode } from "./state";

export interface Chirp {
  at: number;       // seconds after the sound starts
  from: number;     // Hz at the start of the glide
  to: number;       // Hz at the end
  dur: number;      // seconds
  gain?: number;    // 0..1 before the master volume (default 0.16)
  wobble?: number;  // warble depth in cents (the droid "trill")
  type?: OscillatorType;
}

/** Droid chatter: a quick run of chirps at random pitches, ending on a rising one (it sounds pleased). */
export function chatter(random: () => number = Math.random, count = 5 + Math.floor(random() * 3)): Chirp[] {
  const chirps: Chirp[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const from = 900 + random() * 1300;
    const up = last || random() < 0.6;
    const to = up ? from * (1.25 + random() * 0.5) : from * (0.6 + random() * 0.2);
    const dur = last ? 0.13 : 0.045 + random() * 0.05;
    chirps.push({ at, from, to, dur, wobble: random() < 0.4 ? 35 : 0, gain: 0.19 });
    at += dur + 0.018 + random() * 0.04;
  }
  return chirps;
}

export const SOUNDS = {
  // the island itself
  open: [{ at: 0, from: 1100, to: 1700, dur: 0.06, gain: 0.12 }],
  close: [{ at: 0, from: 1500, to: 950, dur: 0.06, gain: 0.1 }],
  expand: [
    { at: 0, from: 900, to: 1300, dur: 0.05 },
    { at: 0.06, from: 1400, to: 2100, dur: 0.07, wobble: 30 },
  ],
  collapse: [
    { at: 0, from: 1800, to: 1300, dur: 0.05 },
    { at: 0.06, from: 1200, to: 800, dur: 0.08 },
  ],
  hide: [{ at: 0, from: 1300, to: 480, dur: 0.16, gain: 0.1 }],
  reveal: [{ at: 0, from: 600, to: 1500, dur: 0.12, gain: 0.12 }],
  tick: [{ at: 0, from: 2400, to: 2200, dur: 0.025, gain: 0.06 }],
  hover: [{ at: 0, from: 3200, to: 3000, dur: 0.014, gain: 0.03 }], // the faintest tap, passing over a number
  // the eyes
  poke: [
    { at: 0, from: 700, to: 1050, dur: 0.05, gain: 0.18 },
    { at: 0.05, from: 1050, to: 620, dur: 0.06, gain: 0.18 },
  ],
  neutral: [{ at: 0, from: 1200, to: 1250, dur: 0.06, gain: 0.1 }],
  happy: [
    { at: 0, from: 1000, to: 1400, dur: 0.05 },
    { at: 0.07, from: 1200, to: 1700, dur: 0.05 },
    { at: 0.14, from: 1400, to: 2200, dur: 0.08, wobble: 25 },
  ],
  love: [
    { at: 0, from: 1000, to: 1250, dur: 0.12 },
    { at: 0.15, from: 1250, to: 1650, dur: 0.2, wobble: 25 },
  ],
  surprised: [{ at: 0, from: 800, to: 2600, dur: 0.12 }],
  curious: [
    { at: 0, from: 1000, to: 1350, dur: 0.08 },
    { at: 0.11, from: 1100, to: 1850, dur: 0.11 },
  ],
  suspicious: [{ at: 0, from: 620, to: 560, dur: 0.26, wobble: 20, gain: 0.1 }],
  angry: [
    { at: 0, from: 230, to: 180, dur: 0.2, type: "sawtooth", wobble: 120, gain: 0.09 },
    { at: 0.23, from: 270, to: 150, dur: 0.22, type: "sawtooth", wobble: 150, gain: 0.09 },
  ],
  sad: [
    { at: 0, from: 900, to: 720, dur: 0.18, wobble: 40 },
    { at: 0.21, from: 700, to: 420, dur: 0.36, wobble: 60 },
  ],
  sleepy: [{ at: 0, from: 700, to: 300, dur: 0.6, gain: 0.08, wobble: 15 }], // a yawn
  dizzy: [ // a wobbling slide down, then a woozy little loop back up
    { at: 0, from: 1500, to: 600, dur: 0.38, wobble: 140, gain: 0.12 },
    { at: 0.4, from: 600, to: 900, dur: 0.22, wobble: 90, gain: 0.1 },
  ],
  wake: [
    { at: 0, from: 500, to: 1800, dur: 0.1 },
    { at: 0.12, from: 1600, to: 2000, dur: 0.06 },
  ],
  // notifications (part 9 and the chat use these)
  error: [
    { at: 0, from: 1200, to: 900, dur: 0.12 },
    { at: 0.15, from: 900, to: 480, dur: 0.32, wobble: 50 },
  ],
  attention: [
    { at: 0, from: 1600, to: 2100, dur: 0.06 },
    { at: 0.11, from: 1600, to: 2100, dur: 0.06 },
  ],
} satisfies Record<string, Chirp[]>;

export type SoundName = keyof typeof SOUNDS | "done";

/** The sound for the island changing from one mode to another, if any. */
export function soundForTransition(from: Mode, to: Mode): SoundName | null {
  if (from === to) return null;
  if (to === "hidden") return "hide";
  if (from === "hidden") return "reveal";
  if (to === "expanded") return "expand";
  if (from === "expanded") return "collapse";
  if (to === "peek") return "open";
  return "close";
}

/** The same sound again within this many ms is skipped (a pointer wobbling on the edge). */
const MIN_GAP_MS: Partial<Record<SoundName, number>> = { open: 220, close: 220, tick: 40, hover: 45 };

// ---------- settings: on/off, volume and Silent, remembered on this PC ----------

export interface SoundSettings {
  on: boolean;
  volume: number;  // 0..1
  silent: boolean; // Settings → Silent: no chirps and no voice at all (the alarm still rings)
}

const KEY = "bb4-island-sound";
let settings: SoundSettings = { on: true, volume: 0.6, silent: false };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
  if (saved && typeof saved.on === "boolean" && typeof saved.volume === "number") {
    settings = { on: saved.on, volume: saved.volume, silent: saved.silent === true }; // saved before Silent: off
  }
} catch {
  /* private mode or bad data: keep the defaults */
}
const listeners = new Set<(s: SoundSettings) => void>();

export function soundSettings(): SoundSettings {
  return settings;
}

export function setSoundSettings(next: Partial<SoundSettings>): void {
  settings = { ...settings, ...next, volume: Math.min(1, Math.max(0, next.volume ?? settings.volume)) };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* not remembered, still applied */
  }
  if (master && ctx) master.gain.setTargetAtTime(settings.volume * MASTER, ctx.currentTime, 0.02);
  listeners.forEach(l => l(settings));
}

export function onSoundSettings(listener: (s: SoundSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------- playing ----------

const MASTER = 0.55;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const lastPlayed = new Map<SoundName, number>();

function audio(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof AudioContext === "undefined") return null; // tests, very old browsers
  ctx = new AudioContext();
  const soften = ctx.createBiquadFilter(); // takes the harsh edge off, like a small speaker
  soften.type = "lowpass";
  soften.frequency.value = 4200;
  const limit = ctx.createDynamicsCompressor();
  master = ctx.createGain();
  master.gain.value = settings.volume * MASTER;
  master.connect(soften).connect(limit).connect(ctx.destination);
  return ctx;
}

function voice(ac: AudioContext, out: AudioNode, start: number, c: Chirp) {
  const end = start + c.dur;
  const env = ac.createGain();
  const peak = c.gain ?? 0.16;
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(peak, start + 0.006);
  env.gain.setValueAtTime(peak, Math.max(start + 0.006, end - c.dur * 0.35));
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  env.connect(out);

  // a main tone plus a quiet octave above it: rounder and more "droid" than a bare sine
  for (const [mult, loudness, type] of [[1, 1, c.type ?? "sine"], [2, 0.18, "triangle"]] as const) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(c.from * mult, start);
    osc.frequency.exponentialRampToValueAtTime(c.to * mult, end);
    if (c.wobble) {
      const lfo = ac.createOscillator();
      const depth = ac.createGain();
      lfo.frequency.value = 26;
      depth.gain.value = c.wobble;
      lfo.connect(depth).connect(osc.detune);
      lfo.start(start);
      lfo.stop(end);
    }
    const level = ac.createGain();
    level.gain.value = loudness;
    osc.connect(level).connect(env);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

/** Plays a sound, unless sounds are off or BB is silent. `alarm`: the alarm calling out, which
 *  still rings while silent (like a phone's alarm on silent), though not with sounds off. */
export function play(name: SoundName, { alarm = false }: { alarm?: boolean } = {}): void {
  if (!settings.on || (settings.silent && !alarm)) return;
  const now = Date.now();
  const gap = MIN_GAP_MS[name] ?? 60;
  if (now - (lastPlayed.get(name) ?? 0) < gap) return;
  lastPlayed.set(name, now);
  const ac = audio();
  if (!ac || !master) return;
  if (ac.state === "suspended") void ac.resume();
  const chirps = name === "done" ? chatter() : SOUNDS[name];
  const t0 = ac.currentTime + 0.01;
  for (const c of chirps) voice(ac, master, t0 + c.at, c);
}
