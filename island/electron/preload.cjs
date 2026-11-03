// The only things the island page may ask of Electron. Everything else stays in main.cjs.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bb4Island', {
  /** true while the pointer is over the island: it takes clicks; false: clicks pass through. */
  setInteractive: on => ipcRenderer.send('island:interactive', Boolean(on)),
  /** true when the island opens (so it can take keys like Escape), false when it closes. */
  setFocused: on => ipcRenderer.send('island:focus', Boolean(on)),
});
