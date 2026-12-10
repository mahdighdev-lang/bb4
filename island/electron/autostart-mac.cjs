// "Start at login" on macOS (Settings, and the menu-bar item): a LaunchAgent, a small file in
// ~/Library/LaunchAgents that macOS reads when you sign in. It starts BB4 Agents.app if you built
// it (scripts/build-mac-app.sh: then macOS's permission prompts name "BB4 Agents"), else
// scripts/start-bb4.sh through your login shell (so Homebrew's python, node and claude are found).
// Turning it off deletes the file. macOS lists it under System Settings → General → Login Items.
// The file's text is a plain function, tested in autostart-mac.test.mjs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LABEL = 'com.bb4.agents';

const xml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The command macOS runs at login. `root`: the BB4 Agents folder. */
function loginCommand(root, appExists) {
  const app = path.join(root, 'BB4 Agents.app');
  if (appExists) return ['/usr/bin/open', '-a', app, '--args', '--background'];
  // the path goes in as $0, so spaces or quotes in it can't break the command; run through bash,
  // so it works even if the script lost its executable mark (a copy from a zip)
  return ['/bin/zsh', '-lc', 'exec /bin/bash "$0" --background', path.join(root, 'scripts', 'start-bb4.sh')];
}

/** The LaunchAgent's text. */
function plist(root, appExists, logDir) {
  const args = loginCommand(root, appExists).map(a => `    <string>${xml(a)}</string>`).join('\n');
  const log = xml(path.join(logDir, 'login.log'));
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>${log}</string>
  <key>StandardErrorPath</key>
  <string>${log}</string>
</dict>
</plist>
`;
}

const where = (home = os.homedir()) => ({
  file: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
  logs: path.join(home, 'Library', 'Logs', 'BB4 Agents'),
});

/** Is it on, for this BB4 Agents folder? (A file left by another copy of BB4 doesn't count.) */
function isOn(root, home) {
  try {
    const text = fs.readFileSync(where(home).file, 'utf8');
    return text.includes(xml(path.join(root, 'BB4 Agents.app'))) || text.includes(xml(path.join(root, 'scripts', 'start-bb4.sh')));
  } catch {
    return false;
  }
}

/** Turns it on (writes the file) or off (deletes it). Returns the new state. */
function set(root, on, home) {
  const { file, logs } = where(home);
  if (!on) {
    try { fs.unlinkSync(file); } catch { /* already off */ }
    return isOn(root, home);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(logs, { recursive: true });
  fs.writeFileSync(file + '.tmp', plist(root, fs.existsSync(path.join(root, 'BB4 Agents.app')), logs));
  fs.renameSync(file + '.tmp', file);
  return isOn(root, home);
}

/** Can it be offered? Only from a BB4 Agents folder that has the start script. */
const available = root => fs.existsSync(path.join(root, 'scripts', 'start-bb4.sh'));

module.exports = { LABEL, loginCommand, plist, isOn, set, available, where };
