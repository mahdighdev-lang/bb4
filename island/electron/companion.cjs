// BB's own window (part 13). BB lives in the notch as the island's eyes; when it goes out (you're
// away, it dances, it carries a file) it flies in this window: transparent, the size of the screen,
// above the island, never focused and always click-through, so it can't get in the way of a
// click. The window is created once and only shown while BB is out; BB moves inside it with
// transforms, never by moving the window. What BB does is decided by the island's page
// (src/companion/brain.ts); this only carries the messages.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');

let bb = null;
let shown = false;
let island = () => null; // the island's window
let note = () => {};

function create(devUrl) {
  bb = new BrowserWindow({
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
    type: 'toolbar',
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
  if (devUrl) bb.loadURL(new URL('companion.html', devUrl).href);
  else bb.loadFile(path.join(__dirname, '..', 'dist', 'companion.html'));
  bb.on('closed', () => { bb = null; shown = false; });
}

/** The island's screen, where BB flies. */
const area = () => screen.getPrimaryDisplay().bounds;

function show() {
  if (!bb || shown) return;
  bb.setBounds(area());
  bb.setAlwaysOnTop(true, 'screen-saver', 1); // above the island, so it can fly into the notch
  bb.showInactive();
  shown = true;
}

function hide() {
  if (!bb || !shown) return;
  bb.hide();
  shown = false;
}

const fromIsland = event => island() && event.sender === island().webContents;

function init(getIsland, options = {}) {
  island = getIsland;
  note = options.note || note;
  create(options.devUrl);

  // From the island's page: what BB does now, and where its eyes sit on the pill (BB's home).
  ipcMain.on('island:companion', (event, state) => {
    if (!fromIsland(event) || !bb || !state || typeof state.mode !== 'string') return;
    const own = island().getBounds(), a = area();
    const home = state.home && Number.isFinite(state.home.x) && Number.isFinite(state.home.y)
      ? { x: own.x - a.x + state.home.x, y: own.y - a.y + state.home.y }
      : { x: own.x - a.x + own.width / 2, y: own.y - a.y + 17 };
    // the pill's far end (where the music sits), for pressing Next when the song changes
    const end = state.end && Number.isFinite(state.end.x) && Number.isFinite(state.end.y)
      ? { x: own.x - a.x + state.end.x, y: own.y - a.y + state.end.y }
      : { x: home.x + 150, y: home.y };
    if (state.mode !== 'home') show();
    if (!shown) return;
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

module.exports = { init, cursor, hide };
