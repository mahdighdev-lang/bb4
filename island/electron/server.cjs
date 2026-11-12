// The installed app's own BB4: bb4-server.exe (the Python backend, frozen by PyInstaller) ships
// inside the installer's resources folder. When the island runs from the installer it starts that
// backend itself, so nothing else (Python, Node, scripts) has to be on the PC. A copy run from the
// project folder is still started by scripts\start-bb4.ps1, which passes --bb4-url instead.
const { app, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const cp = require('node:child_process');

const PORT = 8010; // the same as BB4 Agents from the project folder (BB4 itself uses 8000)
const URL = `http://127.0.0.1:${PORT}`;
const QUIT_EXIT_CODE = 10; // backend/bb4/api/shutdown.py: BB4 ended because you quit it
let child = null;

const resource = (...parts) => path.join(process.resourcesPath, ...parts);

function bundled() {
  const exe = resource('bb4-server', 'bb4-server.exe');
  return app.isPackaged && fs.existsSync(exe) ? exe : null;
}

async function answers() {
  try {
    const res = await net.fetch(URL + '/api/health', { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

// Start the bundled backend (unless one already answers) and wait until it does. Returns its
// address, or '' when there is no bundled backend (a copy run from the project folder).
async function start(note) {
  const exe = bundled();
  if (!exe) return '';
  if (await answers()) {
    note('BB4 was already running: using it');
    return URL;
  }
  const data = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(data, { recursive: true });
  const env = {
    ...process.env,
    BB4_PORT: String(PORT),
    BB4_DB_PATH: path.join(data, 'bb4.db'),
    BB4_EMBED_MODEL: 'off', // no local model in BB4 Agents: chat goes to your agents
    BB4_CODE_MODEL: 'off',
    BB4_ISLAND_PID: String(process.pid), // it closes itself if the island ever goes without quitting it
  };
  // The voice and speech models ship beside the backend (an existing setting wins).
  if (!env.BB4_VOICE_MODEL_DIR) env.BB4_VOICE_MODEL_DIR = resource('models', 'whisper');
  if (!env.BB4_TTS_MODEL_DIR) env.BB4_TTS_MODEL_DIR = resource('models', 'tts');

  const log = fs.openSync(path.join(app.getPath('userData'), 'server.log'), 'w');
  child = cp.spawn(exe, [], { env, cwd: data, windowsHide: true, stdio: ['ignore', log, log] });
  note(`BB4 started (pid ${child.pid})`);
  child.on('exit', code => {
    note(`BB4 ended (${code})`);
    child = null;
    if (code === QUIT_EXIT_CODE) app.quit(); // Quit BB4: the island goes too
  });
  for (let i = 0; i < 120 && child; i++) {
    if (await answers()) return URL;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  note('BB4 did not answer in time');
  return URL; // the island still shows, and its health watch closes it if BB4 never comes
}

// Closing the island closes its backend too (and every process it started).
function stop() {
  if (!child) return;
  try {
    cp.execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  child = null;
}

module.exports = { start, stop, bundled };
