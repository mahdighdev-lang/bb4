// The equalizer's arithmetic: from a sound spectrum to six bar heights. No audio APIs in here,
// so it is easy to test; audio.ts feeds it and Equalizer.tsx draws the result.

/** Band edges in Hz: bass, low-mid, mid, upper-mid, presence, treble. Spread like the ear hears. */
export const BAND_EDGES = [40, 100, 250, 600, 1500, 4000, 12000] as const;
export const BANDS = BAND_EDGES.length - 1;

const FLOOR_DB = -90; // quieter than this counts as nothing
const RANGE_DB = 65;

/**
 * Average loudness of each band, 0..1. `db`: the analyser's spectrum in decibels (one value per
 * frequency bin from 0 Hz to half the sample rate).
 */
export function bandLevels(db: Float32Array, sampleRate: number, out = new Float32Array(BANDS)): Float32Array {
  const binHz = sampleRate / 2 / db.length;
  for (let b = 0; b < BANDS; b++) {
    // bin i is the frequency i * binHz; each bin belongs to exactly one band
    const first = Math.max(1, Math.ceil(BAND_EDGES[b] / binHz));
    const last = Math.min(db.length, Math.max(first + 1, Math.ceil(BAND_EDGES[b + 1] / binHz)));
    let power = 0;
    for (let i = first; i < last; i++) power += 10 ** (db[i] / 10);
    const level = 10 * Math.log10(power / (last - first));
    out[b] = Number.isFinite(level) ? Math.min(1, Math.max(0, (level - FLOOR_DB) / RANGE_DB)) : 0;
  }
  return out;
}

export interface Meter {
  shown: Float32Array; // bar heights on screen, 0..1
  peak: number;        // recent loudest level, so quiet songs still fill the bars
  quietFor: number;    // seconds of (near) silence
  loudFor: number;     // seconds of sound in a row
  playing: boolean;    // music (or a video) is on: the bars take the clock's place
}

export const newMeter = (): Meter => ({ shown: new Float32Array(BANDS), peak: 0, quietFor: 0, loudFor: 0, playing: false });

const ATTACK = 0.035;     // s: bars jump up quickly...
const RELEASE = 0.22;     // ...and fall back slowly, so they look lively without flickering
const PEAK_MEMORY = 3;    // s: how long a loud moment keeps the bars from over-filling
const MIN_REFERENCE = 0.3;
const SILENCE = 0.08;
export const SILENT_AFTER = 1.2; // s of silence before the bars give way to the clock
export const PLAYING_AFTER = 0.6; // s of sound before they take the clock's place: a click or a
                                  // notification isn't music

/**
 * Moves the bars one frame (`dt` seconds) towards `raw` band levels. Changes `meter` in place.
 * `ownSound`: the island is making a sound itself right now (its chirps reach the PC's output
 * too); the bars still move, but it doesn't count as music starting.
 */
export function stepMeter(meter: Meter, raw: Float32Array, dt: number, ownSound = false): void {
  let loudest = 0;
  for (let i = 0; i < raw.length; i++) loudest = Math.max(loudest, raw[i]);
  meter.peak = Math.max(loudest, meter.peak * Math.exp(-dt / PEAK_MEMORY));
  const reference = Math.max(meter.peak, MIN_REFERENCE);
  for (let i = 0; i < raw.length; i++) {
    const target = Math.min(1, raw[i] / reference) ** 1.4; // a little contrast between the bars
    const k = 1 - Math.exp(-dt / (target > meter.shown[i] ? ATTACK : RELEASE));
    meter.shown[i] += (target - meter.shown[i]) * k;
  }
  const loud = loudest >= SILENCE;
  meter.quietFor = loud ? 0 : meter.quietFor + dt;
  meter.loudFor = loud && !ownSound ? meter.loudFor + dt : ownSound ? meter.loudFor : 0;
  if (!meter.playing && meter.loudFor >= PLAYING_AFTER) meter.playing = true;
  else if (meter.playing && meter.quietFor >= SILENT_AFTER) meter.playing = false;
}

export const isPlaying = (meter: Meter): boolean => meter.playing;
