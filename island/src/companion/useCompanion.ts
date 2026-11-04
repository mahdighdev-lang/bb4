// The island's side of BB, the companion: what BB should be doing (brain.ts) from what the island
// knows (your last key or mouse move, full screen, music, Tray files), sent to BB's own window,
// plus the music's beat while it dances. While BB is out, the pill's eyes are away too.
import { type RefObject, useEffect, useRef, useState } from "react";
import { bridge } from "../bridge";
import type { Meter } from "../levels";
import { type BBMode, DEMAND_MS, type Errand, PARTY_MS, decide, isOut } from "./brain";

export const CHECK_MS = 1000; // how often BB's mode is looked at again
export const BEAT_MS = 25;    // how often the bass is looked at while BB dances

export interface CompanionControl {
  mode: BBMode;
  out: boolean;        // BB is out of the notch (its eyes aren't on the pill)
  errand(e: Errand): void;
  /** "Dance, BB!": with music BB dances for PARTY_MS; without, it comes out cross wanting some.
   *  Returns which. */
  dance(): "dance" | "demand";
  /** Goes up by one each time the song changes while BB is in the notch (its eyes zip). */
  zips: number;
}

/** How open the equalizer's first (bass) bar must be for a beat: BB bobs when it opens wide. */
export const WIDE = 0.75;
export const MIN_BEAT_MS = 160;

/** A beat: the first bar opening wide, after being less open. */
export function isBeat(previous: number, now: number): boolean {
  return now >= WIDE && previous < WIDE;
}

export function useCompanion({ enabled, concealed, expanded, music, meter, songId }: {
  enabled: boolean;
  concealed: boolean;
  expanded: boolean;
  music: boolean;
  meter: RefObject<Meter>;
  songId: string | null;
}): CompanionControl {
  const [mode, setMode] = useState<BBMode>("home");
  const [out, setOut] = useState(false);
  const [zips, setZips] = useState(0);
  const lastInput = useRef(Date.now());
  const errand = useRef<Errand | null>(null);
  const partyUntil = useRef(0);
  const demandUntil = useRef(0);
  const sent = useRef<BBMode>("home");
  const inputs = useRef({ enabled, concealed, expanded, music });
  inputs.current = { enabled, concealed, expanded, music };

  const homeRect = () => {
    const eyes = document.querySelector<SVGElement>(".island .eyes");
    const r = eyes?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined;
  };

  const update = () => {
    const i = inputs.current;
    const now = Date.now();
    const next = decide({ ...i, idleMs: now - lastInput.current, errand: errand.current,
      party: now < partyUntil.current && i.music, demand: now < demandUntil.current });
    if (next === sent.current) return;
    sent.current = next;
    setMode(next);
    if (isOut(next)) setOut(true);
    bridge().companion({ mode: next, home: homeRect() });
  };
  const updateRef = useRef(update);
  updateRef.current = update;

  // any key or mouse move: you're there. Only Windows' own last-input time counts (main.cjs tells
  // the page at most once a second): the page's pointer events also come when a window appears
  // over the island (BB's own, coming out), which brought BB straight home again, over and over.
  useEffect(() => {
    const seen = () => {
      lastInput.current = Date.now();
      if (sent.current === "away" || sent.current === "dance" || sent.current === "sleep") updateRef.current();
    };
    const offInput = bridge().onInput(seen);
    const t = setInterval(() => updateRef.current(), CHECK_MS);
    const offHome = bridge().onCompanionHome(() => setOut(false));
    const offDone = bridge().onCompanionDone(done => {
      if (errand.current === done) errand.current = null;
      updateRef.current();
    });
    return () => {
      offInput();
      clearInterval(t);
      offHome();
      offDone();
    };
  }, []);

  // full screen, the island opening, switching it off: BB comes home at once
  useEffect(() => update(), [enabled, concealed, expanded, music]);

  // the song changed while BB was out: it zips to the music controls as if it pressed Next. The
  // player reports no song for a moment between two, so the last real one is remembered across it.
  const lastSong = useRef(songId);
  useEffect(() => {
    if (!songId) return;
    if (lastSong.current && songId !== lastSong.current) {
      if (sent.current === "away" || sent.current === "dance") {
        errand.current = "skip";
        update();
      } else if (sent.current === "home" && inputs.current.enabled) {
        setZips(n => n + 1); // in the notch: its eyes zip as if it pressed Next
      }
    }
    lastSong.current = songId;
  }, [songId]);

  // the beat, while BB dances: each time the equalizer's first bar opens wide
  useEffect(() => {
    if (mode !== "dance") return;
    let previous = 0;
    let lastBeat = 0;
    const t = setInterval(() => {
      const bass = meter.current?.shown[0] ?? 0;
      const now = performance.now();
      if (isBeat(previous, bass) && now - lastBeat >= MIN_BEAT_MS) {
        lastBeat = now;
        bridge().companionBeat({ strength: bass, interval: 0, predicted: false });
      }
      previous = bass;
    }, BEAT_MS);
    return () => clearInterval(t);
  }, [mode, meter]);

  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  return {
    mode,
    out,
    zips,
    dance: () => {
      const now = Date.now();
      const music = inputs.current.music;
      // a new press replaces the last one: music now means dancing, even if BB was still cross
      partyUntil.current = music ? now + PARTY_MS : 0;
      demandUntil.current = music ? 0 : now + DEMAND_MS;
      update();
      clearTimeout(later.current); // home (or back to what it did) right when it's over
      later.current = setTimeout(() => updateRef.current(), (music ? PARTY_MS : DEMAND_MS) + 50);
      return music ? "dance" : "demand";
    },
    errand: e => {
      const i = inputs.current;
      if (!i.enabled || i.concealed) return; // not now: nobody to see it, or it's switched off
      errand.current = e;
      update();
    },
  };
}
