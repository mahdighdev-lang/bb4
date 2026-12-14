// BB4 Island: a small bar at the top of the screen. This file only owns the window; everything
// you see is drawn by the React app in src/ (built into dist/).
//
// The window is created once at the island's largest size and never resized: only the shape
// drawn inside it changes, so Windows never has to repaint a resizing window mid-animation.
// Its empty, transparent parts let clicks through to whatever is underneath.
const { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, nativeImage, net, screen, session } = require('electron');
const path = require('node:path');
const fullscreen = require('./fullscreen.cjs');
const glass = require('./glass.cjs');
const companion = require('./companion.cjs');
const power = require('./power.cjs');
const mac = require('./mac.cjs');
const macAutostart = require('./autostart-mac.cjs');

// The same island on Windows and macOS; where they differ, `MAC` picks the Mac's way (mac.cjs).
const MAC = process.platform === 'darwin';
let ROOT = path.join(__dirname, '..', '..'); // the BB4 Agents folder (the packaged app finds it: standalone.cjs)

// The open island with its curves (708 px) plus room for its shadow to fade out on both sides;
// any less and the window's edge cuts the shadow off in a straight line. src/morph.ts WINDOW too.
const WIDTH = 800;
const HEIGHT = 420;
const devUrl = process.env.BB4_ISLAND_DEV_URL; // e.g. http://127.0.0.1:5174 while running `npm run dev`
const arg = name => {
  const found = process.argv.find(a => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : '';
};
let bb4Url = arg('bb4-url'); // the packaged Mac app starts BB4 itself when it's missing (standalone.cjs)
// Settings, passed on by scripts\start-bb4.ps1 from .env (BB4_ISLAND_SHORTCUT, BB4_ISLAND_KEEP_HIDDEN)
const config = {
  shortcut: arg('shortcut') || 'Control+Alt+A',
  keepHidden: ['on', '1', 'true'].includes(arg('keep-hidden').toLowerCase()),
  platform: process.platform,
  // macOS: an input device to measure instead of the Mac's own sound (BB4_ISLAND_AUDIO_DEVICE,
  // e.g. "BlackHole"); see src/audio.ts
  audioDevice: arg('audio-device'),
  notch: null, // macOS: { top, width } the page draws the island around (place() sets it)
};
const equalizerOff = ['off', '0', 'false'].includes(arg('equalizer').toLowerCase());

// macOS 13+: Chromium can capture the Mac's own sound for a screen share through ScreenCaptureKit
// (macOS asks for Screen & System Audio Recording once). These switch that on; elsewhere they do
// nothing. The equalizer only measures the sound, it never records it.
if (MAC && !equalizerOff) {
  app.commandLine.appendSwitch('enable-features',
    'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride,MacCatapLoopbackAudioForScreenShare');
}

let win = null;

function place() {
  if (MAC) return placeOnMac();
  const area = screen.getPrimaryDisplay().bounds;
  win.setBounds({ x: Math.round(area.x + (area.width - WIDTH) / 2), y: area.y, width: WIDTH, height: HEIGHT });
  win.setAlwaysOnTop(true, 'screen-saver');
}

// macOS: centred at the top of the main screen, above the menu bar; on a MacBook with a notch the
// island grows out of the notch (mac.placement): the page is told the notch's size and draws
// every shape around it, so the camera never hides the eyes. BB4_ISLAND_NOTCH=under|off changes it.
const macWhere = () => mac.placement(screen.getPrimaryDisplay(), WIDTH,
  (process.env.BB4_ISLAND_NOTCH || arg('notch')).toLowerCase(), process.env.BB4_ISLAND_NOTCH_WIDTH || arg('notch-width'));

function placeOnMac() {
  const where = macWhere();
  const height = HEIGHT + (where.notch ? where.notch.top : 0);
  win.setBounds({ x: where.x, y: where.y, width: WIDTH, height });
  win.setAlwaysOnTop(true, 'screen-saver'); // above the menu bar, like over the taskbar on Windows
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  if (JSON.stringify(where.notch) !== JSON.stringify(config.notch)) {
    config.notch = where.notch;
    win.webContents.send('island:notch', config.notch);
    note(`notch: ${where.hasNotch ? JSON.stringify(where.notch) || 'island under it' : 'none'}`);
  }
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
    ...(MAC
      ? { enableLargerThanScreen: true } // lets it sit over the menu bar
      : { type: 'toolbar' }), // keeps it out of Alt+Tab
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required', // its chirps play on hover, before any click
    },
  });

  // Click-through until the pointer is over the island itself (the page tells us, see preload.cjs).
  // `forward` still delivers mouse moves to the page so it can notice the pointer arriving.
  win.setIgnoreMouseEvents(true, { forward: true });

  // The island never navigates or opens windows.
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Errors on the page go to island.log too.
  win.webContents.on('console-message', (event, level, message) => {
    const lvl = event.level ?? level, text = event.message ?? message;
    if (lvl === 'error' || lvl === 3) note(`page: ${String(text).slice(0, 500)}`);
  });

  // Alt+F4 while the island has the keyboard would close it, and with it the island: only BB4
  // stopping (or Windows shutting down) closes it.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.alt && input.key === 'F4') event.preventDefault();
    if (MAC && input.meta && input.key.toLowerCase() === 'w') event.preventDefault(); // ⌘W, the same
  });

  if (MAC) config.notch = macWhere().notch; // the page reads it as it starts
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

