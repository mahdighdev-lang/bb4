// What's playing on the PC, as BB4's backend reports it (backend/bb4/media), and the controls.
import { useEffect, useState } from "react";
import { bridge } from "./bridge";

export type MediaAction = "play" | "pause" | "toggle" | "next" | "previous" | "seek";

/** Same fields as the backend's MediaState. */
export interface MediaState {
  app: string;
  app_name: string;
  title: string;
  artist: string;
  album: string;
  playing: boolean;
  position_ms: number | null;
  duration_ms: number | null;
  measured_at: number; // unix seconds
  track_id: string;
  has_cover: boolean;
}

export interface MediaUpdate {
  state: MediaState | null;
  cover: string | null; // data: URL
}

/** Where the song is at `nowMs` (ms since 1970): while playing it counts on from the last report. */
export function positionAt(state: MediaState, nowMs: number): number | null {
  if (state.position_ms == null) return null;
  const moved = state.playing ? nowMs - state.measured_at * 1000 : 0;
  const pos = state.position_ms + Math.max(0, moved);
  return Math.max(0, state.duration_ms ? Math.min(pos, state.duration_ms) : pos);
}

/** 83_000 → "1:23"; an hour or more → "1:02:03". */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The state right after `action`, shown at once; the backend confirms within a second. */
export function optimistic(state: MediaState, action: MediaAction, nowMs: number, positionMs?: number): MediaState {
  const here = positionAt(state, nowMs);
  const now = nowMs / 1000;
  switch (action) {
    case "toggle":
    case "play":
    case "pause": {
      const playing = action === "toggle" ? !state.playing : action === "play";
      return { ...state, playing, position_ms: here, measured_at: now };
    }
    case "seek":
      return positionMs == null ? state : { ...state, position_ms: positionMs, measured_at: now };
    default:
      return state; // next/previous: wait for the new song
  }
}

export interface Media extends MediaUpdate {
  control(action: MediaAction, positionMs?: number): void;
}

export function useMedia(): Media {
  const [update, setUpdate] = useState<MediaUpdate>({ state: null, cover: null });

  useEffect(() => {
    let live = true;
    void bridge().mediaNow().then(u => {
      if (live && u) setUpdate(current => (current.state ? current : u));
    });
    const off = bridge().onMedia(setUpdate);
    return () => {
      live = false;
      off();
    };
  }, []);

  return {
    ...update,
    control(action, positionMs) {
      setUpdate(current =>
        current.state ? { ...current, state: optimistic(current.state, action, Date.now(), positionMs) } : current,
      );
      void bridge().mediaControl(action, positionMs);
    },
  };
}
