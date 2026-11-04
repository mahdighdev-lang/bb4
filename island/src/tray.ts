// The Tray tab's information: the phone listener (on/off, its QR code), files that came from the
// phone, and files offered to it. BB4's backend does the work (backend/bb4/tray); this asks it.
import { useCallback, useEffect, useRef, useState } from "react";
import { bridge } from "./bridge";
import { whileDialog } from "./dialogs";

export interface TrayFile {
  name: string;
  size: number | null;
  at?: number; // received: when (ms since 1970)
  id?: string; // offered: its id
}

export interface TrayState {
  phone: {
    on: boolean;
    url: string | null;
    qr: string | null;  // the QR code for `url`: a data: address of an SVG, for an <img>
    address: string | null;
    stops_in: number | null; // seconds without use until it stops by itself
    busy: boolean;      // a file is on its way
    error: string | null;
  };
  offered: TrayFile[];
  received: TrayFile[];
  folder: string;
}

export interface TrayControl {
  state: TrayState | null;
  reachable: boolean;
  starting: boolean;
  phoneOn(): Promise<void>;
  phoneOff(): Promise<void>;
  /** Asks for files on this PC (Windows' Open dialog) and offers them to the phone. */
  addFiles(): Promise<void>;
  withdraw(id: string): Promise<void>;
}

export const FAST_MS = 2000;
export const SLOW_MS = 15_000;

/** Files that weren't there before: the ones that just came from the phone. */
export function newArrivals(before: TrayFile[] | null, now: TrayFile[]): TrayFile[] {
  if (!before) return [];
  const seen = new Set(before.map(f => `${f.name}|${f.at}`));
  return now.filter(f => !seen.has(`${f.name}|${f.at}`));
}

export function fileSize(n: number | null | undefined): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** "9:12" left before it stops by itself. */
export function stopsIn(seconds: number | null): string {
  if (seconds == null) return "";
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** `visible`: the Tray tab is open. `onArrived`: a file came from the phone. `onOffered`: you
 *  added files for the phone (BB carries them off). */
export function useTray(visible: boolean, onArrived: (file: TrayFile) => void, onOffered: (count: number) => void = () => {}): TrayControl {
  const [state, setState] = useState<TrayState | null>(null);
  const [reachable, setReachable] = useState(true);
  const [starting, setStarting] = useState(false);
  const last = useRef<TrayFile[] | null>(null);
  const arrived = useRef(onArrived);
  arrived.current = onArrived;
  const offered = useRef(onOffered);
  offered.current = onOffered;

  const take = useCallback((r: { ok: boolean; status: number; data?: TrayState | null }) => {
    setReachable(r.status !== 0);
    if (!r.ok || !r.data) return;
    const fresh = newArrivals(last.current, r.data.received);
    last.current = r.data.received;
    setState(r.data);
    fresh.forEach(f => arrived.current(f));
  }, []);

  const phoneOn = Boolean(state?.phone.on);
  useEffect(() => {
    let alive = true;
    const read = () => void bridge().api<TrayState>("GET", "/api/tray").then(r => { if (alive) take(r); });
    read();
    const t = setInterval(read, visible || phoneOn ? FAST_MS : SLOW_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [visible, phoneOn, take]);

  return {
    state,
    reachable,
    starting,
    phoneOn: async () => {
      setStarting(true);
      try {
        take(await bridge().api<TrayState>("POST", "/api/tray/phone"));
      } finally {
        setStarting(false);
      }
    },
    phoneOff: async () => take(await bridge().api<TrayState>("DELETE", "/api/tray/phone")),
    addFiles: async () => {
      const paths = await whileDialog(() => bridge().trayPick());
      for (const path of paths) take(await bridge().api<TrayState>("POST", "/api/tray/offer", { path }));
      if (paths.length) offered.current(paths.length);
    },
    withdraw: async id => take(await bridge().api<TrayState>("DELETE", `/api/tray/offer/${encodeURIComponent(id)}`)),
  };
}
