// The island on macOS: where it sits (grown out of the notch on MacBooks that have one), whether
// an app is full screen (from the window list), how long since the last key or mouse input, and
// AirDrop for the Tray. The decisions are plain functions (tested in mac.test.mjs on any system);
// probe() and idleMs() ask macOS through koffi and only run on a Mac.
//
// Nothing here needs a permission: the window list's sizes, layers and owners are readable
// without Screen Recording (only window titles would need it, and they aren't read), and the
// time since the last input is not which keys were pressed.

// ---------- where the island sits ----------

/** The menu bar's height on `display` (Electron's work area starts under it; 0 if it auto-hides). */
function menuBarHeight(display) {
  return Math.max(0, Math.round(display.workArea.y - display.bounds.y));
}

/**
 * Does this display have a camera notch? Electron doesn't say, so: it's the Mac's own screen and
 * either the menu bar is notch-tall (about 32-38 pt instead of 24) or the screen has the notched
 * models' shape (an extra strip at the top: 1512×982 instead of 16:10's 1512×945).
 */
function hasNotch(display) {
  if (!display || !display.internal) return false;
  const ratio = display.bounds.height / display.bounds.width;
  return menuBarHeight(display) >= 30 || (ratio > 0.64 && ratio < 0.66);
}

/** The notch's height in points: the menu bar matches it on notched Macs (32-38 pt); if the menu
 *  bar hides itself, 32. */
function notchHeight(display) {
  const bar = menuBarHeight(display);
  return bar >= 30 ? bar : 32;
}

/**
 * The notch's width in points. macOS knows it (NSScreen's auxiliary areas) but Electron doesn't
 * pass it on, so it is estimated: about an eighth of the screen's width in points (187 pt on a
 * 14" or 16" MacBook Pro at the default size, wider in points with "More Space"). A slightly too
 * wide guess only makes the pill a little wider than the notch; BB4_ISLAND_NOTCH_WIDTH sets it.
 */
function notchWidth(display, override) {
  const given = Number(override);
  if (Number.isFinite(given) && given >= 100 && given <= 400) return Math.round(given);
  return Math.min(240, Math.max(180, Math.round(display.bounds.width * 0.125)));
}

/**
 * The island's window position on `display`, and the notch the page must draw around.
 * - No notch: centred at the very top, like on Windows.
 * - With a notch, `mode` (BB4_ISLAND_NOTCH):
 *   "around" (default): at the very top, and the page grows the island out of the notch: every
 *     shape gets the notch's height on top, the content sits below it, and the resting pill is at
 *     least as wide as the notch, so the camera hides nothing and no sliver of notch shows.
 *   "under": the window hangs just below the notch (a plain island under it).
 *   "off": ignore the notch (the eyes are then hidden behind it at rest).
 * Returns { x, y, notch: { top, width } | null (what the page must make room for), hasNotch }.
 */
function placement(display, width, mode = '', widthOverride = undefined) {
  const notched = hasNotch(display);
  const choice = ['around', 'under', 'off'].includes(mode) ? mode : 'around';
  const x = Math.round(display.bounds.x + (display.bounds.width - width) / 2);
  if (!notched || choice === 'off') return { x, y: display.bounds.y, notch: null, hasNotch: notched };
  if (choice === 'under') return { x, y: display.bounds.y + notchHeight(display), notch: null, hasNotch: true };
  return { x, y: display.bounds.y, notch: { top: notchHeight(display), width: notchWidth(display, widthOverride) }, hasNotch: true };
}

// ---------- full screen ----------

const near = (a, b, slack) => Math.abs(a - b) <= slack;
const centre = w => ({ x: w.x + w.width / 2, y: w.y + w.height / 2 });
const inside = (p, b) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;

/**
 * From the window list (front to back: { number, pid, layer, x, y, width, height, alpha }, in
 * points, like Electron's screen coordinates): should the island hide?
 * true: hide; false: show; null: the island's own app is in front (keep the last answer).
 * Also returns `front`, the app window in front, for the "App behind" glass.
 *
 * Full screen on a Mac: the window covers the whole display, menu bar included (a full-screen
 * app in its own Space, a game, a slideshow). "Maximized" (Settings): it fills the work area.
 */
function fullScreenFromWindows({ windows, ownPid, display, hideMaximized = false }) {
  const front = windows.find(w => w.layer === 0 && w.width > 50 && w.height > 50 && w.alpha !== 0);
  if (!front) return { hide: false, front: null };
  if (front.pid === ownPid) return { hide: null, front: null, own: true };
  const rect = { left: front.x, top: front.y, right: front.x + front.width, bottom: front.y + front.height };
  const out = { front: { hwnd: front.number, rect } };
  const b = display.bounds;
  if (!inside(centre(front), b)) return { ...out, hide: false }; // on another display
  const covers = front.x <= b.x && front.y <= b.y && front.x + front.width >= b.x + b.width && front.y + front.height >= b.y + b.height;
  if (covers) return { ...out, hide: true };
  const wa = display.workArea;
  const fills = near(front.x, wa.x, 4) && near(front.y, wa.y, 4) && near(front.width, wa.width, 8) && near(front.height, wa.height, 8);
  return { ...out, hide: Boolean(hideMaximized && fills) };
}

// ---------- asking macOS (koffi) ----------

