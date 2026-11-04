// Finding the beat BB dances to, from the equalizer's bass band (levels.ts), looked at 40 times a
// second while BB dances. A beat is the bass jumping clearly above how loud it has been lately
// (so loud and quiet songs both work); the time between beats gives the tempo, which also keeps
// the groove going through a soft beat or two.

export interface Beat {
  strength: number;    // 0..1, how hard it hit
  interval: number;    // ms between beats, as learned so far
  predicted: boolean;  // not heard, but due (the tempo carries on)
}

export const MIN_GAP_MS = 250;   // no more than 240 beats a minute
export const MAX_GAP_MS = 1100;  // no fewer than ~55
const WINDOW_MS = 1500;          // "lately": how far back the loudness is remembered

export class BeatTracker {
  private history: { t: number; v: number }[] = [];
  private previous = 0;
  private lastBeat = -Infinity;
  private heardBeats = 0;
  interval = 500; // 120 a minute until the song says otherwise

  /** Feeds one bass level (0..1) at time `t` (ms); returns a beat if this is one. */
  feed(v: number, t: number): Beat | null {
    this.history.push({ t, v });
    while (this.history.length && t - this.history[0].t > WINDOW_MS) this.history.shift();
    const n = this.history.length;
    const mean = this.history.reduce((s, h) => s + h.v, 0) / n;
    const spread = Math.sqrt(this.history.reduce((s, h) => s + (h.v - mean) ** 2, 0) / n);
    const rising = v > this.previous;
    this.previous = v;
    const gap = t - this.lastBeat;

    const heard = rising && v > 0.22 && v > mean + Math.max(0.06, 1.1 * spread) && gap > Math.max(MIN_GAP_MS, this.interval * 0.55);
    if (heard) {
      if (gap >= MIN_GAP_MS && gap <= MAX_GAP_MS * 2.2) {
        // a gap of about two beats is one missed beat; learn the tempo slowly so one odd hit
        // doesn't throw the dance off
        const beats = Math.max(1, Math.round(gap / this.interval));
        const one = gap / beats;
        if (one >= MIN_GAP_MS && one <= MAX_GAP_MS) this.interval += (one - this.interval) * (this.heardBeats < 4 ? 0.5 : 0.2);
      }
      this.lastBeat = t;
      this.heardBeats++;
      return { strength: Math.min(1, Math.max(0.2, (v - mean) / 0.4 + 0.3)), interval: this.interval, predicted: false };
    }
    // the tempo is known and a beat is due but wasn't heard: keep the groove
    if (this.heardBeats >= 4 && gap > this.interval * 1.12 && gap < this.interval * 3 && mean > 0.15) {
      this.lastBeat = t - (gap - this.interval);
      return { strength: 0.35, interval: this.interval, predicted: true };
    }
    return null;
  }
}
