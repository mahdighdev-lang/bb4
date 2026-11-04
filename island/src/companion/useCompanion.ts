// The island's side of BB, the companion: what BB should be doing (brain.ts) from what the island
// knows (your last key or mouse move, full screen, music, Tray files), sent to BB's own window,
// plus the music's beat while it dances. While BB is out, the pill's eyes are away too.
import { type RefObject, useEffect, useRef, useState } from "react";
import { bridge } from "../bridge";
import type { Meter } from "../levels";
import { type BBMode, type Errand, decide, isOut } from "./brain";

export const CHECK_MS = 1000; // how often BB's mode is looked at again
export const BEAT_MS = 50;    // how often the bass is looked at while BB dances

export interface CompanionControl {
  mode: BBMode;
  out: boolean;        // BB is out of the notch (its eyes aren't on the pill)
  errand(e: Errand): void;
}

/** A beat: the bass jumping up after a dip. */
export function isBeat(previous: number, now: number): boolean {
  return now > 0.55 && now - previous > 0.18;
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
  const lastInput = useRef(Date.now());
  const errand = useRef<Errand | null>(null);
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
    const next = decide({ ...i, idleMs: Date.now() - lastInput.current, errand: errand.current });
    if (next === sent.current) return;
    sent.current = next;
    setMode(next);
    if (isOut(next)) setOut(true);
    bridge().companion({ mode: next, home: homeRect() });
  };
  const updateRef = useRef(update);
  updateRef.current = update;

  // any key or mouse move: you're there (main.cjs tells the page at most once a second)
  useEffect(() => {
    const seen = () => {
      lastInput.current = Date.now();
      if (sent.current === "away" || sent.current === "dance" || sent.current === "sleep") updateRef.current();
    };
    const offInput = bridge().onInput(seen);
    window.addEventListener("pointermove", seen);
    const t = setInterval(() => updateRef.current(), CHECK_MS);
    const offHome = bridge().onCompanionHome(() => setOut(false));
    const offDone = bridge().onCompanionDone(done => {
      if (errand.current === done) errand.current = null;
      updateRef.current();
    });
    return () => {
      offInput();
      window.removeEventListener("pointermove", seen);
      clearInterval(t);
      offHome();
      offDone();
    };
  }, []);

  // full screen, the island opening, switching it off: BB comes home at once
  useEffect(() => update(), [enabled, concealed, expanded, music]);

  // the song changed while BB was out: it zips to the music controls as if it pressed Next
  const lastSong = useRef(songId);
  useEffect(() => {
    if (songId && lastSong.current && songId !== lastSong.current && (sent.current === "away" || sent.current === "dance")) {
      errand.current = "skip";
      update();
    }
    lastSong.current = songId;
  }, [songId]);

  // the beat, while BB dances: the bass band jumping
  useEffect(() => {
    if (mode !== "dance") return;
    let previous = 0;
    let lastBeat = 0;
    const t = setInterval(() => {
      const bass = meter.current?.shown[0] ?? 0;
      const now = Date.now();
      if (isBeat(previous, bass) && now - lastBeat > 200) {
        lastBeat = now;
        bridge().companionBeat(bass);
      }
      previous = bass;
    }, BEAT_MS);
    return () => clearInterval(t);
  }, [mode, meter]);

  return {
    mode,
    out,
    errand: e => {
      const i = inputs.current;
      if (!i.enabled || i.concealed) return; // not now: nobody to see it, or it's switched off
      errand.current = e;
      update();
    },
  };
}
