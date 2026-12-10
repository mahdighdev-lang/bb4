// BB's own window (part 13). BB lives in the notch as the island's eyes; when it goes out (you're
// away, it dances, it carries a file) it flies in this window: transparent, the size of the screen,
// above the island, never focused and always click-through, so it can't get in the way of a
// click. The window is created once and only shown while BB is out; BB moves inside it with
// transforms, never by moving the window. With BB switched off in Settings ("BB flies around when
// you're away") the window isn't made at all, which saves a whole Chromium page process. What BB does is decided by the island's page
// (src/companion/brain.ts); this only carries the messages.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');

let bb = null;
let shown = false;
let ready = false; // BB's page has started and listens
let devUrlSaved;
let createdAt = 0;
let island = () => null; // the island's window
let note = () => {};
let wanted = true; // Settings: BB leaves the notch (off: no window at all)

function create(devUrl) {
  devUrlSaved = devUrl;
  ready = false;
  createdAt = Date.now();
  const own = bb = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    ...(process.platform === 'darwin' ? { enableLargerThanScreen: true } : { type: 'toolbar' }),
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-companion.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  bb.setIgnoreMouseEvents(true); // every click goes to what's underneath
  bb.webContents.on('will-navigate', event => event.preventDefault());
  bb.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bb.webContents.on('console-message', (event, level, message) => {
    const lvl = event.level ?? level, text = event.message ?? message;
    if (lvl === 'error' || lvl === 3) note(`bb: ${String(text).slice(0, 500)}`);
  });
  // If BB's page doesn't load or its process dies, nothing would answer and BB would be lost
  // (the island hides its eyes while BB is out): say so in island.log, tell the island BB is
  // home, and make the window again.
  const lost = why => {
    if (bb !== own) return; // an older window, already replaced or closed on purpose
    note(`bb: ${why}; starting it again`);
    ready = false;
    const old = bb;
    bb = null;
    shown = false;
    if (island()) island().webContents.send('island:companion-home');
    try { if (old && !old.isDestroyed()) old.destroy(); } catch { /* already gone */ }
    setTimeout(() => { if (!bb && wanted) create(devUrlSaved); }, 1500);
  };
  bb.webContents.on('did-fail-load', (_e, code, desc) => lost(`page didn't load (${code} ${desc})`));
  bb.webContents.on('render-process-gone', (_e, details) => lost(`page stopped (${details.reason})`));
  bb.webContents.on('unresponsive', () => lost('page stopped answering'));
  if (devUrl) bb.loadURL(new URL('companion.html', devUrl).href);
  else bb.loadFile(path.join(__dirname, '..', 'dist', 'companion.html'));
  bb.on('closed', () => {
    if (bb !== own) return; // an older window: the current one stays
    bb = null;
    shown = false;
    ready = false;
  });
}

/** The island's screen, where BB flies. */
const area = () => screen.getPrimaryDisplay().bounds;

function show() {
  if (!bb || shown) return;
  bb.setBounds(area());
  bb.setAlwaysOnTop(true, 'screen-saver', 1); // above the island, so it can fly into the notch
  if (process.platform === 'darwin') bb.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  bb.showInactive();
  shown = true;
}

function hide() {
  if (!bb || !shown) return;
  bb.hide();
  shown = false;
}

const fromIsland = event => island() && event.sender === island().webContents;

/** BB switched on or off in Settings: makes BB's window, or closes it (BB goes home first). */
function setWanted(on) {
  if (on === wanted) return;
  wanted = on;
  if (on) {
    if (!bb) create(devUrlSaved);
    return;
  }
  const old = bb;
  bb = null;
  shown = false;
  ready = false;
  if (island()) island().webContents.send('island:companion-home');
  try { if (old && !old.isDestroyed()) old.destroy(); } catch { /* already gone */ }
}

function init(getIsland, options = {}) {
  island = getIsland;
  note = options.note || note;
  devUrlSaved = options.devUrl;
  wanted = options.wanted !== false;
  if (wanted) create(options.devUrl);

  // From the island's page: what BB does now, and where its eyes sit on the pill (BB's home).
  ipcMain.on('island:companion', (event, state) => {
    if (!fromIsland(event) || !state || typeof state.mode !== 'string') return;
    const own = island().getBounds(), a = area();
    const home = state.home && Number.isFinite(state.home.x) && Number.isFinite(state.home.y)
      ? { x: own.x - a.x + state.home.x, y: own.y - a.y + state.home.y }
      : { x: own.x - a.x + own.width / 2, y: own.y - a.y + 17 };
    // the pill's far end (where the music sits), for pressing Next when the song changes
    const end = state.end && Number.isFinite(state.end.x) && Number.isFinite(state.end.y)
      ? { x: own.x - a.x + state.end.x, y: own.y - a.y + state.end.y }
      : { x: home.x + 150, y: home.y };
    if (!bb || !ready) { // BB's window isn't there (yet): BB stays in the notch
      if (state.mode !== 'home' && wanted) note(`bb: not ready for "${state.mode}"`);
      if (!bb && wanted) create(devUrlSaved);
      else if (Date.now() - createdAt > 10_000) { // it should have been ready long ago: load it again
        note('bb: page never got ready; loading it again');
        createdAt = Date.now();
        bb.webContents.reload();
      }
      island().webContents.send('island:companion-home');
      return;
    }
    if (state.mode !== 'home') show();
    if (!shown) {
      island().webContents.send('island:companion-home'); // already home
      return;
    }
    bb.webContents.send('companion:state', { mode: state.mode, home, end, area: { width: a.width, height: a.height } });
  });
  ipcMain.on('island:companion-beat', (event, beat) => {
    if (!fromIsland(event) || !shown || !bb || !beat) return;
    bb.webContents.send('companion:beat', {
      strength: Math.min(1, Math.max(0, Number(beat.strength) || 0.5)),
      interval: Math.min(2000, Math.max(200, Number(beat.interval) || 500)),
      predicted: Boolean(beat.predicted),
    });
  });

  // From BB's page: back in the notch (the window goes away), or an errand done.
  const fromBB = event => bb && event.sender === bb.webContents;
  ipcMain.on('companion:ready', event => {
    if (fromBB(event)) ready = true;
  });
  ipcMain.on('companion:home', event => {
    if (!fromBB(event)) return;
    hide();
    if (island()) island().webContents.send('island:companion-home');
  });
  ipcMain.on('companion:done', (event, errand) => {
    if (fromBB(event) && island()) island().webContents.send('island:companion-done', String(errand));
  });
}

/** The cursor, for BB's eyes, while BB is out (main.cjs asks Windows where it is). */
function cursor(point) {
  if (!bb || !shown) return;
  const a = area();
  bb.webContents.send('companion:cursor', { x: point.x - a.x, y: point.y - a.y });
}

module.exports = { init, cursor, hide, setWanted };
