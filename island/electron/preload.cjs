// The only things the island page may ask of Electron. Everything else stays in main.cjs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bb4Island', {
  /** true while the pointer is over the island: it takes clicks; false: clicks pass through. */
  setInteractive: on => ipcRenderer.send('island:interactive', Boolean(on)),
  /** true when the island opens (so it can take keys like Escape), false when it closes. */
  setFocused: on => ipcRenderer.send('island:focus', Boolean(on)),
  /** The cursor anywhere on screen, relative to the window (for the eyes). Returns an unsubscribe. */
  onCursor: listener => subscribe('island:cursor', listener),
  /** true when an app goes full screen on the island's monitor, false when it leaves. */
  onFullScreen: listener => subscribe('island:fullscreen', listener),
  /** The global shortcut (Ctrl+Alt+B unless changed) was pressed. */
  onShortcut: listener => subscribe('island:shortcut', () => listener()),
  /** { shortcut, keepHidden } from the settings. */
  config: () => ipcRenderer.sendSync('island:config'),
  /** What's playing ({ state, cover }), whenever it changes. */
  onMedia: listener => subscribe('island:media', listener),
  /** What's playing right now (for a page that just loaded). */
  mediaNow: () => ipcRenderer.invoke('island:media-now'),
  /** play | pause | toggle | next | previous | seek (with a position in ms). Resolves to true if done. */
  mediaControl: (action, positionMs) => ipcRenderer.invoke('island:media-control', action, positionMs),
  /** Turns song lyrics on or off (on: BB4 sends each song's name to lrclib.net). Resolves to the new state. */
  setLyrics: enabled => ipcRenderer.invoke('island:lyrics-switch', enabled),
  /** 'solid' or 'glass'. Resolves to false if glass can't be shown on this PC. */
  setLook: look => ipcRenderer.invoke('island:look', look),
  /** While glass: the island's shape on this frame, so the window can be cut to it. */
  setShape: shape => ipcRenderer.send('island:shape', shape),
  /** A small picture of the wallpaper where the island sits (data URL), or null. */
  wallpaper: () => ipcRenderer.invoke('island:wallpaper'),
  /** Windows' accent colour ("#rrggbb"), or null. */
  accentColor: () => ipcRenderer.invoke('island:accent'),
});

function subscribe(channel, listener) {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