// BB4's own API for the page, through here (the page never talks to the network itself). Only
// the paths the island needs; nothing else of BB4 can be reached from the island's page.
const API_PATHS = [
  { path: /^\/api\/home\/(settings|weather|calendar|system|note)$/, methods: ['GET', 'PUT'] },
  { path: /^\/api\/home\/pins$/, methods: ['GET', 'POST'] },
  { path: /^\/api\/home\/pins\/\d+$/, methods: ['DELETE'] },
  // the Chat page: its own conversation, and the voice settings
  { path: /^\/api\/agents\/chat$/, methods: ['POST'], waitMs: 520000 }, // up to two agents, one after the other
  { path: /^\/api\/voice\/(status|tts\/status)$/, methods: ['GET'] },
  { path: /^\/api\/voice\/tts\/voice$/, methods: ['PUT'] },
  // the Tray tab: the phone listener, files from and to the phone (backend/bb4/tray)
  { path: /^\/api\/tray$/, methods: ['GET'] },
  { path: /^\/api\/tray\/phone$/, methods: ['POST', 'DELETE'] },
  { path: /^\/api\/tray\/offer$/, methods: ['POST'] },
  { path: /^\/api\/tray\/offer\/[a-f0-9]{1,32}$/, methods: ['DELETE'] },
  // the Agents tab: read from Claude Code's, Codex's and Antigravity's own files (backend/bb4/agents)
  { path: /^\/api\/agents$/, methods: ['GET'] },
  { path: /^\/api\/agents\/settings$/, methods: ['PUT'] },
  { path: /^\/api\/agents\/(claude|codex|antigravity)\/chat$/, methods: ['POST'], waitMs: 250000 }, // an agent can take a while
];
const allowed = (list, method, apiPath) => list.find(a => a.path.test(apiPath) && a.methods.includes(method));

ipcMain.handle('island:api', async (event, method, apiPath, body) => {
  if (!bb4Url || !win || event.sender !== win.webContents) return { ok: false, status: 0 };
  const rule = allowed(API_PATHS, method, apiPath);
  if (!rule) return { ok: false, status: 403 };
  try {
    const res = await net.fetch(bb4Url + apiPath, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(rule.waitMs ?? 20000),
    });
    return { ok: res.ok, status: res.status, data: res.status === 204 ? null : await res.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0 };
  }
});

// Power buttons on the Home page (after BB has said goodbye there). Only the commands in
// power.cjs, only from the island's own page. Hibernate answers "off" when Windows has
// hibernation switched off; a Mac has no hibernate button.
ipcMain.handle('island:power', (event, action) => new Promise(resolve => {
  const command = power.powerCommand(process.platform, action);
  if (!win || event.sender !== win.webContents || !command) return resolve('refused');
  const [file, args] = command;
  require('node:child_process').execFile(file, args, { windowsHide: true, timeout: 15000 }, error => {
    resolve(!error ? 'ok' : power.failure(process.platform, action));
  });
}));

