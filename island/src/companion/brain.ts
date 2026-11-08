// What BB, the companion, is doing (part 13 of docs/plans/island.md). BB lives in the notch as the
// island's eyes; it leaves only when you're away, to dance while music plays, or to carry a file.
// Pure, so it's tested on its own; useCompanion.ts feeds it and the companion window shows it.

/** One-off trips: a file from the phone (BB fetches it), a file to the phone (BB takes it off),
 *  and the song changing while BB is out (BB zips to the music controls as if it pressed Next). */
export type Errand = "fetch" | "send" | "skip";
export type BBMode = "home" | "away" | "dance" | "sleep" | "demand" | Errand;

export const PARTY_MS = 10_000;  // "Dance, BB!": how long BB dances for you
export const DEMAND_MS = 3_500;  // ...or, with no music, how long it stays out asking for some

export const AWAY_MS = 90_000;      // no keyboard or mouse for this long: BB goes for a fly
export const SLEEP_MS = 10 * 60_000; // ...and after this, without music, lands and sleeps

export interface BrainInput {
  enabled: boolean;   // Settings → "BB flies around when you're away"
  concealed: boolean; // something is full screen (a game, a video): BB stays out of the way
  expanded: boolean;  // you have the island open
  idleMs: number;     // since your last key or mouse move
  music: boolean;     // something is playing (the equalizer hears it)
  dances?: boolean;   // Settings → "Dances to music" (default on); off: music changes nothing
  errand: Errand | null;
  party: boolean;     // you pressed "Dance, BB!" and music plays: it dances even while you're there
  demand: boolean;    // you pressed it with no music: BB comes out cross, wanting some
}

export function decide(i: BrainInput): BBMode {
  if (!i.enabled || i.concealed) return "home";
  if (i.errand) return i.errand; // a file is on its way: BB goes even while you work
  if (i.demand) return "demand";
  if (i.party) return "dance";
  if (i.expanded) return "home";
  const dancing = i.music && i.dances !== false;
  if (i.idleMs >= SLEEP_MS && !dancing) return "sleep";
  if (i.idleMs >= AWAY_MS) return dancing ? "dance" : "away";
  return "home";
}

/** BB is out of the notch (its eyes aren't on the pill meanwhile). */
export const isOut = (mode: BBMode) => mode !== "home";
