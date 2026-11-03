// Is an app running full screen on the island's monitor (a game, a video, a presentation)?
// Then the island hides until you call it with the shortcut. The decision is a plain function
// (tested in fullscreen.test.mjs); probe() asks Windows for the facts through koffi.

const WS_CAPTION = 0x00c00000;
const GWL_STYLE = -16;
const MONITOR_DEFAULTTONEAREST = 2;
// The desktop and the taskbar cover the screen too, but they are not "full screen".
const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']);

const sameRect = (a, b) => a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;
const covers = (outer, inner) =>
  outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom;

/**
 * true: hide the island; false: show it; null: don't know / don't change (the island itself is
 * in front, e.g. while you use it, so whatever was decided before still holds).
 */
function isFullScreen({ own, className, style, windowRect, monitorRect, islandMonitorRect, zoomed = false, hideMaximized = false }) {
  if (own) return null;
  if (SHELL_CLASSES.has(className)) return false;
  if (!sameRect(monitorRect, islandMonitorRect)) return false; // full screen on another monitor
  if (hideMaximized && zoomed) return true;                     // "also over maximized windows"
  if ((style & WS_CAPTION) === WS_CAPTION) return false;        // a maximized window keeps its title bar
  return covers(windowRect, monitorRect);
}

let api;
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const RECT = koffi.struct('BB4_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
    const MONITORINFO = koffi.struct('BB4_MONITORINFO', { cbSize: 'uint32', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32' });
    api = {
      size: koffi.sizeof(MONITORINFO),
      GetForegroundWindow: user32.func('intptr GetForegroundWindow()'),
      GetWindowRect: user32.func('bool GetWindowRect(intptr hWnd, _Out_ BB4_RECT *rect)'),
      MonitorFromWindow: user32.func('intptr MonitorFromWindow(intptr hWnd, uint32 flags)'),
      GetMonitorInfoW: user32.func('bool GetMonitorInfoW(intptr hMonitor, _Inout_ BB4_MONITORINFO *info)'),
      GetClassNameW: user32.func('int GetClassNameW(intptr hWnd, void *name, int max)'),
      GetWindowLongPtrW: user32.func('intptr GetWindowLongPtrW(intptr hWnd, int index)'),
      IsZoomed: user32.func('bool IsZoomed(intptr hWnd)'),
    };
  } catch (error) {
    console.warn('[BB4 Island] full-screen check unavailable:', error.message);
    api = null;
  }
  return api;
}

/**
 * Asks Windows about the window in front. `ownHandle`: the island's HWND as a number;
 * `islandMonitorRect`: the island's monitor in physical pixels. Returns null when it can't tell,
 * else { hide: isFullScreen()'s answer, hwnd, rect (physical px), own }.
 */
function probe(ownHandle, islandMonitorRect, hideMaximized = false) {
  const w = load();
  if (!w) return null;
  const hwnd = w.GetForegroundWindow();
  if (!hwnd) return null;
  const windowRect = {};
  if (!w.GetWindowRect(hwnd, windowRect)) return null;
  const info = { cbSize: w.size, rcMonitor: {}, rcWork: {}, dwFlags: 0 };
  if (!w.GetMonitorInfoW(w.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), info)) return null;
  const name = Buffer.alloc(512);
  const length = w.GetClassNameW(hwnd, name, 256);
  const own = Number(hwnd) === ownHandle;
  const className = name.toString('utf16le', 0, length * 2);
  return {
    hwnd: Number(hwnd),
    rect: windowRect,
    own,
    shell: SHELL_CLASSES.has(className),
    hide: isFullScreen({
      own, className, style: Number(w.GetWindowLongPtrW(hwnd, GWL_STYLE)), windowRect,
      monitorRect: info.rcMonitor, islandMonitorRect, zoomed: w.IsZoomed(hwnd), hideMaximized,
    }),
  };
}

module.exports = { isFullScreen, probe };
