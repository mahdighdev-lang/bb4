// The calls electron/preload.cjs offers. In a plain browser (npm run dev) or in tests they do nothing.
import type { MediaAction, MediaUpdate } from "./media";

export interface Point {
  x: number;
  y: number;
}

export interface IslandConfig {
  shortcut: string;    // Electron accelerator, e.g. "Control+Alt+B"
  keepHidden: boolean; // hide like in full screen all the time; only the shortcut shows the island
}

export interface IslandBridge {
  setInteractive(on: boolean): void;
  setFocused(on: boolean): void;
  /** The cursor anywhere on screen, relative to the island's window. Returns an unsubscribe. */
  onCursor(listener: (cursor: Point) => void): () => void;
  /** An app went full screen on the island's monitor (true) or left it (false). */
  onFullScreen(listener: (on: boolean) => void): () => void;
  onShortcut(listener: () => void): () => void;
  config(): IslandConfig;
  onMedia(listener: (update: MediaUpdate) => void): () => void;
  mediaNow(): Promise<MediaUpdate>;
  mediaControl(action: MediaAction, positionMs?: number): Promise<boolean>;
  setLyrics(enabled: boolean): Promise<boolean>;
  setLook(look: "solid" | "glass"): Promise<boolean>;
  setShape(shape: { width: number; height: number; radius: number; y: number; opacity: number }): void;
  wallpaper(): Promise<string | null>;
  accentColor(): Promise<string | null>;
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
  config: () => ({ shortcut: "Control+Alt+B", keepHidden: false }),
  onMedia: () => () => {},
  mediaNow: async () => ({ state: null, cover: null }),
  mediaControl: async () => false,
  setLyrics: async () => false,
  setLook: async look => look === "solid",
  setShape() {},
  wallpaper: async () => null,
  accentColor: async () => null,
};

export function bridge(): IslandBridge {
  return window.bb4Island ?? offline;
}

/** "Control+Alt+B" → "Ctrl+Alt+B", for showing to people. */
export function shortcutLabel(accelerator: string): string {
  return accelerator.replace(/\b(Control|CommandOrControl|CmdOrCtrl)\b/g, "Ctrl");
}
