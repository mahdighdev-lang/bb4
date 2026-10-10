/** One way to make BB4 speak: prefer the local neural voice, fall back to an
 *  offline system voice, and otherwise stay silent (never a cloud voice). */

import type { TtsStatus } from "../types";
import { speakNeural, type Playback } from "./neural";
import { hasOfflineVoice, speak as speakSystem, stopSpeaking, ttsSupported } from "./speech";

export type TalkKind = "neural" | "system" | "none";

export function talkKind(info: TtsStatus | null): TalkKind {
  if (info?.available && info.voices.length > 0) return "neural";
  if (ttsSupported() && hasOfflineVoice()) return "system";
  return "none";
}

let active: Playback | null = null;

export function stopTalking(): void {
  active?.cancel();
  active = null;
  stopSpeaking();
}

export interface Talk {
  started: boolean;
  /** null = finished (or stopped); a string = what went wrong. */
  done: Promise<string | null>;
}

export function talk(text: string, info: TtsStatus | null, voice?: string): Talk {
  stopTalking();
  const kind = talkKind(info);
  if (kind === "neural") {
    const p = speakNeural(text, voice ?? info?.current ?? undefined);
    active = p;
    return {
      started: true,
      done: p.done.finally(() => {
        if (active === p) active = null;
      }),
    };
  }
  if (kind === "system") {
    const r = speakSystem(text);
    return { started: r.started, done: r.done.then(() => null) };
  }
  return { started: false, done: Promise.resolve(null) };
}
