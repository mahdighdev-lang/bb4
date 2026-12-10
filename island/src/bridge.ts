// The calls electron/preload.cjs offers. In a plain browser (npm run dev) or in tests they do nothing.
import type { MediaAction, MediaUpdate } from "./media";
import { shortcutLabel as label } from "./platform";

export interface Point {
  x: number;
  y: number;
}

export interface ApiResult<T> {
  ok: boolean;
  status: number; // 0: BB4 not reachable
  data?: T | null;
}

export type PowerAction = "sleep" | "hibernate" | "restart" | "shutdown";

export interface Clip {
  text: string;
  at: number; // when it was copied (ms since 1970)
}

export interface AppBehind {
  image: string; // data URL
  x: number;     // where it sits in the island's window, CSS px
  y: number;
  width: number;
  height: number;
}

export interface Usage {
  cpu: number | null; // 0..1; null the first time (nothing to compare with yet)
  memory: number;     // 0..1
  memoryTotal: number; // bytes
}

/** macOS: the camera notch the island grows out of, in CSS px (electron/mac.cjs). */
export interface Notch {
  top: number;   // its height: every shape gets this much more on top, the content sits below it
  width: number; // the resting pill is at least this wide (plus a margin), so no notch shows beside it
}

export interface IslandConfig {
  shortcut: string;    // Electron accelerator, e.g. "Control+Alt+A"
  keepHidden: boolean; // hide like in full screen all the time; only the shortcut shows the island
  platform?: string;   // "win32" (also when missing), "darwin"...
  audioDevice?: string; // macOS: measure this input device (e.g. "BlackHole") instead of the Mac's sound
  notch?: Notch | null; // macOS with a notch: draw around it
}

export interface IslandBridge {
  setInteractive(on: boolean): void;
  setFocused(on: boolean): void;
  /** The cursor anywhere on screen, relative to the island's window. Returns an unsubscribe. */
  onCursor(listener: (cursor: Point) => void): () => void;
  /** An app went full screen on the island's monitor (true) or left it (false). */
  onFullScreen(listener: (on: boolean) => void): () => void;
  onShortcut(listener: () => void): () => void;
  /** Back from sleep or hibernation (after you signed in, if the PC was locked). */
  onWake(listener: () => void): () => void;
  /** BB, the companion: what it does now, and its home (the eyes' centre on the pill, page px). */
  companion(state: { mode: string; home?: { x: number; y: number }; end?: { x: number; y: number } }): void;
  companionBeat(beat: { strength: number; interval: number; predicted: boolean }): void;
  onCompanionHome(listener: () => void): () => void;
  onCompanionDone(listener: (errand: string) => void): () => void;
  config(): IslandConfig;
  /** macOS: the notch changed (another main screen, a different resolution). */
  onNotch?(listener: (notch: Notch | null) => void): () => void;
  onMedia(listener: (update: MediaUpdate) => void): () => void;
  mediaNow(): Promise<MediaUpdate>;
  mediaControl(action: MediaAction, positionMs?: number): Promise<boolean>;
  setLyrics(enabled: boolean): Promise<boolean>;
  /** The wallpaper under the island's window (data URL), for the glass look. */
  wallpaper(): Promise<string | null>;
  /** BB4's API, only the island's paths (electron/main.cjs). */
  api<T = unknown>(method: "GET" | "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<ApiResult<T>>;
  usage(): Promise<Usage>;
  power(action: PowerAction): Promise<"ok" | "off" | "failed" | "refused">;
  /** Quit BB4: BB4 stops, then the island closes ("ok"); "failed" if BB4 wouldn't stop. */
  quit(): Promise<"ok" | "failed">;
  /** Start with Windows / Start at login (macOS). */
  autostart(on?: boolean): Promise<{ available: boolean; on: boolean }>;
  /** BB4's voice: a recording in (transcribe), or text in and speech out (speak). */
  apiAudio(
    path: "/api/voice/transcribe" | "/api/voice/speak",
    payload: { bytes: Uint8Array; contentType: string } | { json: unknown },
  ): Promise<ApiResult<unknown> & { contentType?: string; bytes?: Uint8Array }>;
  /** The part of the app in front under the island's window (for "App behind" glass). */
  appBehind(): Promise<AppBehind | null>;
  onFrontChanged(listener: () => void): () => void;
  /** You used the keyboard or mouse (at most once a second). */
  onInput(listener: () => void): () => void;
  /** The last copied texts, newest first, in memory only (electron/main.cjs). */
  clips(): Promise<Clip[]>;
  onClips(listener: (clips: Clip[]) => void): () => void;
  copyClip(text: string): Promise<boolean>;
  /** Asks where to save the note (Windows' Save dialog) and writes it there as a text file. */
  saveNote(text: string): Promise<{ ok: boolean; path?: string; cancelled?: boolean }>;
  /** Tray: files on this PC to offer the phone (Windows' Open dialog); [] if none picked. */
  trayPick(): Promise<string[]>;
  /** Tray: shows a file from the phone in its folder (by name, in Downloads\BB4), or that folder. */
  trayOpen(name: string, folderOnly: boolean): Promise<boolean>;
  /** Tray: opens Windows' Quick Share (AirDrop on a Mac). */
  quickShare(): Promise<boolean>;
  forgetClip(text?: string): Promise<Clip[]>;
  setHideMaximized(on: boolean): void;
  accentColor(): Promise<string | null>;
  /** Opens BB4's full page in the default browser. */
  /** Keeps one of the island's settings on disk at once (persist.ts). */
  saveSetting(key: string, value: string | null): void;
}

declare global {
  interface Window {
    bb4Island?: IslandBridge;
  }
}

const offline: IslandBridge = {
  setInteractive() {},
  setFocused() {},
  onCursor: () => () => {},
  onFullScreen: () => () => {},
  onShortcut: () => () => {},
  onWake: () => () => {},
  companion() {},
  companionBeat() {},
  onCompanionHome: () => () => {},
  onCompanionDone: () => () => {},
  config: () => ({ shortcut: "Control+Alt+A", keepHidden: false }),
  onNotch: () => () => {},
  onMedia: () => () => {},
  mediaNow: async () => ({ state: null, cover: null }),
  mediaControl: async () => false,
  setLyrics: async () => false,
  wallpaper: async () => null,
  api: async () => ({ ok: false, status: 0 }),
  usage: async () => ({ cpu: null, memory: 0, memoryTotal: 0 }),
  power: async () => "refused",
  quit: async () => "failed",
  autostart: async () => ({ available: false, on: false }),
  saveSetting() {},
  apiAudio: async () => ({ ok: false, status: 0 }),
  appBehind: async () => null,
  onFrontChanged: () => () => {},
  onInput: () => () => {},
  clips: async () => [],
  onClips: () => () => {},
  copyClip: async () => false,
  saveNote: async () => ({ ok: false }),
  trayPick: async () => [],
  trayOpen: async () => false,
  quickShare: async () => false,
  forgetClip: async () => [],
  setHideMaximized() {},
  accentColor: async () => null,
};

export function bridge(): IslandBridge {
  return window.bb4Island ?? offline;
}

/** This computer's system: "win32" (also in a browser and in tests), "darwin"... */
export function platform(): string {
  return bridge().config().platform ?? "win32";
}

/** "Control+Alt+A" → "Ctrl+Alt+A" (Windows) or "⌃⌥A" (macOS), for showing to people. */
export function shortcutLabel(accelerator: string, system = platform()): string {
  return label(accelerator, system);
}
