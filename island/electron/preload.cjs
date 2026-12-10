// The only things the island page may ask of Electron. Everything else stays in main.cjs.
const { contextBridge, ipcRenderer } = require('electron');

// The island's saved settings (main.cjs keeps them in a file), back in the page's storage before
// its scripts read them.
try {
  for (const [key, value] of Object.entries(ipcRenderer.sendSync('island:settings-load') || {})) {
    if (typeof value === 'string') localStorage.setItem(key, value);
  }
} catch {
  /* storage unavailable: the page starts with its defaults */
}

contextBridge.exposeInMainWorld('bb4Island', {
  /** true while the pointer is over the island: it takes clicks; false: clicks pass through. */
  setInteractive: on => ipcRenderer.send('island:interactive', Boolean(on)),
  /** true when the island opens (so it can take keys like Escape), false when it closes. */
  setFocused: on => ipcRenderer.send('island:focus', Boolean(on)),
  /** The cursor anywhere on screen, relative to the window (for the eyes). Returns an unsubscribe. */
  onCursor: listener => subscribe('island:cursor', listener),
  /** true when an app goes full screen on the island's monitor, false when it leaves. */
  onFullScreen: listener => subscribe('island:fullscreen', listener),
  /** The global shortcut (Ctrl+Alt+A unless changed) was pressed. */
  onShortcut: listener => subscribe('island:shortcut', () => listener()),
  /** Back from sleep or hibernation (after you signed in, if it was locked). */
  onWake: listener => subscribe('island:wake', () => listener()),
  /** BB, the companion (electron/companion.cjs): what it does now and where its home on the pill is,
   *  the music's beat while it dances, and when it's back home or an errand is done. */
  companion: state => ipcRenderer.send('island:companion', state),
  companionBeat: beat => ipcRenderer.send('island:companion-beat', beat),
  onCompanionHome: listener => subscribe('island:companion-home', () => listener()),
  onCompanionDone: listener => subscribe('island:companion-done', listener),
  /** { shortcut, keepHidden, platform, audioDevice, notch } from the settings and the screen. */
  config: () => ipcRenderer.sendSync('island:config'),
  /** macOS: the notch to draw the island around ({ top, width }) or null, when the screens change. */
  onNotch: listener => subscribe('island:notch', listener),
  /** What's playing ({ state, cover }), whenever it changes. */
  onMedia: listener => subscribe('island:media', listener),
  /** What's playing right now (for a page that just loaded). */
  mediaNow: () => ipcRenderer.invoke('island:media-now'),
  /** play | pause | toggle | next | previous | seek (with a position in ms). Resolves to true if done. */
  mediaControl: (action, positionMs) => ipcRenderer.invoke('island:media-control', action, positionMs),
  /** Turns song lyrics on or off (on: BB4 sends each song's name to lrclib.net). Resolves to the new state. */
  setLyrics: enabled => ipcRenderer.invoke('island:lyrics-switch', enabled),
  /** The wallpaper under the island's window (a JPEG data URL the window's size), or null. */
  wallpaper: () => ipcRenderer.invoke('island:wallpaper'),
  /** BB4's API (GET or PUT, only the island's paths): resolves to { ok, status, data }. */
  api: (method, path, body) => ipcRenderer.invoke('island:api', method, path, body),
  /** BB4's voice routes: { bytes, contentType } of a recording to transcribe, or { json } to
   *  speak. Resolves to { ok, status, data } or, for speech, { ok, status, contentType, bytes }. */
  apiAudio: (path, payload) => ipcRenderer.invoke('island:api-audio', path, payload),
  /** sleep | hibernate | restart | shutdown (no hibernate on a Mac). Resolves to 'ok', 'off'
   *  (hibernation is off), 'failed' or 'refused'. */
  power: action => ipcRenderer.invoke('island:power', action),
  /** Quit BB4: BB4 stops, then the island closes. Resolves to 'ok' (closing) or 'failed'. */
  quit: () => ipcRenderer.invoke('island:quit'),
  /** Start BB4 with Windows (on a Mac: at login): pass true/false to change, nothing to ask.
   *  Resolves to { available, on }. */
  autostart: on => ipcRenderer.invoke('island:autostart', on),
  /** { cpu: 0..1 or null the first time, memory: 0..1, memoryTotal: bytes }. */
  usage: () => ipcRenderer.invoke('island:usage'),
  /** The part of the app in front that lies under the island ({ image, x, y, width, height }), or null. */
  appBehind: () => ipcRenderer.invoke('island:app-behind'),
  /** Another app came to the front. */
  onFrontChanged: listener => subscribe('island:front-changed', () => listener()),
  /** The last texts you copied ([{ text, at }], newest first), kept in memory only. */
  clips: () => ipcRenderer.invoke('island:clips'),
  onClips: listener => subscribe('island:clips', listener),
  /** Puts a text on the clipboard again (it moves to the top). */
  copyClip: text => ipcRenderer.invoke('island:clip-copy', text),
  /** The Note page: Windows' Save dialog, then the note as a file where you chose. */
  saveNote: text => ipcRenderer.invoke('island:save-note', text),
  /** The Tray tab: files to offer the phone, opening one that came from it, Quick Share (AirDrop on a Mac). */
  trayPick: () => ipcRenderer.invoke('island:tray-pick'),
  trayOpen: (name, folderOnly) => ipcRenderer.invoke('island:tray-open', name, folderOnly),
  quickShare: () => ipcRenderer.invoke('island:quick-share'),
  /** Forgets one text, or all of them without an argument. */
  forgetClip: text => ipcRenderer.invoke('island:clip-forget', text),
  /** You used the keyboard or mouse (sent at most once a second; never which keys). */
  onInput: listener => subscribe('island:input', () => listener()),
  /** Settings → "Hide the island": also over maximized windows. */
  setHideMaximized: on => ipcRenderer.send('island:hide-maximized', Boolean(on)),
  /** Windows' accent colour ("#rrggbb"), or null. */
  accentColor: () => ipcRenderer.invoke('island:accent'),
  /** Opens BB4's full page in the default browser. */
  /** Keeps one of the island's settings (a string, or null to forget it) on disk at once. */
  saveSetting: (key, value) => ipcRenderer.send('island:settings-save', String(key), typeof value === 'string' ? value : null),
});

function subscribe(channel, listener) {
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
