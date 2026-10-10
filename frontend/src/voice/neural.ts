/** Playback of locally synthesised speech, sentence by sentence.
 *
 *  While sentence N plays, sentence N+1 is already being generated, so a long
 *  answer starts after the first sentence rather than after the whole text. */

import { api } from "../api";
import { speakable } from "./speech";

/** Split on sentence ends; keep chunks short enough for one synthesis request. */
export function splitSentences(text: string, maxLen = 380): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [clean];
  const out: string[] = [];
  for (const raw of parts) {
    let s = raw.trim();
    while (s.length > maxLen) {
      // Break an over-long sentence at the last comma/space before the limit.
      let cut = s.lastIndexOf(", ", maxLen);
      if (cut < maxLen / 3) cut = s.lastIndexOf(" ", maxLen);
      if (cut <= 0) cut = maxLen;
      out.push(s.slice(0, cut + 1).trim());
      s = s.slice(cut + 1).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

export interface Playback {
  /** Resolves with null when finished or cancelled, or an error message. */
  done: Promise<string | null>;
  cancel: () => void;
}

export function speakNeural(text: string, voice?: string): Playback {
  const sentences = splitSentences(speakable(text));
  const ctl = new AbortController();
  let audio: HTMLAudioElement | null = null;
  let cancelled = false;

  const fetchAt = (i: number): Promise<Blob> | null =>
    i < sentences.length ? api.speakAudio(sentences[i], voice, ctl.signal) : null;

  const play = (blob: Blob): Promise<void> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      audio = a;
      const finish = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      a.onended = finish;
      a.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("The audio couldn't be played."));
      };
      a.play().catch((e: unknown) => {
        URL.revokeObjectURL(url);
        reject(e instanceof Error ? e : new Error("The audio couldn't be played."));
      });
    });

  const run = async (): Promise<string | null> => {
    if (sentences.length === 0) return null;
    let next = fetchAt(0);
    for (let i = 0; i < sentences.length && !cancelled; i++) {
      const blob = await next!;
      if (cancelled) break;
      next = fetchAt(i + 1); // generate the next sentence while this one plays
      next?.catch(() => undefined); // a failure is reported when we reach it
      await play(blob);
    }
    return null;
  };

  const done = run().catch((e: unknown) => {
    if (cancelled || (e instanceof DOMException && e.name === "AbortError")) return null;
    return e instanceof Error ? e.message : "Couldn't speak that.";
  });

  return {
    done,
    cancel: () => {
      cancelled = true;
      ctl.abort();
      const a = audio as HTMLAudioElement | null;
      if (a) {
        a.pause();
        a.onended?.(new Event("ended"));
      }
    },
  };
}
