// The calls electron/preload.cjs offers. In a plain browser (npm run dev) or in tests they do nothing.

export interface Point {
  x: number;
  y: number;
}

export interface IslandBridge {
  setInteractive(on: boolean): void;
  setFocused(on: boolean): void;
  /** The cursor anywhere on screen, relative to the island's window. Returns an unsubscribe. */
  onCursor(listener: (cursor: Point) => void): () => void;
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
};

export function bridge(): IslandBridge {
  return window.bb4Island ?? offline;
}
