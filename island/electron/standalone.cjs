// The packaged app (the .dmg built with electron-builder, island/electron-builder.yml) contains
// only the island. BB4's backend is Python and runs from your BB4 Agents folder, so when the app
// is opened by itself (no --bb4-url) it finds that folder and starts the backend from the Python
// environment scripts/start-bb4.sh set up there, on 127.0.0.1, and stops it when the app quits.
// If BB4 is already running on that port (started by the script), the app just uses it.
// The choices are plain functions, tested in standalone.test.mjs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 8010;

/** Where scripts/start-bb4.sh notes its folder on a Mac (it writes it on every start). */
const savedRootFile = (home = os.homedir()) => path.join(home, 'Library', 'Application Support', 'BB4 Agents', 'root');

/** The folders to try, in order: BB4_ROOT, the one the script noted, then a few usual places. */
function candidates(env, home, saved) {
  const list = [env.BB4_ROOT, saved && saved.trim()];
  for (const name of ['BB4-Agents', 'BB4 Agents', 'bb4-agents', 'BB4-agents']) {
    list.push(path.join(home, name), path.join(home, 'Developer', name), path.join(home, 'Documents', name), path.join(home, 'code', name));
  }
  return [...new Set(list.filter(Boolean))];
}

/** The first folder that is a BB4 Agents folder with its Python environment, or null. */
function findRoot(list, exists = fs.existsSync) {
  return list.find(root => exists(path.join(root, 'scripts', 'start-bb4.sh')) && exists(path.join(root, 'backend', '.venv', 'bin', 'python'))) || null;
}

/** How to start the backend from `root` (like start-bb4.sh does). */
function backendCommand(root, port = PORT, env = process.env) {
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')];
  return {
    file: path.join(root, 'backend', '.venv', 'bin', 'python'),
    args: ['-m', 'bb4'],
    cwd: path.join(root, 'backend'),
    env: {
      ...env, BB4_PORT: String(port), BB4_EMBED_MODEL: 'off', BB4_CODE_MODEL: 'off',
      PATH: [env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin', ...extra].join(':'),
    },
  };
}

async function healthy(url, net) {
  try {
    return (await net.fetch(url + '/api/health', { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

/**
 * Starts (or finds) BB4 for the packaged app. Returns { url, root, stop } or { error } to show.
 * `net`: Electron's net module.
 */
async function start({ net, note = () => {}, env = process.env, home = os.homedir() }) {
  let saved = null;
  try { saved = fs.readFileSync(savedRootFile(home), 'utf8'); } catch { /* not noted yet */ }
  const root = findRoot(candidates(env, home, saved));
  if (!root) {
    return { error: 'BB4 Agents needs its folder: open Terminal in your BB4 Agents folder (the git clone) and run scripts/start-bb4.sh once. It sets everything up and notes where the folder is.' };
  }
  const url = `http://127.0.0.1:${PORT}`;
  if (await healthy(url, net)) return { url, root, stop: () => {} }; // already running
  const cmd = backendCommand(root, PORT, env);
  const child = require('node:child_process').spawn(cmd.file, cmd.args, { cwd: cmd.cwd, env: cmd.env, stdio: 'ignore' });
  note(`standalone: started BB4 from ${root} (pid ${child.pid})`);
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) return { error: `BB4 stopped right away (exit ${child.exitCode}). Run scripts/start-bb4.sh in Terminal to see why.` };
    if (await healthy(url, net)) return { url, root, stop: () => { try { child.kill(); } catch { /* gone */ } } };
    await new Promise(r => setTimeout(r, 500));
  }
  try { child.kill(); } catch { /* gone */ }
  return { error: 'BB4 did not start in time. Run scripts/start-bb4.sh in Terminal to see why.' };
}

module.exports = { PORT, savedRootFile, candidates, findRoot, backendCommand, start };
