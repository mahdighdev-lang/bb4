// What BB, the companion, is doing (part 13 of docs/plans/island.md). BB lives in the notch as the
// island's eyes; it leaves only when you're away, to dance while music plays, or to carry a file.
// Pure, so it's tested on its own; useCompanion.ts feeds it and the companion window shows it.

/** One-off trips: a file from the phone (BB fetches it), a file to the phone (BB takes it off),
 *  and the song changing while BB is out (BB zips to the music controls as if it pressed Next). */
export type Errand = "fetch" | "send" | "skip";
export type BBMode = "home" | "away" | "dance" | "sleep" | Errand;

export const AWAY_MS = 90_000;      // no keyboard or mouse for this long: BB goes for a fly
export const SLEEP_MS = 10 * 60_000; // ...and after this, without music, lands and sleeps

export interface BrainInput {
  enabled: boolean;   // Settings → "BB flies around when you're away"
  concealed: boolean; // something is full screen (a game, a video): BB stays out of the way
  expanded: boolean;  // you have the island open
  idleMs: number;     // since your last key or mouse move
  music: boolean;     // something is playing (the equalizer hears it)
  errand: Errand | null;
}

export function decide(i: BrainInput): BBMode {
  if (!i.enabled || i.concealed) return "home";
  if (i.errand) return i.errand; // a file is on its way: BB goes even while you work
  if (i.expanded) return "home";
  if (i.idleMs >= SLEEP_MS && !i.music) return "sleep";
  if (i.idleMs >= AWAY_MS) return i.music ? "dance" : "away";
  return "home";
}

/** BB is out of the notch (its eyes aren't on the pill meanwhile). */
export const isOut = (mode: BBMode) => mode !== "home";
