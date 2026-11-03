// BB4 Island: a small bar at the top of the screen. This file only owns the window; everything
// you see is drawn by the React app in src/ (built into dist/).
//
// The window is created once at the island's largest size and never resized: only the shape
// drawn inside it changes, so Windows never has to repaint a resizing window mid-animation.
// Its empty, transparent parts let clicks through to whatever is underneath.
const { app, BrowserWindow, ipcMain, net, screen } = require('electron');
const path = require('node:path');

const WIDTH = 720;   // the expanded island plus room for the spring's overshoot
const HEIGHT = 420;
const devUrl = process.env.BB4_ISLAND_DEV_URL; // e.g. http://127.0.0.1:5174 while running `npm run dev`
const bb4Url = (process.argv.find(a => a.startsWith('--bb4-url=')) || '').slice('--bb4-url='.length);

let win = null;

function place() {
  const area = screen.getPrimaryDisplay().bounds;
  win.setBounds({ x: Math.round(area.x + (area.width - WIDTH) / 2), y: area.y, width: WIDTH, height: HEIGHT });
  win.setAlwaysOnTop(true, 'screen-saver');
}

function create() {
  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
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
    skipTaskbar: true,
    type: 'toolbar', // keeps it out of Alt+Tab
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Click-through until the pointer is over the island itself (the page tells us, see preload.cjs).
  // `forward` still delivers mouse moves to the page so it can notice the pointer arriving.
  win.setIgnoreMouseEvents(true, { forward: true });

  // The island never navigates or opens windows.
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  win.once('ready-to-show', () => {
    place();
    win.showInactive(); // never steal focus from what you are doing
  });
  win.on('closed', () => { win = null; });
}

ipcMain.on('island:interactive', (event, on) => {
  if (!win || event.sender !== win.webContents) return;
  if (on) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
});

ipcMain.on('island:focus', (event, on) => {
  if (!win || event.sender !== win.webContents) return;
  if (on) win.focus();
  else if (win.isFocused()) win.blur();
});

// The eyes follow the cursor over the whole screen, not only over this window, so ask Windows
// where it is 20 times a second and tell the page when it moved.
function watchCursor() {
  let last = null;
  setInterval(() => {
    if (!win || !win.isVisible()) return;
    const point = screen.getCursorScreenPoint();
    if (last && point.x === last.x && point.y === last.y) return;
    last = point;
    const bounds = win.getBounds();
    win.webContents.send('island:cursor', { x: point.x - bounds.x, y: point.y - bounds.y });
  }, 50);
}

// Started by scripts\start-bb4.ps1. If BB4 goes away (its window was closed), the island follows
// it instead of staying on screen by itself.
function watchBackend() {
  if (!bb4Url) return;
  let seenUp = false;
  let misses = 0;
  const timer = setInterval(async () => {
    try {
      const res = await net.fetch(bb4Url + '/api/health', { signal: AbortSignal.timeout(2000) });
      if (res.ok) { seenUp = true; misses = 0; return; }
    } catch { /* counted below */ }
    if (seenUp && ++misses >= 3) { clearInterval(timer); app.quit(); }
  }, 5000);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName('BB4 Island');
  app.whenReady().then(() => {
    create();
    screen.on('display-metrics-changed', () => win && place());
    screen.on('display-added', () => win && place());
    screen.on('display-removed', () => win && place());
    watchBackend();
    watchCursor();
  });
  app.on('window-all-closed', () => app.quit());
}
