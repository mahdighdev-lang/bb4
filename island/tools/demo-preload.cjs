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
  onWake: () => () => {},
  // BB, the companion, and the Tray: nothing happens in the demo
  companion() {},
  companionBeat() {},
  onCompanionHome: () => () => {},
  onCompanionDone: () => () => {},
  trayPick: async () => [],
  trayOpen: async () => false,
  quickShare: async () => false,
  saveNote: async () => ({ ok: false }),
  config: () => ({ shortcut: 'Control+Alt+A', keepHidden: false }),
  onMedia: () => () => {},
  mediaNow: async () => song,
  mediaControl: async () => true,
  setLyrics: async on => on,
  // a made-up sunset wallpaper for the glass look
  wallpaper: async () => 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#9fb3c8"/><stop offset=".6" stop-color="#f3c6a8"/><stop offset="1" stop-color="#ffe9d2"/></linearGradient></defs>' +
    '<rect width="800" height="420" fill="url(#s)"/><circle cx="400" cy="300" r="70" fill="#fff6e0"/>' +
    '<path d="M0 330 L120 250 L220 320 L330 240 L470 330 L600 260 L800 330 V420 H0Z" fill="#2e3b33"/></svg>',
  ).toString('base64'),
  accentColor: async () => '#258292',
  onInput: () => () => {},
  onFrontChanged: () => () => {},
  setHideMaximized() {},
  appBehind: async () => null,
  clips: async () => [
    { text: 'https://lrclib.net/docs', at: Date.now() - 20e3 },
    { text: 'npm run build && npx electron tools/snapshot.cjs', at: Date.now() - 4 * 60e3 },
    { text: 'Remember: the island note is saved in the Inbox project.', at: Date.now() - 50 * 60e3 },
  ],
  onClips: () => () => {},
  copyClip: async () => true,
  forgetClip: async () => [],
  // made-up Home data
  usage: async () => ({ cpu: 0.27, memory: 0.58, memoryTotal: 16e9 }),
  api: async (method, path) => {
    const data = {
      '/api/home/settings': { weather_city: 'Lisbon', calendar_set: true, calendar_host: 'calendar.google.com' },
      // BB4_DEMO_WEATHER=icon:day|night picks the sky (snapshot.cjs --weather=rain:night)
      '/api/home/weather': (() => {
        const [icon = 'partly', time = 'day'] = (process.env.BB4_DEMO_WEATHER || '').split(':').filter(Boolean);
        return { enabled: true, weather: { place: 'Lisbon, Portugal', temperature: 18.4, summary: icon[0].toUpperCase() + icon.slice(1), icon, is_day: time !== 'night', high: 21, low: 10 } };
      })(),
      '/api/home/calendar': { enabled: true, events: [
        { title: 'Standup', start: new Date(Date.now() + 2 * 3600e3).toISOString(), end: null, all_day: false, location: '' },
        { title: 'Dentist', start: new Date(Date.now() + 26 * 3600e3).toISOString(), end: null, all_day: false, location: 'Main St 4' },
        { title: 'Holiday', start: new Date(Date.now() + 50 * 3600e3).toISOString(), end: null, all_day: true, location: '' },
      ] },
      '/api/home/system': { wifi: { connected: true, name: 'Galaxy S21', signal: 93 }, bluetooth: true },
      '/api/home/note': { body: 'Call the dentist back\nIdeas: BB dances to happy songs', project_id: 7, updated_at: null },
    }[path];
    return data ? { ok: true, status: 200, data } : { ok: false, status: 403 };
  },
});