// Quit BB4 (the power sheet): BB4's backend stops (its start script then closes this island and
// ends quietly), and the island closes itself too. It stays only if BB4 answered but refused.
const QUIT_EXIT_SOON_MS = 150;
async function quitBB4(why) {
  note(`quit BB4 (${why})`);
  if (bb4Url) {
    try {
      const res = await net.fetch(bb4Url + '/api/app/quit', {
        method: 'POST',
        headers: { 'X-BB4-Quit': 'yes' }, // backend/bb4/api/shutdown.py: only BB4's own island and launcher send it
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        note(`BB4 refused to quit (${res.status})`);
        return 'failed';
      }
    } catch (error) {
      note(`BB4 didn't answer the quit (${error && error.message}): closing the island anyway`); // already gone
    }
  }
  setTimeout(() => app.quit(), QUIT_EXIT_SOON_MS); // the answer reaches the page first
  return 'ok';
}
ipcMain.handle('island:quit', event => {
  if (!win || event.sender !== win.webContents) return 'failed';
  return quitBB4('power sheet');
});

// The island's settings (look, hiding, sounds, the timer...) in a file of their own, written at
// once. The page's own storage alone can lose the last changes: Chromium saves it lazily, and
// BB4 stops the island with a hard kill. preload.cjs puts these back before the page starts.
const SETTINGS_FILE = path.join(app.getPath('userData'), 'island-settings.json');
function readSettings() {
  try {
    const saved = JSON.parse(require('node:fs').readFileSync(SETTINGS_FILE, 'utf8'));
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}
const islandSettings = readSettings();
/** Settings → "BB flies around when you're away" (src/look.ts): on unless switched off. Off, BB's
 *  own window isn't made at all (one Chromium page process less). */
function companionWanted() {
  try {
    const look = JSON.parse(islandSettings['bb4-island-look'] || 'null');
    return !(look && look.companion === false);
  } catch {
    return true;
  }
}
ipcMain.on('island:settings-load', event => { event.returnValue = islandSettings; });
ipcMain.on('island:settings-save', (event, key, value) => {
  if (!win || event.sender !== win.webContents || typeof key !== 'string' || !key.startsWith('bb4-island')) return;
  if (typeof value === 'string') islandSettings[key] = value;
  else delete islandSettings[key];
  if (key === 'bb4-island-look') companion.setWanted(companionWanted());
  const fs = require('node:fs');
  try {
    fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(islandSettings));
    fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
  } catch (error) {
    console.warn('Could not save the island settings:', error.message);
  }
});

// The globe in the island's header: BB4's full page in the default browser (only BB4's own address).

// Start BB4 with Windows (Settings): BB4.exe --background at sign-in, which starts BB4 and the
// island without opening the browser. Electron writes it under HKCU\...\Run as "BB4".
const BB4_EXE = path.join(__dirname, '..', '..', 'BB4-Agents.exe');
const loginItem = () => ({ path: BB4_EXE, args: ['--background'], name: 'BB4 Agents' });

// Electron's getLoginItemSettings().openAtLogin doesn't recognise the entry it wrote for another
// exe, so read the Run key ourselves (and Task Manager's "Disabled" switch beside it).
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
function regValue(key, name) {
  try {
    const out = require('node:child_process').execFileSync('reg.exe', ['query', key, '/v', name],
      { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const line = out.split(/\r?\n/).find(l => l.trim().startsWith(name + ' '));
    return line ? line.trim().split(/\s{2,}|\t/).slice(2).join(' ') : null;
  } catch {
    return null; // not there
  }
}
function startsWithWindows() {
  const command = regValue(RUN_KEY, 'BB4 Agents');
  if (!command || !command.toLowerCase().includes(BB4_EXE.toLowerCase())) return false;
  const approved = regValue(APPROVED_KEY, 'BB4 Agents'); // REG_BINARY; an odd first byte means switched off
  return !approved || parseInt(approved.slice(0, 2), 16) % 2 === 0;
}

// macOS "Start at login": from source, a LaunchAgent that runs start-bb4.sh (autostart-mac.cjs);
// the packaged app registers itself as a login item. `on` undefined: only ask.
function macLogin(on) {
  if (app.isPackaged) {
    if (typeof on === 'boolean') app.setLoginItemSettings({ openAtLogin: on });
    return { available: true, on: app.getLoginItemSettings().openAtLogin };
  }
  if (!macAutostart.available(ROOT)) return { available: false, on: false };
  if (typeof on === 'boolean') {
    try { macAutostart.set(ROOT, on); } catch (error) { note(`login item: ${error.message}`); }
  }
  return { available: true, on: macAutostart.isOn(ROOT) };
}

ipcMain.handle('island:autostart', (event, on) => {
  if (MAC) return macLogin(win && event.sender === win.webContents ? on : undefined);
  const exists = require('node:fs').existsSync(BB4_EXE);
  if (!exists) return { available: false, on: false };
  if (typeof on === 'boolean' && win && event.sender === win.webContents) {
    app.setLoginItemSettings({ ...loginItem(), openAtLogin: on });
  }
  return { available: true, on: startsWithWindows() };
});

// Voice for the Chat page, with sound in or out instead of JSON: speech to text (your recording
// in) and text to speech (BB4's voice out). Done by BB4 on this PC.
const AUDIO_PATHS = [
  { path: /^\/api\/voice\/transcribe$/, methods: ['POST'], waitMs: 120000 },
  { path: /^\/api\/voice\/speak$/, methods: ['POST'], waitMs: 60000 },
];

ipcMain.handle('island:api-audio', async (event, apiPath, payload) => {
  if (!bb4Url || !win || event.sender !== win.webContents) return { ok: false, status: 0 };
  const rule = allowed(AUDIO_PATHS, 'POST', apiPath);
  if (!rule) return { ok: false, status: 403 };
  try {
    const sendsAudio = payload && payload.bytes;
    const res = await net.fetch(bb4Url + apiPath, {
      method: 'POST',
      headers: { 'Content-Type': sendsAudio ? String(payload.contentType || 'audio/webm') : 'application/json' },
      body: sendsAudio ? Buffer.from(payload.bytes) : JSON.stringify(payload?.json ?? {}),
      signal: AbortSignal.timeout(rule.waitMs),
    });
    const type = res.headers.get('content-type') || '';
    if (type.startsWith('audio/')) {
      return { ok: res.ok, status: res.status, contentType: type, bytes: new Uint8Array(await res.arrayBuffer()) };
    }
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0 };
  }
});

// The microphone, for the Chat page's voice: only the island's own page, and only sound.
function allowMicrophone() {
  const ours = wc => win && wc === win.webContents;
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const audioOnly = (details.mediaTypes || []).every(t => t === 'audio');
    // 'display-capture': the equalizer's loopback sound (allowLoopbackAudio below decides what it
    // gets: the PC's sound, no picker, and a screen track the page stops at once). Refusing it here
    // left the equalizer silent since the microphone came in.
    callback(ours(wc) && ((permission === 'media' && audioOnly) || permission === 'display-capture'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) =>
    ours(wc) && (permission === 'media' || permission === 'display-capture'));
}

// CPU and memory use for the Home page, from Node's view of Windows. CPU is the share of time
// the cores were busy since the page last asked.
let lastCpu = null;
function cpuTimes() {
  return require('node:os').cpus().reduce((t, c) => {
    const all = Object.values(c.times).reduce((a, b) => a + b, 0);
    return { busy: t.busy + all - c.times.idle, all: t.all + all };
  }, { busy: 0, all: 0 });
}
ipcMain.handle('island:usage', () => {
  const os = require('node:os');
  const now = cpuTimes();
  const cpu = lastCpu && now.all > lastCpu.all ? (now.busy - lastCpu.busy) / (now.all - lastCpu.all) : null;
  lastCpu = now;
  return { cpu, memory: 1 - os.freemem() / os.totalmem(), memoryTotal: os.totalmem() };
});

// The glass look (glass.cjs): the wallpaper under the island's window, for the page to blur.
ipcMain.handle('island:wallpaper', () => {
  if (!win) return null;
  const bounds = win.getBounds();
  return glass.wallpaperBehind(bounds, screen.getDisplayMatching(bounds));
});
ipcMain.handle('island:accent', () => glass.accentColor());
ipcMain.handle('island:app-behind', async () => {
  if (!win) return null;
  if (MAC) { // macOS: everything in points, no conversion (desktopCapturer needs Screen Recording)
    const b = win.getBounds();
    try {
      return await glass.appBehind(front, { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height }, 1);
    } catch {
      return null;
    }
  }
  const physical = screen.dipToScreenRect(win, win.getBounds());
  const islandRect = { left: physical.x, top: physical.y, right: physical.x + physical.width, bottom: physical.y + physical.height };
  try {
    return await glass.appBehind(front, islandRect, screen.getDisplayMatching(win.getBounds()).scaleFactor);
  } catch {
    return null;
  }
});

ipcMain.on('island:config', event => {
  event.returnValue = config;
});

ipcMain.on('island:focus', (event, on) => {
  if (!win || event.sender !== win.webContents) return;
  if (on && MAC) app.focus({ steal: true }); // a menu-bar app has to come forward to take keys
  if (on) win.focus();
  else if (win.isFocused()) win.blur();
});

// Clipboard history for the island's Clipboard page: the last texts you copied, in memory only
// (never written to disk, gone when the island closes). Copies that password managers mark as
// private (Windows' clipboard-history opt-out formats) are never kept.
const CLIPS = 10;
const CLIP_MAX = 10_000;  // characters kept of one copy
const PRIVATE_FORMATS = MAC
  ? mac.PRIVATE_FORMATS // nspasteboard.org's marks, used by Mac password managers
  : ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'Clipboard Viewer Ignore'];
let clips = [];           // { text, at }, newest first
let lastClip = '';

function sendClips() {
  if (win) win.webContents.send('island:clips', clips);
}

function remember(text) {
  clips = [{ text: text.slice(0, CLIP_MAX), at: Date.now() }, ...clips.filter(c => c.text !== text)].slice(0, CLIPS);
  sendClips();
}

// In this Electron, clipboard reads may answer with a promise rather than the value: always await.
async function readClipboard() {
  const { clipboard } = require('electron');
  const text = await clipboard.readText();
  return typeof text === 'string' ? text : '';
}

async function isPrivateCopy() {
  const { clipboard } = require('electron');
  for (const format of PRIVATE_FORMATS) {
    try {
      if ((await clipboard.has(format)) === true) return true;
    } catch { /* format unknown here */ }
  }
  return false;
}

function watchClipboard() {
  let busy = false;
  void readClipboard().then(t => { lastClip = t; });
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const text = await readClipboard();
      if (!text || text === lastClip) return;
      lastClip = text;
      if (!text.trim() || (await isPrivateCopy())) return;
      remember(text);
    } catch { /* the clipboard was busy; next second */ } finally {
      busy = false;
    }
  }, 1000);
}

