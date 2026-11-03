// For tools/snapshot.cjs: a stand-in for electron/preload.cjs that plays a made-up song, so the
// music views can be captured without BB4 or a player running.
const { contextBridge } = require('electron');

const cover = 'data:image/svg+xml;base64,' + Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#ff7a59"/><stop offset="1" stop-color="#5a3dff"/></linearGradient></defs>' +
  '<rect width="300" height="300" fill="url(#g)"/><circle cx="150" cy="150" r="70" fill="none" stroke="#fff" stroke-width="10" opacity=".6"/></svg>',
).toString('base64');
const song = {
  state: {
    app: 'Spotify!Spotify', app_name: 'Spotify', title: 'Midnight Circuit (Extended Mix)', artist: 'The Droids',
    album: 'Demo', playing: true, position_ms: 74_000, duration_ms: 241_000, measured_at: Date.now() / 1000,
    track_id: 'demo', has_cover: true,
  },
  cover,
  lyricsOn: true,
  lyrics: {
    kind: 'synced',
    lines: [
      { t: 60_000, text: 'Wires hum beneath the city light' },
      { t: 70_000, text: 'We keep on rolling through the night' },
      { t: 80_000, text: 'Little lights that blink in time' },
    ],
  },
};

contextBridge.exposeInMainWorld('bb4Island', {
  setInteractive() {},
  setFocused() {},
  onCursor: () => () => {},
  onFullScreen: () => () => {},
  onShortcut: () => () => {},
  config: () => ({ shortcut: 'Control+Alt+B', keepHidden: false }),
  onMedia: () => () => {},
  mediaNow: async () => song,
  mediaControl: async () => true,
});
