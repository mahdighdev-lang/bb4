// The Home page's information: weather, next events, Wi-Fi/Bluetooth (from BB4's backend,
// backend/bb4/home), CPU and memory (from Electron) and the battery (from the browser).
import { useCallback, useEffect, useState } from "react";
import { type Usage, bridge } from "./bridge";

export interface Weather {
  place: string;
  temperature: number;
  summary: string;
  icon: "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";
  is_day: boolean;
  high: number | null;
  low: number | null;
}

export interface CalendarEvent {
  title: string;
  start: string; // ISO 8601
  end: string | null;
  all_day: boolean;
  location: string;
}

export interface HomeSettings {
  weather_city: string;
  calendar_set: boolean;
  calendar_host: string | null;
}

export interface SystemInfo {
  wifi: { connected: boolean; name: string | null; signal: number | null } | null;
  bluetooth: boolean | null;
  /** A Mac's battery as pmset reports it (present false: a Mac without one); null where BB4
   *  doesn't read it itself (Windows: the browser engine's battery is used). */
  battery?: { present: boolean; level: number | null; charging: boolean } | null;
}

export interface Battery {
  level: number; // 0..1
  charging: boolean;
}

export interface HomeData {
  settings: HomeSettings | null;
  weather: { enabled: boolean; weather: Weather | null; error?: string } | null;
  events: { enabled: boolean; events: CalendarEvent[]; error?: string } | null;
  system: SystemInfo | null;
  usage: Usage | null;
  battery: Battery | null;
  save(changes: Partial<{ weather_city: string; calendar_url: string }>): Promise<string | null>;
}

const MINUTE = 60_000;

/** Calls `fn` now and every `ms` while `on`. */
function useEvery(fn: () => void, ms: number, on = true) {
  useEffect(() => {
    if (!on) return;
    fn();
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, on]);
}

async function get<T>(path: string): Promise<T | null> {
  const r = await bridge().api<T>("GET", path);
  return r.ok ? (r.data ?? null) : null;
}

/** `visible`: the Home page is showing (the quick numbers update only then). */
export function useHome(visible: boolean): HomeData {
  const [settings, setSettings] = useState<HomeSettings | null>(null);
  const [weather, setWeather] = useState<HomeData["weather"]>(null);
  const [events, setEvents] = useState<HomeData["events"]>(null);
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [battery, setBattery] = useState<Battery | null>(null);

  const readSlow = useCallback(() => {
    void get<HomeSettings>("/api/home/settings").then(s => s && setSettings(s));
    void get<HomeData["weather"]>("/api/home/weather").then(w => w && setWeather(w));
    void get<HomeData["events"]>("/api/home/calendar").then(e => e && setEvents(e));
  }, []);
  const readSystem = useCallback(() => void get<SystemInfo>("/api/home/system").then(s => s && setSystem(s)), []);
  const readUsage = useCallback(() => void bridge().usage().then(setUsage), []);

  useEvery(readSlow, 15 * MINUTE);             // the backend keeps answers 15 minutes anyway
  useEvery(readSystem, 30_000, visible);
  useEvery(readUsage, 2000, visible);

  // The battery, where the PC has one (navigator.getBattery is Chromium's).
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<EventTarget & { level: number; charging: boolean }> };
    if (typeof nav.getBattery !== "function") return;
    let live = true;
    let off = () => {};
    void nav.getBattery().then(b => {
      const read = () => live && setBattery({ level: b.level, charging: b.charging });
      read();
      b.addEventListener("levelchange", read);
      b.addEventListener("chargingchange", read);
      off = () => {
        b.removeEventListener("levelchange", read);
        b.removeEventListener("chargingchange", read);
      };
    }).catch(() => {});
    return () => {
      live = false;
      off();
    };
  }, []);

  const save = useCallback(async (changes: Partial<{ weather_city: string; calendar_url: string }>) => {
    const r = await bridge().api<HomeSettings & { detail?: string }>("PUT", "/api/home/settings", changes);
    if (!r.ok) {
      const detail = (r.data as { detail?: unknown } | null)?.detail;
      return typeof detail === "string" ? detail : r.status === 0 ? "BB4 isn't reachable" : "That wasn't accepted";
    }
    if (r.data) setSettings(r.data);
    readSlow();
    return null;
  }, [readSlow]);

  return { settings, weather, events, system, usage, battery: batteryToShow(system, battery), save };
}

/** The battery to show: the system's own answer where BB4 reads one (a Mac, from pmset: on a Mac
 *  without a battery the browser engine would claim a full, charging one), else the browser's. */
export function batteryToShow(system: SystemInfo | null, browser: Battery | null): Battery | null {
  const own = system?.battery;
  if (!own) return browser;
  return own.present && own.level != null ? { level: own.level, charging: own.charging } : null;
}

/** The Wi-Fi line on Home. macOS can hide the network's name (Location Services). */
export function wifiLabel(wifi: SystemInfo["wifi"] | undefined): string {
  if (wifi == null) return "No Wi-Fi";
  if (!wifi.connected) return "Wi-Fi not connected";
  const signal = wifi.signal == null ? "" : ` · ${wifi.signal}%`;
  return wifi.name ? `${wifi.name}${wifi.signal == null ? " · ?%" : signal}` : `Wi-Fi connected${signal}`;
}

/** "Today", "Tomorrow", or the weekday for a day this week. */
export function dayLabel(start: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(start) - day(now)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return start.toLocaleDateString([], { weekday: "long" });
}

/** "14:30", or "All day". */
export function timeLabel(event: CalendarEvent): string {
  return event.all_day ? "All day" : new Date(event.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const percent = (share: number | null | undefined) => (share == null ? "–" : `${Math.round(share * 100)}%`);
