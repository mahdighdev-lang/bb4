// What the island says and offers that differs between Windows and macOS. The platform comes from
// Electron (bridge().config().platform); in a plain browser or in tests it is Windows, as before.
import { useEffect, useState } from "react";
import { type Notch, type PowerAction, bridge } from "./bridge";

export type Platform = "win32" | "darwin" | string;

export const isMac = (platform: Platform | undefined) => platform === "darwin";

export interface PlatformText {
  computer: string;      // "PC" / "Mac"
  system: string;        // "Windows" / "macOS"
  startLabel: string;    // the Settings switch
  startNote: string;
  startMissing: string;  // when it can't be offered
  accentLabel: string;   // the glass tint
  shareLabel: string;    // the Tray's second way to share
  shareTitle: string;
  phoneHelp: string;     // under "Connect your phone"
  powerTitle: string;    // the ⏻ button's tooltip
  quitFrom: string;      // where else BB4 can be quit, if Quit BB4 didn't work
}

const WINDOWS: PlatformText = {
  computer: "PC",
  system: "Windows",
  startLabel: "Start BB4 with Windows",
  startNote: "BB4 and the island start when you sign in, without opening the browser, and BB says hello.",
  startMissing: "Build BB4.exe first (scripts\\build-exe.ps1) to start BB4 with Windows.",
  accentLabel: "Windows accent",
  shareLabel: "Open Quick Share",
  shareTitle: "Windows' Quick Share, for Android phones",
  phoneHelp: "On the same Wi-Fi: no app, no account. If the link won't load on the phone, Windows Firewall needs to allow port 8765 (see the README).",
  powerTitle: "Sleep, hibernate, restart, shut down or quit BB4",
  quitFrom: "the tray icon",
};

const MAC: PlatformText = {
  computer: "Mac",
  system: "macOS",
  startLabel: "Start at login",
  startNote: "BB4 and the island start when you log in to your Mac, and BB says hello. macOS lists it under Login Items.",
  startMissing: "Start at login works from the BB4 Agents folder (scripts/start-bb4.sh).",
  accentLabel: "Accent colour",
  shareLabel: "Open AirDrop",
  shareTitle: "AirDrop, for iPhones and other Macs (files land in Downloads)",
  phoneHelp: "On the same Wi-Fi: no app, no account. If the macOS firewall is on, it asks once whether Python may accept incoming connections: allow it.",
  powerTitle: "Sleep, restart, shut down or quit BB4",
  quitFrom: "the menu-bar icon",
};

export function platformText(platform: Platform | undefined): PlatformText {
  return isMac(platform) ? MAC : WINDOWS;
}

/** The power buttons offered: a Mac has no hibernate. */
export function powerActions(platform: Platform | undefined): PowerAction[] {
  return isMac(platform) ? ["sleep", "restart", "shutdown"] : ["sleep", "hibernate", "restart", "shutdown"];
}

/** "Control+Alt+A" → "Ctrl+Alt+A" on Windows; "⌃⌥A" on a Mac (Control, Option, Shift, Command). */
export function shortcutLabel(accelerator: string, platform?: Platform): string {
  if (!isMac(platform)) return accelerator.replace(/\b(Control|CommandOrControl|CmdOrCtrl)\b/g, "Ctrl");
  const keys: Record<string, string> = {
    control: "⌃", ctrl: "⌃", alt: "⌥", option: "⌥", shift: "⇧", command: "⌘", cmd: "⌘",
    super: "⌘", meta: "⌘", commandorcontrol: "⌘", cmdorctrl: "⌘",
  };
  return accelerator.split("+").map(k => keys[k.toLowerCase()] ?? k).join("");
}

/** A Mac's camera notch to draw the island around (null elsewhere), kept up to date when the
 *  main screen or its resolution changes. */
export function useNotch(): Notch | null {
  const [notch, setNotch] = useState<Notch | null>(() => bridge().config().notch ?? null);
  useEffect(() => bridge().onNotch?.(n => setNotch(n ?? null)), []);
  return notch;
}
