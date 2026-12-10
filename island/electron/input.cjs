// When you last used the keyboard or mouse, from Windows (GetLastInputInfo; on a Mac, mac.cjs asks
// CoreGraphics): only the time of the
// last input, never which keys or where. The eyes stay awake while you type, not only while the
// mouse moves.
let api;
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    koffi.struct('BB4_LASTINPUTINFO', { cbSize: 'uint32', dwTime: 'uint32' });
    api = {
      GetLastInputInfo: user32.func('bool GetLastInputInfo(_Inout_ BB4_LASTINPUTINFO *info)'),
      GetTickCount: kernel32.func('uint32 GetTickCount()'),
    };
  } catch (error) {
    console.warn('[BB4 Island] last-input check unavailable:', error.message);
    api = null;
  }
  return api;
}

/** Milliseconds since the last keyboard or mouse input anywhere, or null if unknown. */
function idleMs() {
  if (process.platform === 'darwin') return require('./mac.cjs').idleMs(); // CoreGraphics
  const w = load();
  if (!w) return null;
  const info = { cbSize: 8, dwTime: 0 };
  if (!w.GetLastInputInfo(info)) return null;
  return (w.GetTickCount() - info.dwTime) >>> 0; // both wrap after 49 days; unsigned difference
}

module.exports = { idleMs };
