// BB's own window (companion.cjs) with a stand-in for Electron: with BB switched off in Settings
// there is no window at all, and switching it on and off makes and closes it.
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);

const windows = [];
class FakeWindow {
  constructor() {
    this.events = {};
    this.destroyed = false;
    this.webContents = { events: {}, on: (e, f) => (this.webContents.events[e] = f), send: vi.fn(), setWindowOpenHandler() {}, reload: vi.fn() };
    windows.push(this);
  }
  on(e, f) { this.events[e] = f; }
  setIgnoreMouseEvents() {}
  setBounds() {}
  setAlwaysOnTop() {}
  showInactive() {}
  hide() {}
  loadFile() {}
  loadURL() {}
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; }
  close() { this.destroyed = true; this.events.closed?.(); }
}
const listeners = {};
const fakeElectron = {
  BrowserWindow: FakeWindow,
  ipcMain: { on: (name, f) => (listeners[name] = f) },
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
};

function load() {
  require.cache[require.resolve("electron")] = { id: "electron", filename: "electron", loaded: true, exports: fakeElectron };
  delete require.cache[require.resolve("./companion.cjs")];
  return require("./companion.cjs");
}

const island = { webContents: { send: vi.fn() }, getBounds: () => ({ x: 760, y: 0, width: 400, height: 40 }) };
const alive = () => windows.filter(w => !w.destroyed);

describe("BB's window", () => {
  beforeEach(() => {
    windows.length = 0;
    island.webContents.send.mockClear();
  });

  it("isn't made while BB is switched off, and is made once it's switched on", () => {
    const companion = load();
    companion.init(() => island, { wanted: false });
    expect(windows).toHaveLength(0);
    companion.setWanted(true);
    expect(alive()).toHaveLength(1);
    companion.setWanted(true); // no second window
    expect(windows).toHaveLength(1);
  });

  it("closes when BB is switched off, BB home first, and isn't made again by itself", () => {
    vi.useFakeTimers();
    try {
      const companion = load();
      companion.init(() => island, {});
      expect(alive()).toHaveLength(1);
      const [first] = windows;
      companion.setWanted(false);
      expect(first.destroyed).toBe(true);
      expect(island.webContents.send).toHaveBeenCalledWith("island:companion-home");
      first.webContents.events["render-process-gone"]?.({}, { reason: "killed" }); // its page ending
      // the island asking BB out while switched off: BB stays home, nothing is made
      listeners["island:companion"]({ sender: island.webContents }, { mode: "dance" });
      vi.advanceTimersByTime(5000);
      expect(alive()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an old window closing late doesn't take the new one with it", () => {
    const companion = load();
    companion.init(() => island, {});
    const [first] = windows;
    companion.setWanted(false);
    companion.setWanted(true);
    const second = windows[1];
    first.events.closed(); // the old window's 'closed' arrives after the new one exists
    first.webContents.events["render-process-gone"]({}, { reason: "killed" });
    expect(second.destroyed).toBe(false);
    // the new window still works: it is ready, then BB goes out in it
    listeners["companion:ready"]({ sender: second.webContents });
    listeners["island:companion"]({ sender: island.webContents }, { mode: "dance" });
    expect(second.webContents.send).toHaveBeenCalledWith("companion:state", expect.objectContaining({ mode: "dance" }));
  });
});
