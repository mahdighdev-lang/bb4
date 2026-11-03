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
});

function subscribe(channel, listener) {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
