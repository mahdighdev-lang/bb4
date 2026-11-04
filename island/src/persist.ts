// Every island setting kept in the page's storage ("bb4-island-..." keys) also goes to a file the
// main process writes at once, so it survives BB4 stopping the island hard. Imported first, so it
// sees every change; the modules themselves keep using localStorage as before.
import { bridge } from "./bridge";

const OURS = "bb4-island";

function save(key: string, value: string | null) {
  const b = bridge();
  if (key.startsWith(OURS) && typeof b.saveSetting === "function") b.saveSetting(key, value);
}

try {
  const storage = Storage.prototype;
  const setItem = storage.setItem;
  const removeItem = storage.removeItem;
  storage.setItem = function (key: string, value: string) {
    setItem.call(this, key, value);
    if (this === localStorage) save(key, String(value));
  };
  storage.removeItem = function (key: string) {
    removeItem.call(this, key);
    if (this === localStorage) save(key, null);
  };
  // what's there now (settings from before this file existed) goes to the file too
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) save(key, localStorage.getItem(key));
  }
} catch {
  /* no storage: nothing to keep */
}
