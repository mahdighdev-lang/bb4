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
  setLyrics: async on => on,
  // a made-up sunset wallpaper for the glass look
  wallpaper: async () => 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="420"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#9fb3c8"/><stop offset=".6" stop-color="#f3c6a8"/><stop offset="1" stop-color="#ffe9d2"/></linearGradient></defs>' +
    '<rect width="720" height="420" fill="url(#s)"/><circle cx="360" cy="300" r="70" fill="#fff6e0"/>' +
    '<path d="M0 330 L120 250 L220 320 L330 240 L470 330 L600 260 L720 320 V420 H0Z" fill="#2e3b33"/></svg>',
  ).toString('base64'),
  accentColor: async () => '#258292',
});
