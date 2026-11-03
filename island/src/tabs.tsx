// The island's pages. Each one is filled in by a later part of docs/plans/island.md.
import type { ReactNode } from "react";
import type { Tab } from "./state";

interface TabInfo {
  label: string;
  part: number;
  blurb: string;
  icon: ReactNode;
}

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...stroke}>
    {children}
  </svg>
);

export const TAB_INFO: Record<Tab, TabInfo> = {
  home: {
    label: "Home",
    part: 6,
    blurb: "Time, battery, CPU and memory, Wi-Fi and Bluetooth, weather and your next event.",
    icon: svg(<><path d="M4 11 12 4l8 7" /><path d="M6 10v9h12v-9" /></>),
  },
  music: {
    label: "Music",
    part: 4,
    blurb: "What's playing on this PC, with controls, cover art and synced lyrics.",
    icon: svg(<><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>),
  },
  agents: {
    label: "Agents",
    part: 9,
    blurb: "Claude, ChatGPT and Antigravity: what they are doing and how much of each limit is left.",
    icon: svg(<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />),
  },
  chat: {
    label: "Chat",
    part: 8,
    blurb: "Ask BB4 without opening the browser.",
    icon: svg(<path d="M5 5h14v10H9l-4 4z" />),
  },
  focus: {
    label: "Focus",
    part: 7,
    blurb: "A focus timer with a ring on the island.",
    icon: svg(<><circle cx="12" cy="13" r="7" /><path d="M12 13V9.5M10 3h4" /></>),
  },
  tray: {
    label: "Tray",
    part: 11,
    blurb: "Files between your phone and this PC over your own Wi-Fi.",
    icon: svg(<><path d="M4 13h4l1.5 3h5L16 13h4" /><path d="M4 13 6.5 5h11L20 13v6H4z" /></>),
  },
  clipboard: {
    label: "Clipboard",
    part: 7,
    blurb: "Your last copied texts, kept in memory only.",
    icon: svg(<><rect x="6" y="5" width="12" height="16" rx="2" /><path d="M9 3h6v4H9z" /></>),
  },
  settings: {
    label: "Settings",
    part: 6,
    blurb: "Weather city, calendar, look, sounds and moods.",
    icon: svg(<><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M4.2 6.5l2.6 1.5M17.2 16l2.6 1.5M4.2 17.5 6.8 16M17.2 8l2.6-1.5" /></>),
  },
  note: {
    label: "Note",
    part: 7,
    blurb: "One quick note, saved into BB4.",
    icon: svg(<><path d="M5 4h10l4 4v12H5z" /><path d="M9 12h6M9 16h4" /></>),
  },
};