ipcMain.handle('island:clips', () => clips);
ipcMain.handle('island:clip-copy', async (event, text) => {
  if (!win || event.sender !== win.webContents || typeof text !== 'string') return false;
  lastClip = text;
  await require('electron').clipboard.writeText(text);
  remember(text);
  return true;
});
// The Note page's "Save to a folder": Windows' own Save dialog, then the note as a text file there.
// Only the island's own page, only text, only where you chose.
let noteFolder = null;
ipcMain.handle('island:save-note', async (event, text) => {
  if (!win || event.sender !== win.webContents || typeof text !== 'string' || !text.trim() || text.length > 200000) {
    return { ok: false };
  }
  const { dialog } = require('electron');
  const day = new Date().toISOString().slice(0, 10);
  const res = await dialog.showSaveDialog(win, {
    title: 'Save the note',
    defaultPath: path.join(noteFolder || app.getPath('documents'), `Note ${day}.txt`),
    filters: [{ name: 'Text', extensions: ['txt'] }, { name: 'Markdown', extensions: ['md'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
  try {
    // Windows line ends for Notepad; plain ones on a Mac
    await require('node:fs').promises.writeFile(res.filePath, MAC ? text.replace(/\r\n/g, '\n') : text.replace(/\r?\n/g, '\r\n'), 'utf8');
  } catch {
    return { ok: false };
  }
  noteFolder = path.dirname(res.filePath);
  return { ok: true, path: res.filePath };
});
// The Tray tab. Picking files to offer the phone (Windows' Open dialog; only what you pick),
// opening a file that came from the phone (only inside Downloads\BB4, by its name), and Quick Share.
// the same folder as backend/bb4/api/tray.py's downloads_folder()
const trayFolder = () => process.env.BB4_TRAY_DIR || path.join(require('node:os').homedir(), 'Downloads', 'BB4');
ipcMain.handle('island:tray-pick', async event => {
  if (!win || event.sender !== win.webContents) return [];
  const res = await require('electron').dialog.showOpenDialog(win, {
    title: 'Files for your phone', properties: ['openFile', 'multiSelections'],
  });
  return res.canceled ? [] : res.filePaths.slice(0, 20);
});
ipcMain.handle('island:tray-open', async (event, name, folderOnly) => {
  if (!win || event.sender !== win.webContents || typeof name !== 'string') return false;
  const folder = trayFolder();
  const fs = require('node:fs');
  if (folderOnly) {
    fs.mkdirSync(folder, { recursive: true });
    return (await require('electron').shell.openPath(folder)) === '';
  }
  const file = path.join(folder, path.basename(name));
  if (path.dirname(file) !== folder || !fs.existsSync(file)) return false;
  require('electron').shell.showItemInFolder(file); // shows it, never runs it
  return true;
});
ipcMain.handle('island:quick-share', event => new Promise(resolve => {
  if (!win || event.sender !== win.webContents) return resolve(false);
  const cp = require('node:child_process');
  if (MAC) { // AirDrop's window, the Mac's way to share with an iPhone or another Mac
    const airdrop = mac.airdropApp();
    if (!airdrop) return resolve(false);
    return cp.execFile('/usr/bin/open', [airdrop], { timeout: 15000 }, error => resolve(!error));
  }
  // Quick Share's app id, as Windows lists it, then open it like the Start menu does
  cp.execFile('powershell.exe', ['-NoProfile', '-Command', "(Get-StartApps | Where-Object Name -eq 'Quick Share' | Select-Object -First 1).AppID"],
    { windowsHide: true, timeout: 15000 }, (error, out) => {
      const id = String(out || '').trim();
      if (error || !/^[\w.!-]+$/.test(id)) return resolve(false);
      cp.execFile('explorer.exe', [`shell:AppsFolder\\${id}`], { windowsHide: true }, () => resolve(true));
    });
}));
ipcMain.handle('island:clip-forget', (event, text) => {
  if (!win || event.sender !== win.webContents) return clips;
  clips = text === undefined ? [] : clips.filter(c => c.text !== text);
  sendClips();
  return clips;
});

// Tells the page whenever you used the keyboard or mouse (at most once a second), so the eyes
// know you're there while you type too (input.cjs).
function watchInput() {
  const input = require('./input.cjs');
  setInterval(() => {
    const idle = input.idleMs();
    if (win && idle !== null && idle < 1100) win.webContents.send('island:input');
  }, 1000);
}

// The eyes follow the cursor over the whole screen, not only over this window, so ask Windows
// where it is 20 times a second and tell the page when it moved.
function watchCursor() {
  let last = null;
  setInterval(() => {
    if (!win || !win.isVisible()) return;
    const point = screen.getCursorScreenPoint();
    if (last && point.x === last.x && point.y === last.y) return;
    last = point;
    companion.cursor(point); // BB's eyes too, while it's out
    const bounds = win.getBounds();
    win.webContents.send('island:cursor', { x: point.x - bounds.x, y: point.y - bounds.y });
  }, 50);
}

// Twice a second: is something full screen on the island's monitor? Tell the page when it changes.
// Also tells the page when another app comes to the front (the glass can take its colours), and
// remembers that app for glass.appBehind().
let hideMaximized = false;   // Settings → "Hide the island": also over maximized windows
let lastHidden = false;      // what the page was last told (null: tell it again)
let front = null;            // { hwnd, rect } of the last app in front that isn't the island

function probeFullScreen() {
  const display = screen.getDisplayMatching(win.getBounds());
  if (MAC) return mac.probe(display, hideMaximized); // from the window list, in points
  const physical = screen.dipToScreenRect(win, display.bounds);
  const monitor = { left: physical.x, top: physical.y, right: physical.x + physical.width, bottom: physical.y + physical.height };
  const own = Number(win.getNativeWindowHandle().readBigUInt64LE(0));
  return fullscreen.probe(own, monitor, hideMaximized);
}

function watchFullScreen() {
  setInterval(() => {
    if (!win) return;
    const now = probeFullScreen();
    if (!now) return;
    if (!now.own && (!front || front.hwnd !== now.hwnd)) {
      front = now.shell ? null : { hwnd: now.hwnd, rect: now.rect };
      win.webContents.send('island:front-changed');
    }
    if (now.hide === null || now.hide === lastHidden) return;
    lastHidden = now.hide;
    win.webContents.send('island:fullscreen', now.hide);
  }, 500);
}

ipcMain.on('island:hide-maximized', (event, on) => {
  if (!win || event.sender !== win.webContents) return;
  hideMaximized = Boolean(on);
  lastHidden = null; // send the answer under the new rule on the next check, whatever it is
});

// The equalizer listens to whatever the PC plays (Windows "loopback" audio). Only the island's own
// page may ask, it gets no picker, and the sound is only measured in memory, never recorded.
// Chromium wants a screen with it; the page stops that video track straight away.
function allowLoopbackAudio() {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (!win || request.frame !== win.webContents.mainFrame) return callback({});
    if (MAC && !macSoundAllowed()) return callback({}); // the clock stays instead of the bars
    desktopCapturer.getSources({ types: ['screen'] })
      .then(([screenSource]) => {
        try {
          callback(screenSource ? { video: screenSource, audio: 'loopback' } : {});
        } catch (error) { // this Electron or macOS can't give the system's sound
          note(`equalizer: no system sound (${error.message})`);
          callback({});
        }
      })
      .catch(() => callback({}));
  });
}

// macOS: ask for the Mac's sound only if it may still be allowed. Once you said no in System
// Settings, the island doesn't ask again (it shows the clock); BB4_ISLAND_EQUALIZER=off never asks.
// With BB4_ISLAND_AUDIO_DEVICE (BlackHole) the page measures that device instead and never asks.
function macSoundAllowed() {
  if (equalizerOff || config.audioDevice) return false;
  try {
    const { systemPreferences } = require('electron');
    return systemPreferences.getMediaAccessStatus('screen') !== 'denied';
  } catch {
    return true;
  }
}

// What's playing, from BB4 (its backend reads Windows' media controls). The main process holds
// the one connection, fetches the cover when the song changes and passes both to the page, so
// the island's page itself never talks to the network.
let media = { state: null, cover: null, lyrics: null, lyricsOn: false, note: null };

async function fetchCover() {
  try {
    const res = await net.fetch(bb4Url + '/api/media/cover', { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    // only a picture: anything else would show as a broken image on the pill
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    // PNG and JPEG (nearly every cover) are decoded here first: one that won't decode, such as
    // a picture cut short, would only show as a broken image
    if ((type === 'image/png' || type === 'image/jpeg') && nativeImage.createFromBuffer(bytes).isEmpty()) return null;
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

const sendMedia = () => win && win.webContents.send('island:media', media);

// Lyrics for the song showing (when switched on: then BB4 asks lrclib.net once per song). They
// arrive a moment after the song; `lyrics: null` means "still looking".
let lyricsFor = null;
async function fetchLyrics(state) {
  lyricsFor = state.track_id;
  const query = new URLSearchParams({ title: state.title, artist: state.artist, album: state.album });
  if (state.duration_ms) query.set('duration_ms', String(state.duration_ms));
  let lyrics = { kind: 'error', lines: [] };
  try {
    const res = await net.fetch(`${bb4Url}/api/lyrics?${query}`, { signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const body = await res.json();
      lyrics = { kind: body.kind, lines: body.lines };
      media.lyricsOn = body.enabled;
    }
  } catch { /* shown as "couldn't look them up" */ }
  if (media.state && media.state.track_id === state.track_id) {
    media = { ...media, lyrics };
    sendMedia();
  }
}

async function lyricsSwitch(enabled) {
  const res = await net.fetch(bb4Url + '/api/lyrics/settings', {
    method: enabled === undefined ? 'GET' : 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: enabled === undefined ? undefined : JSON.stringify({ enabled }),
    signal: AbortSignal.timeout(5000),
  });
  return (await res.json()).enabled === true;
}

function watchMedia() {
  if (!bb4Url) return;
  let coverFor = null;
  lyricsSwitch().then(on => { media.lyricsOn = on; sendMedia(); }).catch(() => {});
  const connect = async () => {
    try {
      const res = await net.fetch(bb4Url + '/api/media/stream');
      if (!res.ok || !res.body) throw new Error(`media stream: ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split('\n').filter(l => l.startsWith('data: ')).map(l => l.slice(6)).join('\n');
          if (!data) continue; // a keep-alive
          const { state, note: mediaNote = null } = JSON.parse(data); // note: what a Mac can't read
          let cover = media.cover;
          if (!state || !state.has_cover) { coverFor = null; cover = null; }
          else if (state.track_id !== coverFor) { coverFor = state.track_id; cover = await fetchCover(); }
          const newSong = state && state.track_id !== lyricsFor;
          const lyrics = !state ? null : newSong ? null : media.lyrics;
          media = { ...media, state, cover, lyrics, note: mediaNote };
          sendMedia();
          if (!state) lyricsFor = null;
          else if (newSong) fetchLyrics(state);
        }
      }
    } catch { /* BB4 restarting or gone: try again shortly */ }
    setTimeout(connect, 3000);
  };
  connect();
}

ipcMain.handle('island:media-now', () => media);

ipcMain.handle('island:lyrics-switch', async (_event, enabled) => {
  if (!bb4Url) return false;
  try {
    media.lyricsOn = await lyricsSwitch(Boolean(enabled));
  } catch {
    return media.lyricsOn === true;
  }
  if (media.state) {
    media = { ...media, lyrics: null };
    sendMedia();
    fetchLyrics(media.state);
  } else {
    sendMedia();
  }
  return media.lyricsOn;
});

ipcMain.handle('island:media-control', async (_event, action, positionMs) => {
  if (!bb4Url) return false;
  try {
    const res = await net.fetch(bb4Url + '/api/media/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(positionMs == null ? { action } : { action, position_ms: Math.round(positionMs) }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  }
});

function registerShortcut() {
  try {
    const ok = globalShortcut.register(config.shortcut, () => win && win.webContents.send('island:shortcut'));
    if (!ok) console.warn(`[BB4 Island] ${config.shortcut} is already used by another app; set BB4_ISLAND_SHORTCUT in .env`);
  } catch (error) {
    console.warn(`[BB4 Island] "${config.shortcut}" is not a valid shortcut:`, error.message);
  }
}

// Started by scripts\start-bb4.ps1. If BB4 goes away (its window was closed), the island follows
// it instead of staying on screen by itself. Only BB4 being gone counts: a BB4 busy answering,
// listening or loading its model can be slow to say hello, and that is no reason to leave.
// Counted in checks, not by the clock: across sleep or hibernation the clock jumps by hours, and
// one check that failed just before the PC slept must not make the first one after waking final.
const CHECK_MS = 5000;
const GONE_CHECKS = 6; // 6 refused checks in a row (30 s awake) means BB4 is gone

function watchBackend() {
  if (!bb4Url) return;
  let seenUp = false;
  let failures = 0;
  const { powerMonitor } = require('electron');
  // Waking up: the network comes back a moment after the PC does, so start counting afresh.
  for (const event of ['suspend', 'resume', 'unlock-screen']) {
    powerMonitor.on(event, () => {
      failures = 0;
      note(`power: ${event}`);
      if (event === 'resume' && win) setTimeout(() => win && place(), 1500); // screens may have changed
    });
  }
  watchWaking(powerMonitor);
}

// Back from sleep or hibernation: the page says hello again (and listens to the sound afresh).
// If the PC was locked, the hello waits for you to sign in, so it isn't missed on the lock screen.
let locked = false;
let lastWake = 0;
function watchWaking(powerMonitor) {
  const wake = why => {
    if (!win || Date.now() - lastWake < 60_000) return; // once per wake-up
    lastWake = Date.now();
    note(`wake: ${why}`);
    win.webContents.send('island:wake');
  };
  powerMonitor.on('lock-screen', () => { locked = true; });
  powerMonitor.on('suspend', () => { lastWake = 0; });
  powerMonitor.on('unlock-screen', () => {
    locked = false;
    wake('unlocked');
  });
  powerMonitor.on('resume', () => setTimeout(() => { if (!locked) wake('resumed'); }, 4000));
  const timer = setInterval(async () => {
    try {
      const res = await net.fetch(bb4Url + '/api/health', { signal: AbortSignal.timeout(8000) });
      seenUp = seenUp || res.ok;
      failures = 0; // it answered, however slowly: it's there
      return;
    } catch (error) {
      if (error && error.name === 'TimeoutError') { failures = 0; return; } // busy, not gone
      if (seenUp) note(`BB4 didn't answer (${failures + 1}/${GONE_CHECKS}): ${error && error.message}`);
    }
    if (!seenUp) return;
    if (++failures >= GONE_CHECKS) {
      clearInterval(timer);
      note('BB4 is gone: closing the island');
      app.quit();
    }
  }, CHECK_MS);
}

// A short log of why the island ever closes or loses its page (island.log beside its settings),
// so a vanished notch can be explained afterwards.
const LOG_FILE = path.join(app.getPath('userData'), 'island.log');
function note(text) {
  try {
    const fs = require('node:fs');
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 200_000) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${text}\n`);
  } catch {
    /* no log: nothing else to do */
  }
}
process.on('uncaughtException', error => note(`main process error: ${error && error.stack}`));
app.on('before-quit', () => note('quitting'));
app.on('render-process-gone', (_event, contents, details) => {
  note(`page gone: ${details.reason} (${details.exitCode})`);
  if (win && contents === win.webContents && details.reason !== 'clean-exit') setTimeout(() => win && win.reload(), 1000);
});
app.on('child-process-gone', (_event, details) => note(`${details.type} process gone: ${details.reason}`));

// macOS: the island's item in the menu bar (there is no tray launcher as on Windows): show the
// island, Start at login, and Quit BB4 Agents, which is Quit BB4 in the power options: BB4's
// backend stops and the island closes (scripts/start-bb4.sh would stop the backend anyway).
let menuBarItem = null;
function macMenuBar() {
  const { Menu, Tray, nativeImage } = require('electron');
  const image = nativeImage.createFromPath(app.isPackaged ? path.join(process.resourcesPath, 'bb4-512.png') : path.join(ROOT, 'assets', 'bb4-512.png'));
  menuBarItem = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 18, height: 18, quality: 'best' }));
  menuBarItem.setToolTip('BB4 Agents');
  const build = () => Menu.buildFromTemplate([
    { label: 'BB4 Agents', enabled: false },
    { type: 'separator' },
    { label: 'Show the island', click: () => win && win.webContents.send('island:shortcut') },
    {
      label: 'Start at login', type: 'checkbox', enabled: macLogin().available, checked: macLogin().on,
      click: item => {
        macLogin(item.checked);
        menuBarItem.setContextMenu(build());
      },
    },
    { type: 'separator' },
    { label: 'Quit BB4 Agents', click: () => void quitBB4('menu bar').then(done => done === 'ok' || app.quit()) },
  ]);
  menuBarItem.setContextMenu(build());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName('BB4 Agents');
  app.whenReady().then(async () => {
    if (MAC && app.isPackaged && !bb4Url) { // the .dmg's app, opened by itself
      const started = await require('./standalone.cjs').start({ net, note });
      if (started.error) {
        require('electron').dialog.showErrorBox('BB4 Agents', started.error);
        app.quit();
        return;
      }
      bb4Url = started.url;
      ROOT = started.root;
      app.on('will-quit', started.stop);
    }
    if (MAC) {
      app.dock?.hide(); // a menu-bar app: no Dock icon, like the tray launcher on Windows
      macMenuBar();
    }
    allowLoopbackAudio();
    allowMicrophone();
    create();
    companion.init(() => win, { devUrl, note, wanted: companionWanted() });
    screen.on('display-metrics-changed', () => win && place());
    screen.on('display-added', () => win && place());
    screen.on('display-removed', () => win && place());
    watchBackend();
    watchCursor();
    watchInput();
    watchClipboard();
    watchFullScreen();
    watchMedia();
    registerShortcut();
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
}
