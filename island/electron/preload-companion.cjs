// What BB's own page (src/companion/main.tsx) may do: hear what BB should be doing, where the
// cursor is (for its eyes), the music's beat, and say when it's home or an errand is done.
const { contextBridge, ipcRenderer } = require('electron');

const subscribe = (channel, listener) => {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('bb4Companion', {
  onState: listener => subscribe('companion:state', listener),
  onBeat: listener => subscribe('companion:beat', listener),
  home: () => ipcRenderer.send('companion:home'),
  done: errand => ipcRenderer.send('companion:done', errand),
  ready: () => ipcRenderer.send('companion:ready'),
});

// The eyes (src/Eyes.tsx) follow the cursor through the same call as on the island.
contextBridge.exposeInMainWorld('bb4Island', {
  onCursor: listener => subscribe('companion:cursor', listener),
});
