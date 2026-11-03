// The calls electron/preload.cjs offers. In a plain browser (npm run dev) or in tests they do nothing.

export interface IslandBridge {
  setInteractive(on: boolean): void;
  setFocused(on: boolean): void;
}

declare global {
  interface Window {
    bb4Island?: IslandBridge;
  }
}

const offline: IslandBridge = { setInteractive() {}, setFocused() {} };

export function bridge(): IslandBridge {
  return window.bb4Island ?? offline;
}