let api;
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi');
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    koffi.struct('BB4_CGRect', { x: 'double', y: 'double', width: 'double', height: 'double' });
    const CFStringCreateWithCString = cf.func('void *CFStringCreateWithCString(void *alloc, const char *text, uint32_t encoding)');
    const key = name => CFStringCreateWithCString(null, name, 0x08000100); // the keys' text is their name
    api = {
      CGWindowListCopyWindowInfo: cg.func('void *CGWindowListCopyWindowInfo(uint32_t option, uint32_t relativeTo)'),
      CGRectMakeWithDictionaryRepresentation: cg.func('bool CGRectMakeWithDictionaryRepresentation(void *dict, _Out_ BB4_CGRect *rect)'),
      CGEventSourceSecondsSinceLastEventType: cg.func('double CGEventSourceSecondsSinceLastEventType(int32_t state, uint32_t type)'),
      CFArrayGetCount: cf.func('long CFArrayGetCount(void *array)'),
      CFArrayGetValueAtIndex: cf.func('void *CFArrayGetValueAtIndex(void *array, long index)'),
      CFDictionaryGetValue: cf.func('void *CFDictionaryGetValue(void *dict, void *key)'),
      CFNumberGetInt: cf.func('CFNumberGetValue', 'bool', ['void *', 'int', koffi.out(koffi.pointer('int64_t'))]),
      CFNumberGetDouble: cf.func('CFNumberGetValue', 'bool', ['void *', 'int', koffi.out(koffi.pointer('double'))]),
      CFRelease: cf.func('void CFRelease(void *object)'),
      keys: {
        number: key('kCGWindowNumber'), pid: key('kCGWindowOwnerPID'), layer: key('kCGWindowLayer'),
        bounds: key('kCGWindowBounds'), alpha: key('kCGWindowAlpha'),
      },
    };
  } catch (error) {
    console.warn('[BB4 Island] macOS window list unavailable:', error.message);
    api = null;
  }
  return api;
}

const ON_SCREEN_ONLY = 1;          // kCGWindowListOptionOnScreenOnly
const EXCLUDE_DESKTOP = 16;        // kCGWindowListExcludeDesktopElements
const SINT64 = 4, DOUBLE = 13;     // kCFNumberSInt64Type, kCFNumberDoubleType

/** The windows on screen, front to back, or null if macOS can't be asked. */
function windowList() {
  const w = load();
  if (!w) return null;
  const list = w.CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0);
  if (!list) return null;
  try {
    const int = (dict, key) => {
      const value = w.CFDictionaryGetValue(dict, key);
      const out = [0];
      return value && w.CFNumberGetInt(value, SINT64, out) ? Number(out[0]) : null;
    };
    const windows = [];
    const count = Number(w.CFArrayGetCount(list));
    for (let i = 0; i < count; i++) {
      const dict = w.CFArrayGetValueAtIndex(list, i);
      const boundsDict = w.CFDictionaryGetValue(dict, w.keys.bounds);
      const rect = {};
      if (!boundsDict || !w.CGRectMakeWithDictionaryRepresentation(boundsDict, rect)) continue;
      const alphaValue = w.CFDictionaryGetValue(dict, w.keys.alpha);
      const alpha = [1];
      if (alphaValue) w.CFNumberGetDouble(alphaValue, DOUBLE, alpha);
      windows.push({
        number: int(dict, w.keys.number), pid: int(dict, w.keys.pid), layer: int(dict, w.keys.layer),
        x: rect.x, y: rect.y, width: rect.width, height: rect.height, alpha: alpha[0],
      });
    }
    return windows;
  } finally {
    w.CFRelease(list);
  }
}

/** Like fullscreen.probe() on Windows: { hide, hwnd, rect, own, shell } or null if it can't tell. */
function probe(display, hideMaximized = false) {
  const windows = windowList();
  if (!windows) return null;
  const now = fullScreenFromWindows({ windows, ownPid: process.pid, display, hideMaximized });
  return {
    hide: now.hide,
    own: Boolean(now.own),
    shell: !now.front, // nothing in front but the desktop
    hwnd: now.front ? now.front.hwnd : 0,
    rect: now.front ? now.front.rect : null,
  };
}

/** Milliseconds since the last keyboard or mouse input, or null. */
function idleMs() {
  const w = load();
  if (w) {
    // kCGEventSourceStateHIDSystemState, kCGAnyInputEventType
    const seconds = w.CGEventSourceSecondsSinceLastEventType(1, 0xffffffff);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  }
  try {
    return require('electron').powerMonitor.getSystemIdleTime() * 1000; // whole seconds
  } catch {
    return null;
  }
}

// ---------- the Tray: AirDrop instead of Quick Share ----------

const AIRDROP_APPS = [
  '/System/Library/CoreServices/Finder.app/Contents/Applications/AirDrop.app',
  '/System/Library/CoreServices/AirDrop.app',
];

/** The AirDrop window's app, or null if this macOS doesn't have one where we look. */
function airdropApp(exists = require('node:fs').existsSync) {
  return AIRDROP_APPS.find(p => exists(p)) || null;
}

// Copies that password managers mark as secret or temporary (nspasteboard.org): never kept.
const PRIVATE_FORMATS = ['org.nspasteboard.ConcealedType', 'org.nspasteboard.TransientType', 'org.nspasteboard.AutoGeneratedType'];

module.exports = {
  menuBarHeight, hasNotch, notchHeight, notchWidth, placement, fullScreenFromWindows, probe, idleMs, windowList, airdropApp, PRIVATE_FORMATS,
};
