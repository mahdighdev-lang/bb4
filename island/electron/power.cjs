// The power buttons on the island's Home page, per system. Only these commands, chosen here from
// a fixed list; nothing from the page goes into them. Tested in power.test.mjs.
//
// Windows: sleep through Windows Forms, hibernate/restart/shut down with shutdown.exe.
// macOS: pmset sleepnow; restart and shut down through System Events, like the Apple menu (apps
// with unsaved work may ask first). macOS has no hibernate button: Macs choose that themselves.
const COMMANDS = {
  win32: {
    sleep: ['powershell.exe', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState("Suspend", $false, $false)']],
    hibernate: ['shutdown.exe', ['/h']],
    restart: ['shutdown.exe', ['/r', '/t', '0']],
    shutdown: ['shutdown.exe', ['/s', '/t', '0']],
  },
  darwin: {
    sleep: ['/usr/bin/pmset', ['sleepnow']],
    restart: ['/usr/bin/osascript', ['-e', 'tell application "System Events" to restart']],
    shutdown: ['/usr/bin/osascript', ['-e', 'tell application "System Events" to shut down']],
  },
};

/** [file, args] for `action` on `platform`, or null if it isn't offered there. */
function powerCommand(platform, action) {
  const table = COMMANDS[platform];
  return table && Object.hasOwn(table, action) ? table[action] : null;
}

/** The buttons to show, in order. */
function powerActions(platform) {
  return Object.keys(COMMANDS[platform] || COMMANDS.win32);
}

/** What to tell the page when the command failed: Windows' hibernate fails when it's switched off. */
function failure(platform, action) {
  return platform === 'win32' && action === 'hibernate' ? 'off' : 'failed';
}

module.exports = { powerCommand, powerActions, failure };
