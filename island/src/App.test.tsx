import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Island } from "./App";
import type { MediaState, MediaUpdate } from "./media";
import type { Clip } from "./bridge";
import { play, soundSettings } from "./sound";
import { setLook } from "./look";

vi.mock("./sound", async original => ({ ...(await original<typeof import("./sound")>()), play: vi.fn() }));

// the system's sound, as the equalizer hears it
const audio = vi.hoisted(() => ({ playing: false }));
vi.mock("./audio", async () => {
  const { newMeter } = await import("./levels");
  const meter = { current: newMeter() };
  return { useAudioLevels: () => ({ meter, playing: audio.playing }) };
});
const played = () => vi.mocked(play).mock.calls.map(call => call[0]);

type Listener<T> = (value: T) => void;
const fullScreenListeners: Listener<boolean>[] = [];
const shortcutListeners: Listener<void>[] = [];
const wakeListeners: Listener<void>[] = [];
const inputListeners: Listener<void>[] = [];
const companionHome: Listener<void>[] = [];
const companionDone: Listener<string>[] = [];
const bridge = {
  setInteractive: vi.fn(),
  setFocused: vi.fn(),
  onCursor: vi.fn(() => () => {}),
  onFullScreen: (l: Listener<boolean>) => (fullScreenListeners.push(l), () => {}),
  onShortcut: (l: Listener<void>) => (shortcutListeners.push(l), () => {}),
  onWake: (l: Listener<void>) => (wakeListeners.push(l), () => {}),
  companion: vi.fn(),
  companionBeat: vi.fn(),
  onCompanionHome: (l: Listener<void>) => (companionHome.push(l), () => {}),
  onCompanionDone: (l: Listener<string>) => (companionDone.push(l), () => {}),
  config: () => ({ shortcut: "Control+Alt+A", keepHidden: false }),
  onMedia: (l: Listener<MediaUpdate>) => (mediaListeners.push(l), () => {}),
  mediaNow: async (): Promise<MediaUpdate> => ({ state: null, cover: null }),
  mediaControl: vi.fn(async () => true),
  setLyrics: vi.fn(async (on: boolean) => on),
  wallpaper: vi.fn(async (): Promise<string | null> => "data:image/jpeg;base64,AAAA"),
  api: vi.fn(async (method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data?: any }> =>
    homeApi(method, path, body)),
  usage: async () => ({ cpu: 0.23, memory: 0.61, memoryTotal: 16e9 }),
  apiAudio: vi.fn(async (_path: string, _payload: unknown) => ({ ok: false, status: 0 })),
  power: vi.fn(async (_action: string) => "ok" as const),
  quit: vi.fn(async (): Promise<"ok" | "failed"> => "ok"),
  autostart: vi.fn(async (on?: boolean) => ({ available: true, on: Boolean(on) })),
  saveSetting: vi.fn(),
  appBehind: vi.fn(async () => null),
  onFrontChanged: () => () => {},
  onInput: (l: Listener<void>) => (inputListeners.push(l), () => {}),
  clips: async () => clipsNow,
  onClips: (l: Listener<Clip[]>) => (clipListeners.push(l), () => {}),
  copyClip: vi.fn(async (_text: string) => true),
  saveNote: vi.fn(async (_text: string) => ({ ok: true, path: String.raw`C:\Users\me\Documents\Note 2026-11-04.txt` })),
  trayPick: vi.fn(async (): Promise<string[]> => ["C:/Users/me/report.pdf"]),
  trayOpen: vi.fn(async (_name: string, _folder: boolean) => true),
  quickShare: vi.fn(async () => true),
  forgetClip: vi.fn(async (_text?: string) => clipsNow),
  setHideMaximized: vi.fn(),
  accentColor: async () => null,
};
const mediaListeners: Listener<MediaUpdate>[] = [];

let chatAsked: string[] = [];
let clipsNow: Clip[] = [];
let pinsNow: { id: number; text: string; created_at: string }[] = [];
const clipListeners: Listener<Clip[]>[] = [];
// BB4's Tray API (backend/bb4/tray) as the island sees it
let trayNow: any = null;
function trayFresh() {
  return { phone: { on: false, url: null, qr: null, address: null, stops_in: null, busy: false, error: null },
    offered: [], received: [], folder: "C:/Users/me/Downloads/BB4" };
}
function trayApi(method: string, path: string, body?: unknown) {
  const ok = (data: unknown) => ({ ok: true, status: 200, data });
  trayNow ??= trayFresh();
  if (path === "/api/tray/phone" && method === "POST") {
    trayNow.phone = { ...trayNow.phone, on: true, url: "http://192.168.1.20:50123/tok/", address: "192.168.1.20", stops_in: 600,
      qr: "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E" };
  }
  if (path === "/api/tray/phone" && method === "DELETE") trayNow.phone = trayFresh().phone;
  if (path === "/api/tray/offer" && method === "POST") {
    const p = (body as { path: string }).path;
    trayNow.offered = [...trayNow.offered, { id: "ab12", name: p.split("/").pop(), size: 2048 }];
  }
  if (path.startsWith("/api/tray/offer/") && method === "DELETE") trayNow.offered = [];
  return ok(JSON.parse(JSON.stringify(trayNow)));
}
let agentsNow: any = null; // what BB4's /api/agents answers (null: not reachable)

// BB4's Home API as the island sees it
const homeState = { weather_city: "", calendar_url: "", note: "" };
function homeApi(method: string, path: string, body?: unknown) {
  const ok = (data: unknown) => ({ ok: true, status: 200, data });
  const settings = () => ({
    weather_city: homeState.weather_city,
    calendar_set: Boolean(homeState.calendar_url),
    calendar_host: homeState.calendar_url ? "calendar.example.com" : null,
  });
  if (path === "/api/home/settings") {
    if (method === "PUT") {
      const b = body as Partial<typeof homeState>;
      if (b.calendar_url && !/^(https|webcal):\/\//.test(b.calendar_url)) {
        return { ok: false, status: 422, data: { detail: "calendar address must start with https:// or webcal://" } };
      }
      Object.assign(homeState, b);
    }
    return ok(settings());
  }
  if (path === "/api/home/weather") {
    return ok(homeState.weather_city
      ? { enabled: true, weather: { place: "Lisbon, Portugal", temperature: 18.4, summary: "Partly cloudy", icon: "partly", is_day: true, high: 21, low: 9.5 } }
      : { enabled: false, weather: null });
  }
  if (path === "/api/home/calendar") {
    const soon = new Date(Date.now() + 3600_000).toISOString();
    return ok(homeState.calendar_url
      ? { enabled: true, events: [{ title: "Dentist", start: soon, end: null, all_day: false, location: "Main St 4" }] }
      : { enabled: false, events: [] });
  }
  if (path === "/api/home/note") {
    if (method === "PUT") homeState.note = (body as { body: string }).body;
    return ok({ body: homeState.note, project_id: homeState.note ? 7 : null, updated_at: null });
  }
  if (path === "/api/home/pins") {
    if (method === "POST") {
      const text = (body as { text: string }).text;
      if (!pinsNow.some(p => p.text === text)) pinsNow = [{ id: pinsNow.length + 1, text, created_at: "" }, ...pinsNow];
    }
    return ok([...pinsNow]);
  }
  if (path.startsWith("/api/home/pins/") && method === "DELETE") {
    const id = Number(path.split("/").pop());
    pinsNow = pinsNow.filter(p => p.id !== id);
    return { ok: true, status: 204, data: null };
  }
  // BB4 Agents: the Chat tab's answers come from the agents (here Codex, Claude signed out)
  if (path === "/api/agents/chat" && method === "POST") {
    const content = (body as { content: string }).content;
    chatAsked.push(content);
    return ok({ agent: "codex", reply: `You said: ${content.slice(0, 40)}`, session: "thread-1234",
      skipped: [{ agent: "claude", why: "needs you to sign in" }] });
  }
  if (path === "/api/voice/tts/status") {
    return ok({ available: true, voices: [{ id: "kokoro:af_heart", label: "Heart" }, { id: "kokoro:bm_george", label: "George" }], current: "kokoro:af_heart" });
  }
  if (path === "/api/voice/tts/voice") return ok({});
  if (path === "/api/voice/status") return ok({ available: true });
  const asked = /^\/api\/agents\/(\w+)\/chat$/.exec(path);
  if (asked && method === "POST") {
    const r = agentReplies[asked[1]] ?? { status: 502, data: { detail: "No answer", kind: "failed", next: null } };
    return { ok: r.status === 200, status: r.status, data: r.data };
  }
  if (path.startsWith("/api/tray")) return trayApi(method, path, body);
  if (path === "/api/agents") return agentsNow ? ok(agentsNow) : { ok: false, status: 0 };
  if (path === "/api/agents/settings" && method === "PUT" && agentsNow) {
    const preferred = (body as { preferred?: string }).preferred;
    if (preferred) agentsNow = { ...agentsNow, order: [preferred, ...agentsNow.order.filter((i: string) => i !== preferred)], preferred };
    return ok(agentsNow);
  }
  if (path === "/api/home/system") {
    return ok({ wifi: { connected: true, name: "Galaxy S21", signal: 93 }, bluetooth: true });
  }
  return { ok: false, status: 403 };
}
const song = (changes: Partial<MediaState> = {}): MediaState => ({
  app: "Spotify!Spotify", app_name: "Spotify", title: "One More Time", artist: "Daft Punk", album: "Discovery",
  playing: true, position_ms: 60_000, duration_ms: 320_000, measured_at: Date.now() / 1000,
  track_id: "t1", has_cover: true, ...changes,
});
const playSong = (state: MediaState | null, extra: Partial<MediaUpdate> = {}) =>
  act(() => mediaListeners.forEach(l => l({ state, cover: state ? "data:image/png;base64,AAAA" : null, ...extra })));
const LYRICS = {
  kind: "synced" as const,
  lines: [
    { t: 0, text: "One more time" },
    { t: 59_000, text: "We're gonna celebrate" },
    { t: 63_000, text: "Oh yeah, all right" },
    { t: 67_000, text: "" },
  ],
};

function island() {
  return document.querySelector<HTMLElement>(".island")!;
}

// A real mouse always hovers first, which turns the pill into the peek before the click lands.
async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.hover(island());
  await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
}

describe("Island", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.setInteractive.mockClear();
    bridge.setFocused.mockClear();
  });

  it("rests as a pill showing the time", () => {
    render(<Island />);
    expect(island()).toHaveAttribute("data-mode", "rest");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/\d{1,2}:\d{2}/);
  });

  it("takes clicks only while the pointer is over it, and peeks meanwhile", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await user.hover(island());
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByText("Click to open")).toBeInTheDocument();
    await user.unhover(island());
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(false);
    expect(island()).toHaveAttribute("data-mode", "rest");
  });

  it("opens with its pages on click and takes focus", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    expect(island()).toHaveAttribute("data-mode", "expanded");
    expect(bridge.setFocused).toHaveBeenLastCalledWith(true);
    expect(screen.getAllByRole("tab")).toHaveLength(8);
    expect(screen.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("CPU");
  });

  it("switches pages", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Music" }));
    expect(screen.getByRole("tab", { name: "Music" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/Nothing is playing/);
  });

  it("closes on Escape, on the close button and when it loses focus", async () => {
    const user = userEvent.setup();
    render(<Island />);

    await open(user);
    await user.keyboard("{Escape}");
    expect(island()).toHaveAttribute("data-mode", "rest");
    expect(bridge.setFocused).toHaveBeenLastCalledWith(false);

    await open(user);
    await user.click(screen.getByRole("button", { name: "Close the island" }));
    expect(island()).toHaveAttribute("data-mode", "rest");

    await open(user);
    act(() => {
      fireEvent.blur(window);
    });
    expect(island()).toHaveAttribute("data-mode", "rest");
  });

  it("draws its shape at the mode's size", async () => {
    const user = userEvent.setup();
    render(<Island />);
    // jsdom has no reduced-motion setting or real frames here, so the shape is applied directly
    expect(island().style.width).toBe("190px");
    await open(user);
    await act(() => new Promise(r => setTimeout(r, 1200)));
    expect(island().style.width).toBe("680px");
  });
});

describe("Full screen and shortcut", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    fullScreenListeners.length = 0;
    shortcutListeners.length = 0;
  });

  it("hides in full screen, drops down on the shortcut, and hides again 2 s later", async () => {
    render(<Island />);
    act(() => fullScreenListeners.forEach(l => l(true)));
    expect(island()).toHaveAttribute("data-mode", "hidden");

    act(() => shortcutListeners.forEach(l => l()));
    expect(island()).toHaveAttribute("data-mode", "peek");

    await act(() => new Promise(r => setTimeout(r, 1500)));
    expect(island()).toHaveAttribute("data-mode", "peek");
    await act(() => new Promise(r => setTimeout(r, 800)));
    expect(island()).toHaveAttribute("data-mode", "hidden");

    act(() => fullScreenListeners.forEach(l => l(false)));
    expect(island()).toHaveAttribute("data-mode", "rest");
  });

  it("can also hide over maximized windows, or always, from Settings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByText("Ctrl+Alt+A")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Also over maximized windows" }));
    expect(bridge.setHideMaximized).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole("button", { name: "Always" }));
    expect(island()).toHaveAttribute("data-mode", "hidden");
    act(() => shortcutListeners.forEach(l => l()));
    expect(island()).toHaveAttribute("data-mode", "peek");
    await user.hover(island());
    await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Over full-screen apps" }));
    expect(bridge.setHideMaximized).toHaveBeenLastCalledWith(false);
    expect(island()).not.toHaveAttribute("data-mode", "hidden");
  });

  it("stays while the pointer is on it", async () => {
    const user = userEvent.setup();
    render(<Island />);
    act(() => fullScreenListeners.forEach(l => l(true)));
    act(() => shortcutListeners.forEach(l => l()));
    await user.hover(island());
    await act(() => new Promise(r => setTimeout(r, 2400)));
    expect(island()).toHaveAttribute("data-mode", "peek");
  });
});

describe("Music", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    mediaListeners.length = 0;
    bridge.mediaControl.mockClear();
  });

  it("shows the cover on the pill while a song plays, and the song when you hover", async () => {
    const user = userEvent.setup();
    render(<Island />);
    expect(screen.queryByRole("img", { name: /Cover of/ })).toBeNull();
    playSong(song());
    expect(screen.getByRole("img", { name: "Cover of One More Time" })).toBeInTheDocument();
    await user.hover(island());
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("One More TimeDaft Punk");
  });

  it("shows the empty cover instead of a broken picture when the artwork won't load", () => {
    render(<Island />);
    playSong(song());
    fireEvent.error(screen.getByRole("img", { name: "Cover of One More Time" }));
    expect(screen.queryByRole("img", { name: /Cover of/ })).toBeNull();
  });

  it("opens straight on the Music page, with the song, its progress and the controls", async () => {
    const user = userEvent.setup();
    render(<Island />);
    playSong(song());
    await open(user);
    expect(screen.getByRole("tab", { name: "Music" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "One More Time" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Position in the song" })).toHaveAttribute("aria-valuemax", "320");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("5:20");
  });

  it("plays, pauses, skips and seeks", async () => {
    const user = userEvent.setup();
    render(<Island />);
    playSong(song());
    await open(user);
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(bridge.mediaControl).toHaveBeenLastCalledWith("toggle", undefined);
    // shown as paused at once, before Spotify confirms
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(bridge.mediaControl).toHaveBeenLastCalledWith("next", undefined);
    screen.getByRole("slider").focus();
    await user.keyboard("{ArrowRight}");
    const [action, position] = bridge.mediaControl.mock.calls.at(-1) as unknown as [string, number];
    expect(action).toBe("seek");
    expect(position).toBeGreaterThanOrEqual(65_000);
    expect(position).toBeLessThan(67_000);
  });

  it("forgets the song when the player closes", () => {
    render(<Island />);
    playSong(song());
    playSong(null);
    expect(screen.queryByRole("img", { name: /Cover of/ })).toBeNull();
  });
});

describe("Look", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.wallpaper.mockClear();
  });

  it("switches between solid and glass; glass shows the wallpaper through the whole notch", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    expect(island()).toHaveAttribute("data-look", "solid");
    expect(document.querySelectorAll("[data-backdrop]")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Glass" }));
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(island()).toHaveAttribute("data-look", "glass");
    expect(bridge.wallpaper).toHaveBeenCalled();
    const backdrops = document.querySelectorAll(".shell [data-backdrop]");
    expect(backdrops).toHaveLength(1); // one shape, one backdrop: no join to show
    expect(backdrops[0].getAttribute("href")).toContain("data:image/jpeg");
    // and it already has the notch's outline, without waiting for the island to move
    expect(document.querySelector(".shell [data-notch]")!.getAttribute("d")).toMatch(/^M 0 0/);
    expect(screen.getByRole("button", { name: "Wallpaper" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Solid" }));
    expect(island()).toHaveAttribute("data-look", "solid");
    expect(document.querySelectorAll("[data-backdrop]")).toHaveLength(0);
    expect(document.querySelector(".shell [data-notch]")!.getAttribute("d")).toMatch(/^M 0 0/);
  });

  it("keeps the glass dark when there is no wallpaper to show", async () => {
    const user = userEvent.setup();
    bridge.wallpaper.mockImplementation(async () => null);
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Glass" }));
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(document.querySelector("[data-backdrop]")).toBeNull();
    bridge.wallpaper.mockImplementation(async () => "data:image/jpeg;base64,AAAA");
    await user.click(screen.getByRole("button", { name: "Solid" }));
  });
});

describe("Home", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    mediaListeners.length = 0;
    Object.assign(homeState, { weather_city: "", calendar_url: "" });
  });

  it("shows the time, this PC, and asks for a city before any weather", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await act(() => new Promise(r => setTimeout(r, 50)));
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("Galaxy S21 · 93%");
    expect(panel).toHaveTextContent("Bluetooth on");
    expect(screen.getByRole("meter", { name: "CPU" })).toHaveAttribute("aria-valuenow", "23");
    expect(screen.getByRole("meter", { name: "Memory" })).toHaveAttribute("aria-valuenow", "61");
    expect(screen.queryByRole("region", { name: "Next events" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add your city for the weather" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("shows weather and events once set in Settings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.type(screen.getByLabelText("Weather city"), "Lisbon{Enter}");
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Calendar address"), "ftp://nope{Enter}");
    expect(await screen.findByText(/must start with https/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Calendar address"));
    await user.type(screen.getByLabelText("Calendar address"), "webcal://calendar.example.com/secret.ics{Enter}");
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(screen.getByLabelText("Calendar address")).toHaveAttribute("placeholder", expect.stringContaining("calendar.example.com"));

    await user.click(screen.getByRole("tab", { name: "Home" }));
    await act(() => new Promise(r => setTimeout(r, 50)));
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("18° Partly cloudy");
    expect(panel).toHaveTextContent("Lisbon, Portugal · 21° / 10°");
    expect(screen.getByRole("region", { name: "Next events" })).toHaveTextContent("Dentist");
  });

  it("plays and pauses from the music card", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Home" }));
    playSong(song());
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(bridge.mediaControl).toHaveBeenLastCalledWith("toggle", undefined);
  });
});

describe("Focus, clipboard and note", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    localStorage.removeItem("bb4-island-focus");
    clipsNow = [];
    pinsNow = [];
    clipListeners.length = 0;
    homeState.note = "";
    vi.mocked(play).mockClear();
  });

  const page = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await open(user);
    await user.click(screen.getByRole("tab", { name }));
  };

  it("sets a time with the wheels or a preset, and says when it will be done", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await page(user, "Focus");
    const minutes = screen.getByRole("spinbutton", { name: "Minutes" });
    expect(minutes).toHaveAttribute("aria-valuenow", "25");
    minutes.focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(minutes).toHaveAttribute("aria-valuenow", "27");
    expect(played()).toContain("tick"); // each step ticks, and the numbers roll up
    expect(minutes.querySelector(".wheel-track")).toHaveClass("up");
    await user.click(screen.getByRole("button", { name: "50 min" }));
    expect(screen.getByRole("spinbutton", { name: "Minutes" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/Done at/);
  });

  it("switches to the alarm, sets it for weekdays, and says when it rings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await page(user, "Focus");
    await user.click(screen.getByRole("button", { name: "Alarm" }));
    expect(screen.getByRole("spinbutton", { name: "Alarm hour" })).toHaveAttribute("aria-valuenow", "7");
    await user.click(screen.getByRole("button", { name: "Set alarm" }));
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      await user.click(screen.getByRole("button", { name: day }));
    }
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/Weekdays, rings in/);
    expect(JSON.parse(localStorage.getItem("bb4-island-alarm")!)).toMatchObject({ on: true, days: [1, 2, 3, 4, 5] });
    await user.keyboard("{Escape}");
    expect(screen.getByRole("img", { name: /Alarm set for 7:00/ })).toBeInTheDocument(); // the bell on the pill
    await page(user, "Focus");
    await user.click(screen.getByRole("button", { name: "Turn off" }));
    expect(screen.getByRole("button", { name: "Set alarm" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("img", { name: /Alarm set/ })).toBeNull(); // and gone again
    localStorage.removeItem("bb4-island-alarm");
    localStorage.removeItem("bb4-island-focus-view");
  });

  it("rings: a peek that stays, BB calling out, and Stop on the alarm page", async () => {
    const user = userEvent.setup();
    localStorage.setItem("bb4-island-alarm", JSON.stringify({ on: true, hour: 7, minute: 0, days: [], snoozeUntil: Date.now() + 1200 }));
    try {
      render(<Island />);
      await act(() => new Promise(r => setTimeout(r, 2600)));
      expect(island()).toHaveAttribute("data-mode", "peek");
      expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("Alarm");
      expect(played()).toContain("attention");
      await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
      await user.click(screen.getByRole("button", { name: "Stop" }));
      expect(screen.getByRole("button", { name: "Set alarm" })).toBeInTheDocument(); // a one-off turns itself off
    } finally {
      localStorage.removeItem("bb4-island-alarm");
      localStorage.removeItem("bb4-island-focus-view");
    }
  });

  it("runs, pauses and shows the countdown on the pill", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await page(user, "Focus");
    await user.click(screen.getByRole("button", { name: "5 min" }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("timer", { name: "Time left" })).toHaveTextContent(/^[45]:\d\d$/);
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/[45]:\d\d/);
  });

  it("peeks with the news, cheers and chatters when time is up", async () => {
    const past = Date.now() - 1000;
    localStorage.setItem("bb4-island-focus", JSON.stringify({ phase: "running", durationMs: 60_000, endsAt: past, leftMs: 60_000 }));
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 400)));
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("Time's up!");
    expect(played()).toContain("done");
  });

  it("pins a copied text, which then shows first and stays when the history is cleared", async () => {
    const user = userEvent.setup();
    clipsNow = [{ text: "keep me", at: Date.now() - 5000 }, { text: "throwaway", at: Date.now() - 9000 }];
    render(<Island />);
    await page(user, "Clipboard");
    await user.click(screen.getAllByRole("button", { name: "Pin" })[0]);
    await act(() => new Promise(r => setTimeout(r, 30)));
    expect(screen.getByRole("list", { name: "Pinned texts" })).toHaveTextContent("keep me");
    expect(screen.getByRole("list", { name: "Copied texts" })).not.toHaveTextContent("keep me");
    await user.click(screen.getByRole("button", { name: "Unpin" }));
    await act(() => new Promise(r => setTimeout(r, 30)));
    expect(screen.queryByRole("list", { name: "Pinned texts" })).toBeNull();
  });

  it("lists copied texts, copies one again, and adds one to the note", async () => {
    const user = userEvent.setup();
    clipsNow = [{ text: "hello world", at: Date.now() - 5000 }, { text: "second", at: Date.now() - 120_000 }];
    render(<Island />);
    await page(user, "Clipboard");
    const list = screen.getByRole("list", { name: "Copied texts" });
    expect(list).toHaveTextContent("hello world");
    expect(list).toHaveTextContent("2 min ago");
    await user.click(screen.getByText("second"));
    expect(bridge.copyClip).toHaveBeenLastCalledWith("second");
    expect(list).toHaveTextContent("Copied");
    await user.click(screen.getAllByRole("button", { name: "Add to note" })[0]);
    await act(() => new Promise(r => setTimeout(r, 800)));
    expect(homeState.note).toBe("hello world");
  });

  it("saves the note into BB4 as you type", async () => {
    const user = userEvent.setup();
    homeState.note = "old line";
    render(<Island />);
    await page(user, "Note");
    const box = screen.getByRole("textbox", { name: "Quick note" });
    await act(() => new Promise(r => setTimeout(r, 30)));
    expect(box).toHaveValue("old line");
    await user.type(box, " and more");
    expect(screen.getByRole("status")).toHaveTextContent("Saving");
    await act(() => new Promise(r => setTimeout(r, 900)));
    expect(homeState.note).toBe("old line and more");
    expect(screen.getByRole("status")).toHaveTextContent("Saved in BB4");
  });

  it("saves the note to a folder you pick, and clears it with a second tap", async () => {
    const user = userEvent.setup();
    homeState.note = "shopping: milk";
    render(<Island />);
    await page(user, "Note");
    const box = screen.getByRole("textbox", { name: "Quick note" });
    await act(() => new Promise(r => setTimeout(r, 30)));
    await user.click(screen.getByRole("button", { name: "Save to a folder…" }));
    expect(bridge.saveNote).toHaveBeenCalledWith("shopping: milk");
    expect(screen.getByRole("status")).toHaveTextContent("Saved to Note 2026-11-04.txt");
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(box).toHaveValue("shopping: milk"); // one tap only asks
    await user.click(screen.getByRole("button", { name: "Tap again to clear" }));
    expect(box).toHaveValue("");
    await act(() => new Promise(r => setTimeout(r, 900)));
    expect(homeState.note).toBe("");
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });
});

describe("Chat", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    chatAsked = [];
    clipsNow = [];
    vi.mocked(play).mockClear();
  });

  it("starts fresh each time the island starts", async () => {
    const user = userEvent.setup();
    const first = render(<Island />);
    await openChat(user);
    await user.type(screen.getByRole("textbox", { name: "Ask BB4" }), "hello there{Enter}");
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(screen.getByRole("log", { name: "Conversation" })).toHaveTextContent("hello there");
    first.unmount(); // the island closes; next time...
    render(<Island />);
    await openChat(user);
    expect(screen.getByRole("heading", { name: "What can I do for you?" })).toBeInTheDocument();
  });

  const openChat = async (user: ReturnType<typeof userEvent.setup>) => {
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Chat" }));
  };

  it("greets with the eyes and quick actions, and answers what you type", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await openChat(user);
    expect(screen.getByRole("heading", { name: "What can I do for you?" })).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: /BB4's eyes/ }).length).toBeGreaterThan(1);
    await user.type(screen.getByRole("textbox", { name: "Ask BB4" }), "hello there{Enter}");
    await act(() => new Promise(r => setTimeout(r, 50)));
    const log = screen.getByRole("log", { name: "Conversation" });
    expect(log).toHaveTextContent("You said: hello there");
    expect(log).toHaveTextContent("Codex · Claude needs you to sign in"); // who answered, who was passed over
    expect(chatAsked).toEqual(["hello there"]);
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/agents/chat", { content: "hello there", sessions: {} });
    await user.type(screen.getByRole("textbox", { name: "Ask BB4" }), "and again{Enter}");
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/agents/chat", { content: "and again", sessions: { codex: "thread-1234" } });
  });

  it("stays on screen when you leave Chat (Chromium's scrollIntoView returns a Promise)", async () => {
    const user = userEvent.setup();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () { return Promise.resolve(); } as unknown as typeof original;
    try {
      render(<Island />);
      await openChat(user);
      await user.type(screen.getByRole("textbox", { name: "Ask BB4" }), "hello there{Enter}");
      await act(() => new Promise(r => setTimeout(r, 50)));
      await user.click(screen.getByRole("tab", { name: "Home" }));
      expect(island()).toHaveAttribute("data-mode", "expanded");
      expect(screen.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("works on what you copied last", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await openChat(user);
    await user.click(screen.getByRole("button", { name: "Summarize" }));
    expect(screen.getByRole("status")).toHaveTextContent("Copy some text first");
    act(() => clipListeners.forEach(l => l([{ text: "A long article about owls.", at: Date.now() }])));
    await user.click(screen.getByRole("button", { name: "Translate" }));
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(chatAsked[0]).toMatch(/^Translate this into English/);
    expect(chatAsked[0]).toContain("A long article about owls.");
  });

  it("peeks with the answer when you're not looking at Chat", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await openChat(user);
    await user.type(screen.getByRole("textbox", { name: "Ask BB4" }), "slow question");
    // the answer arrives after you closed the island
    let release: () => void = () => {};
    const gate = new Promise<void>(r => (release = r));
    const original = bridge.api.getMockImplementation()!;
    bridge.api.mockImplementationOnce(async (m, p, b) => (await gate, original(m, p, b)));
    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");
    await act(async () => release());
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("Codex answered");
    expect(played()).toContain("done");
    await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
    expect(screen.getByRole("tab", { name: "Chat" })).toHaveAttribute("aria-selected", "true");
  });

  it("offers BB4's voices in Settings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await act(() => new Promise(r => setTimeout(r, 30)));
    await user.click(screen.getByRole("button", { name: "George" }));
    expect(bridge.api).toHaveBeenCalledWith("PUT", "/api/voice/tts/voice", { voice: "kokoro:bm_george" });
    await user.click(screen.getByRole("button", { name: "Read every answer aloud" }));
    expect(screen.getByRole("button", { name: "Read every answer aloud" })).toHaveAttribute("aria-pressed", "true");
  });

  it("has a Silent switch in Settings that quiets the sounds and the voice", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await act(() => new Promise(r => setTimeout(r, 30)));
    const silent = screen.getByRole("button", { name: "Silent" });
    expect(silent).toHaveAttribute("aria-pressed", "false");
    await user.click(silent);
    expect(silent).toHaveAttribute("aria-pressed", "true");
    expect(soundSettings().silent).toBe(true);
    expect(screen.getByText(/BB is silent/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sounds (on|off)$/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play a sample" })).toBeDisabled();
    await user.click(silent);
    expect(soundSettings().silent).toBe(false);
    expect(screen.getByRole("button", { name: /^Sounds (on|off)$/ })).toBeEnabled();
  });
});

describe("Hello, goodbye and power", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.power.mockClear();
    bridge.quit.mockClear();
    vi.mocked(play).mockClear();
  });

  it("says hello when the island starts", async () => {
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 2000)));
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/Good (morning|afternoon|evening)|Hello|Hi|Morning|Hey/);
    expect(played()).toContain("wake");
  });

  it("says welcome back when the PC wakes from sleep or hibernation", async () => {
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 7000))); // the start's hello comes and goes
    vi.mocked(play).mockClear();
    act(() => wakeListeners.forEach(l => l()));
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("Welcome back!");
    expect(played()).toContain("wake");
  }, 12_000);

  it("can say hello quietly: a line on the pill while BB dances, no peek, no sound", async () => {
    setLook({ greet: "line" });
    try {
      render(<Island />);
      await act(() => new Promise(r => setTimeout(r, 2000)));
      expect(island()).toHaveAttribute("data-mode", "rest");
      expect(island()).toHaveClass("joyful");
      expect(screen.getByRole("status")).toHaveTextContent(/Good (morning|afternoon|evening)|Hello|Hi|Morning|Hey/);
      expect(played()).not.toContain("wake");
    } finally {
      setLook({ greet: "peek" });
    }
  });

  it("says goodbye quietly too, with the same switch, then shuts down", async () => {
    const user = userEvent.setup();
    setLook({ greet: "line" });
    try {
      render(<Island />);
      await open(user);
      await user.click(screen.getByRole("button", { name: "Power options" }));
      await user.click(screen.getByRole("button", { name: "Shut down" }));
      await user.click(screen.getByRole("button", { name: "Tap again" }));
      expect(island()).toHaveAttribute("data-mode", "rest");
      expect(screen.getByRole("status")).toHaveTextContent(/Bye for now|Good work today|See you soon/);
      expect(played()).not.toContain("love");
      await act(() => new Promise(r => setTimeout(r, 2800)));
      expect(bridge.power).toHaveBeenCalledWith("shutdown");
    } finally {
      setLook({ greet: "peek" });
    }
  });

  it("slides the power sheet away again when it closes", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    const button = screen.getByRole("button", { name: "Power options" });
    await user.click(button);
    expect(screen.getByRole("group", { name: "Power" })).toBeInTheDocument();
    await user.click(button);
    expect(document.querySelector(".power-layer")).toHaveClass("leaving"); // still there, leaving
    await act(() => new Promise(r => setTimeout(r, 260)));
    expect(screen.queryByRole("group", { name: "Power" })).toBeNull();
    await user.click(button);
    await user.click(screen.getByRole("tab", { name: "Focus" })); // another page closes it too
    await act(() => new Promise(r => setTimeout(r, 260)));
    expect(screen.queryByRole("group", { name: "Power" })).toBeNull();
  });

  it("asks twice before shutting down, says goodbye, then shuts down", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Power options" }));
    await user.click(screen.getByRole("button", { name: "Shut down" }));
    expect(bridge.power).not.toHaveBeenCalled(); // one tap only arms it
    await user.click(screen.getByRole("button", { name: "Tap again" }));
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/Bye for now|Good work today|See you soon/);
    expect(bridge.power).not.toHaveBeenCalled(); // BB says goodbye first
    await act(() => new Promise(r => setTimeout(r, 2400)));
    expect(bridge.power).toHaveBeenCalledWith("shutdown");
  });

  it("quits BB4 completely from the power sheet: two taps, a goodbye, then BB4 closes", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Power options" }));
    await user.click(screen.getByRole("button", { name: "Quit BB4" }));
    expect(bridge.quit).not.toHaveBeenCalled(); // one tap only arms it
    await user.click(screen.getByRole("button", { name: "Tap again" }));
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/Bye for now|See you later/);
    expect(bridge.quit).not.toHaveBeenCalled(); // BB says goodbye first
    await act(() => new Promise(r => setTimeout(r, 2400)));
    expect(bridge.quit).toHaveBeenCalledOnce();
    expect(bridge.power).not.toHaveBeenCalled(); // the PC stays on
  });

  it("says so when BB4 wouldn't close", async () => {
    const user = userEvent.setup();
    bridge.quit.mockResolvedValueOnce("failed");
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Power options" }));
    await user.click(screen.getByRole("button", { name: "Quit BB4" }));
    await user.click(screen.getByRole("button", { name: "Tap again" }));
    await act(() => new Promise(r => setTimeout(r, 2400)));
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("BB4 didn't close");
  });

  it("can start BB4 with Windows from Settings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const toggle = await screen.findByRole("button", { name: "Start BB4 with Windows" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(bridge.autostart).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("button", { name: "Start BB4 with Windows" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Lyrics", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    mediaListeners.length = 0;
    bridge.setLyrics.mockClear();
  });

  const settle = () => act(() => new Promise(r => setTimeout(r, 1000))); // the spring

  it("show the line being sung on a wider pill", async () => {
    render(<Island />);
    playSong(song({ position_ms: 60_000 }), { lyrics: LYRICS, lyricsOn: true });
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("We're gonna celebrate");
    await settle();
    expect(island().style.width).toBe("400px");
  });

  it("keep the line with an agent at work: its mark and the eyes on the left, its time at the end", async () => {
    agentsNow = agentsInfo("working");
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    playSong(song({ position_ms: 60_000 }), { lyrics: LYRICS, lyricsOn: true });
    const pill = screen.getByRole("button", { name: "Open BB4 Island" });
    expect(pill).toHaveTextContent("We're gonna celebrate");
    expect(pill).toHaveTextContent("Editing");
    // in order: the agent, the eyes, the line, the agent's time
    const parts = [...pill.children].map(c => c.getAttribute("class") ?? "");
    expect(parts.slice(0, 3)).toEqual(["pill-agent", expect.stringContaining("eyes"), "pill-lyric"]);
    expect(pill.querySelector(".pill-end")).toHaveTextContent(/3:1\d/);
    await settle();
    expect(island().style.width).toBe("512px");
    // sound playing too: the bars join the agent's time and the pill grows for them, so the line
    // keeps all of its room
    audio.playing = true;
    playSong(song({ position_ms: 60_500 }), { lyrics: LYRICS, lyricsOn: true });
    await settle();
    expect(pill.querySelector(".pill-end .eq")).not.toBeNull();
    expect(pill).toHaveTextContent("We're gonna celebrate");
    expect(island().style.width).toBe("548px");
    audio.playing = false;
    agentsNow = null;
  });

  it("show nothing in a pause, and leave the pill narrow when paused or without timed lyrics", async () => {
    render(<Island />);
    playSong(song({ position_ms: 68_000 }), { lyrics: LYRICS, lyricsOn: true });
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).not.toHaveTextContent("celebrate");
    playSong(song({ playing: false }), { lyrics: LYRICS, lyricsOn: true });
    await settle();
    expect(island().style.width).toBe("190px");
    playSong(song(), { lyrics: { kind: "plain", lines: [{ t: null, text: "x" }] }, lyricsOn: true });
    await settle();
    expect(island().style.width).toBe("190px");
  });

  it("show three lines on the Music page", async () => {
    const user = userEvent.setup();
    render(<Island />);
    playSong(song({ position_ms: 60_000 }), { lyrics: LYRICS, lyricsOn: true });
    await open(user);
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("One more time");
    expect(panel).toHaveTextContent("We're gonna celebrate");
    expect(panel).toHaveTextContent("Oh yeah, all right");
  });

  it("are off until switched on, and say what that sends", async () => {
    const user = userEvent.setup();
    render(<Island />);
    playSong(song(), { lyrics: { kind: "off", lines: [] }, lyricsOn: false });
    await open(user);
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/sends the song's title, artist, album and length to lrclib\.net/);
    await user.click(screen.getByRole("button", { name: "Lyrics" }));
    expect(bridge.setLyrics).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "Lyrics" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Looking for lyrics");
  });
});

describe("Equalizer", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
  });

  it("replaces the clock on the pill while music plays, and gives it back in silence", () => {
    audio.playing = true;
    const { rerender } = render(<Island />);
    const bars = screen.getByTestId("equalizer");
    expect(bars.querySelectorAll(".bar")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).not.toHaveTextContent(/\d{1,2}:\d{2}/);

    audio.playing = false;
    rerender(<Island />);
    expect(screen.queryByTestId("equalizer")).toBeNull();
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/\d{1,2}:\d{2}/);
  });
});

describe("Sounds", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    fullScreenListeners.length = 0;
    shortcutListeners.length = 0;
    vi.mocked(play).mockClear();
  });

  it("chirp up on hover, down on leaving, and for opening, tabs and closing", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await user.hover(island());
    await user.unhover(island());
    expect(played()).toEqual(["open", "close"]);

    vi.mocked(play).mockClear();
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Music" }));
    await user.keyboard("{Escape}");
    expect(played()).toEqual(["open", "expand", "tick", "collapse"]);
  });

  it("whoosh away in full screen and back on the shortcut", () => {
    render(<Island />);
    act(() => fullScreenListeners.forEach(l => l(true)));
    act(() => shortcutListeners.forEach(l => l()));
    expect(played()).toEqual(["hide", "reveal"]);
  });

  it("boop when poked, and growl on the poke that makes the eyes angry", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    vi.mocked(play).mockClear();
    const eyes = screen.getByRole("img", { name: /BB4's eyes/ });
    for (let i = 0; i < 4; i++) await user.click(eyes);
    expect(played()).toEqual(["poke", "poke", "poke", "angry"]);
  });

  it("Settings has no mood buttons any more", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.queryByRole("group", { name: "Try the eyes' moods" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Love" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Work done" })).not.toBeInTheDocument();
  });

  it("can keep BB from dancing and from carrying files, each on its own", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const dances = screen.getByRole("button", { name: "Dances to music" });
    const errands = screen.getByRole("button", { name: "Carries Tray files" });
    expect(dances).toHaveAttribute("aria-pressed", "true");
    await user.click(dances);
    await user.click(errands);
    expect(dances).toHaveAttribute("aria-pressed", "false");
    expect(errands).toHaveAttribute("aria-pressed", "false");
    expect(JSON.parse(localStorage.getItem("bb4-island-look") ?? "{}")).toMatchObject({ dances: false, errands: false });
    expect(screen.getByText(/flies about\. Any key/)).toBeInTheDocument();
    setLook({ dances: true, errands: true });
  });
});

describe("Eyes", () => {
  const eyes = () => screen.getByRole("img", { name: /BB4's eyes/ });

  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.onCursor.mockClear();
  });

  it("are always on the pill, calm at first, and happy when you hover", async () => {
    const user = userEvent.setup();
    render(<Island />);
    expect(eyes()).toHaveAttribute("data-mood", "neutral");
    await user.hover(island());
    expect(eyes()).toHaveAttribute("data-mood", "happy");
  });

  it("get angry when poked again and again", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    for (let i = 0; i < 4; i++) await user.click(eyes());
    expect(eyes()).toHaveAttribute("data-mood", "angry");
  });

  it("get dizzy when the mouse is shaken left and right", () => {
    vi.mocked(play).mockClear();
    render(<Island />);
    const listeners = bridge.onCursor.mock.calls.map(call => (call as unknown as [(p: { x: number; y: number }) => void])[0]);
    act(() => {
      for (let i = 0; i < 32; i++) listeners.forEach(l => l({ x: i % 6 < 3 ? 100 + (i % 3) * 150 : 400 - (i % 3) * 150, y: 300 }));
    });
    expect(eyes()).toHaveAttribute("data-mood", "dizzy");
    expect(played()).toContain("dizzy");
  });

  it("follow the cursor", () => {
    render(<Island />);
    const listeners = bridge.onCursor.mock.calls.map(call => (call as unknown as [(p: { x: number; y: number }) => void])[0]);
    act(() => listeners.forEach(l => l({ x: 5000, y: 0 })));
    const look = eyes().querySelector<SVGGElement>(".look")!;
    expect(look.style.transform).toMatch(/translate\(3\.\d+px/);
  });
});

// ---------- Agents (agents.ts, AgentsPage.tsx) ----------

const limit = (over: object = {}) => ({ readable: false, windows: [], as_of: null, limited: false, resets_at: null, note: "Can't be read.", ...over });
const canChat = { available: true, note: "" };
function agentsInfo(claudeState: "working" | "idle") {
  const started = Date.now() - 196_000; // 3:16 ago
  return {
    order: ["claude", "codex", "antigravity"], preferred: "claude", active: "claude",
    working: claudeState === "working" ? "claude" : null,
    agents: [
      { id: "claude", name: "Claude", installed: true, state: claudeState, open_sessions: 1, marked_until: null, limit: limit(), chat: canChat,
        task: claudeState === "working" ? { title: "Build the agents tab", name: "", project: "BB4", started_at: started, steps: [
          { kind: "read", text: "Read look.ts", at: started + 1000 },
          { kind: "edit", text: "Edited bridge.ts", at: started + 2000 },
        ] } : null },
      { id: "codex", name: "ChatGPT · Codex", installed: true, state: "idle", open_sessions: 0, marked_until: null, task: null, chat: canChat,
        limit: limit({ readable: true, windows: [{ label: "30 days", used: 10, resets_at: Date.now() + 3 * 86_400_000 }], as_of: Date.now() - 86_400_000, note: "Free plan" }) },
      { id: "antigravity", name: "Antigravity", installed: true, state: "idle", open_sessions: 0, marked_until: null, task: null, limit: limit(),
        chat: { available: false, note: "Antigravity can only be asked inside its own app." } },
    ],
  };
}
// what the agents answer when you chat with them (backend/bb4/agents/chat.py)
let agentReplies: Record<string, { status: number; data: unknown }> = {};

async function openAgents(user: ReturnType<typeof userEvent.setup>) {
  await open(user);
  await user.click(screen.getByRole("tab", { name: "Agents" }));
}

describe("Agents", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    agentsNow = null;
    agentReplies = {};
  });

  it("shows a working agent on the pill: its mark, what it does, the eyes, its time", async () => {
    agentsNow = agentsInfo("working");
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    const pill = screen.getByRole("button", { name: "Open BB4 Island" });
    expect(screen.getByRole("status", { name: "Claude is editing" })).toBeInTheDocument();
    expect(pill).toHaveTextContent("Editing");
    expect(pill).toHaveTextContent(/3:1\d/);
    expect(island()).toHaveAttribute("data-agent", "busy");
  });

  it("keeps the equalizer on the pill beside the agent's time while sound plays", async () => {
    agentsNow = agentsInfo("working");
    audio.playing = true;
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    const end = screen.getByRole("button", { name: "Open BB4 Island" }).querySelector(".pill-end")!;
    expect(end.querySelector(".eq")).not.toBeNull();
    expect(end).toHaveTextContent(/3:1\d/);
    audio.playing = false;
  });

  it("peeks and chatters when the agent is done, and opens on its page", async () => {
    agentsNow = agentsInfo("working");
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    vi.mocked(play).mockClear();
    agentsNow = agentsInfo("idle");
    await act(() => new Promise(r => setTimeout(r, 2700))); // a working agent is read every 2.5 s
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("Claude is done");
    expect(island()).toHaveAttribute("data-agent", "done");
    expect(played()).toContain("done");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
    expect(screen.getByRole("tab", { name: "Agents" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Build the agents tab")).toBeInTheDocument(); // its page, marked Done
    expect(screen.getByText("Done", { selector: ".agent-phase" })).toBeInTheDocument();
  }, 10_000);

  it("has a tab per agent with its usage beside its name, and says when one can't chat", async () => {
    agentsNow = agentsInfo("idle");
    const user = userEvent.setup();
    render(<Island />);
    await openAgents(user);
    expect(await screen.findByRole("tab", { name: "ChatGPT · Codex, 10% used" })).toHaveTextContent("Codex10%");
    expect(screen.getByRole("tab", { name: "Claude" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "Ask Claude" })).toBeEnabled();
    await user.click(screen.getByRole("tab", { name: "Antigravity" }));
    expect(screen.getByText("Antigravity can't chat from here")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Ask Antigravity" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Use first" }));
    expect(bridge.api).toHaveBeenCalledWith("PUT", "/api/agents/settings", { preferred: "antigravity" });
  });

  it("chats with an agent, continues the same conversation, and offers the next one at a limit", async () => {
    agentsNow = agentsInfo("idle");
    agentReplies.codex = { status: 200, data: { agent: "codex", reply: "hi from codex", session: "thread-1234" } };
    const user = userEvent.setup();
    render(<Island />);
    await openAgents(user);
    await user.click(await screen.findByRole("tab", { name: /ChatGPT · Codex/ }));
    await user.type(screen.getByRole("textbox", { name: "Ask ChatGPT · Codex" }), "hello{Enter}");
    expect(await screen.findByText("hi from codex")).toBeInTheDocument();
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/agents/codex/chat", { content: "hello", session: null });

    agentReplies.codex = { status: 429, data: { detail: "You've hit your usage limit.", kind: "limit", next: "claude" } };
    await user.type(screen.getByRole("textbox", { name: "Ask ChatGPT · Codex" }), "more{Enter}");
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/agents/codex/chat", { content: "more", session: "thread-1234" });
    expect(await screen.findByText("You've hit your usage limit.")).toBeInTheDocument();
    agentReplies.claude = { status: 200, data: { agent: "claude", reply: "Claude here", session: "c-12345678" } };
    await user.click(screen.getByRole("button", { name: "Ask Claude instead" }));
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/agents/claude/chat", { content: "more", session: null });
  });

  it("lets you pick which agent answers in Chat", async () => {
    agentsNow = agentsInfo("idle");
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Chat" }));
    const pick = await screen.findByRole("radiogroup", { name: "Answers from" });
    expect(pick).toHaveTextContent("Claude");
    expect(pick).toHaveTextContent("Codex");
    expect(pick).not.toHaveTextContent("Antigravity"); // it can't chat from here
    expect(screen.getByRole("radio", { name: "Claude" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("radio", { name: "Codex" }));
    expect(bridge.api).toHaveBeenCalledWith("PUT", "/api/agents/settings", { preferred: "codex" });
    expect(screen.getByRole("radio", { name: "Codex" })).toHaveAttribute("aria-checked", "true");
  });

  it("shows every agent on Home and opens the working one's page: task, timer, steps", async () => {
    agentsNow = agentsInfo("working");
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    const card = await screen.findByRole("region", { name: "Agents" });
    expect(card).toHaveTextContent("Codex");
    expect(card).toHaveTextContent("10%");
    await user.click(screen.getByRole("button", { name: "Claude: Working" }));
    expect(screen.getByRole("tab", { name: "Agents" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Build the agents tab")).toBeInTheDocument();
    expect(screen.getByText("Making changes · step 2 of 4")).toBeInTheDocument();
    expect(screen.getByLabelText("Working for")).toHaveTextContent(/3:1\d/);
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("Edit");
    expect(screen.getByText("Edited bridge.ts")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Hand off to ChatGPT/ }));
    expect(bridge.copyClip).toHaveBeenCalledWith(expect.stringContaining("Task: Build the agents tab"));
  });
});

// ---------- Tray (tray.ts, TrayPage.tsx) ----------

describe("Tray", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    trayNow = null;
  });

  it("connects the phone with a QR code, shows it on the pill, and stops", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Connect your phone" }));
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/tray/phone");
    expect(screen.getByRole("img", { name: "QR code for http://192.168.1.20:50123/tok/" })).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("Stops in 10:00 if unused");
    await user.keyboard("{Escape}");
    expect(screen.getByLabelText("Phone tray is on")).toBeInTheDocument(); // still listening, on the pill
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(bridge.api).toHaveBeenCalledWith("DELETE", "/api/tray/phone");
    expect(screen.getByRole("button", { name: "Connect your phone" })).toBeInTheDocument();
  });

  it("stays open on the Tray while you pick files, and until you close it", async () => {
    let pick: (paths: string[]) => void = () => {};
    bridge.trayPick.mockImplementationOnce(() => new Promise<string[]>(r => (pick = r)));
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Add files…" }));
    act(() => { window.dispatchEvent(new Event("blur")); }); // Windows' Open dialog comes up
    expect(island()).toHaveAttribute("data-mode", "expanded");
    await act(async () => pick(["C:/Users/me/photo.png"]));
    expect(screen.getByRole("tab", { name: "Tray" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("list", { name: "To your phone" })).toHaveTextContent("photo.png");
    // the Tray stays until you close it, even when you click elsewhere
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(island()).toHaveAttribute("data-mode", "expanded");
    await user.keyboard("{Escape}");
    expect(island()).not.toHaveAttribute("data-mode", "expanded");
    // other pages still close when you click elsewhere
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Home" }));
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(island()).not.toHaveAttribute("data-mode", "expanded");
  });

  it("offers files to the phone, opens what came from it, and opens Quick Share", async () => {
    trayNow = { ...trayFresh(), received: [{ name: "IMG_2041.jpg", size: 2_400_000, at: Date.now() }] };
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Add files…" }));
    expect(bridge.api).toHaveBeenCalledWith("POST", "/api/tray/offer", { path: "C:/Users/me/report.pdf" });
    expect(screen.getByRole("list", { name: "To your phone" })).toHaveTextContent("report.pdf");
    await user.click(screen.getByRole("button", { name: "Stop offering report.pdf" }));
    expect(screen.queryByRole("list", { name: "To your phone" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "From your phone" })).toHaveTextContent("IMG_2041.jpg2.3 MB");
    await user.click(screen.getByRole("button", { name: "Show IMG_2041.jpg in its folder" }));
    expect(bridge.trayOpen).toHaveBeenCalledWith("IMG_2041.jpg", false);
    await user.click(screen.getByRole("button", { name: "Open Quick Share" }));
    expect(bridge.quickShare).toHaveBeenCalled();
  });

  it("peeks with a file that just came from the phone", async () => {
    trayNow = trayFresh();
    trayNow.phone.on = true;
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    vi.mocked(play).mockClear();
    trayNow.received = [{ name: "voice memo.m4a", size: 900_000, at: Date.now() }];
    await act(() => new Promise(r => setTimeout(r, 2200))); // read every 2 s while the phone is on
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("From your phone");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent("voice memo.m4a");
    expect(played()).toContain("done");
  }, 10_000);
});

// ---------- BB, the companion (src/companion) ----------

describe("BB the companion", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    trayNow = null;
    bridge.companion.mockClear();
    setLook({ companion: true });
  });

  it("fetches a file from the phone: out of the notch, then home again", async () => {
    trayNow = trayFresh();
    trayNow.phone.on = true;
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(island()).not.toHaveAttribute("data-bb");
    trayNow.received = [{ name: "photo.jpg", size: 1000, at: Date.now() }];
    await act(() => new Promise(r => setTimeout(r, 2200))); // the Tray is read every 2 s while the phone is on
    expect(bridge.companion).toHaveBeenCalledWith(expect.objectContaining({ mode: "fetch" }));
    expect(island()).toHaveAttribute("data-bb", "out"); // its eyes left the pill
    act(() => companionDone.forEach(l => l("fetch")));    // BB brought it
    expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "home" }));
    act(() => companionHome.forEach(l => l()));           // and is back in the notch
    expect(island()).not.toHaveAttribute("data-bb");
  }, 10_000);

  it("takes files you add for the phone", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Add files…" }));
    expect(bridge.companion).toHaveBeenCalledWith(expect.objectContaining({ mode: "send" }));
  });

  it("stays in the notch when switched off in Settings", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "BB flies around when you're away" }));
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Add files…" }));
    expect(bridge.companion).not.toHaveBeenCalledWith(expect.objectContaining({ mode: "send" }));
    setLook({ companion: true });
  });
});

describe("BB the companion, away and dancing", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    trayNow = null;
    agentsNow = null;
    bridge.companion.mockClear();
    vi.mocked(play).mockClear();
    setLook({ companion: true });
  });

  it("goes out when you're away and isn't fooled back home by pointer events alone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      render(<Island />);
      await act(async () => { vi.advanceTimersByTime(91_000); });
      expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "away" }));
      expect(island()).toHaveAttribute("data-bb", "out");
      const sounds = vi.mocked(play).mock.calls.length;
      // a window appearing over the island makes Chromium send pointer events: not you
      act(() => { window.dispatchEvent(new PointerEvent("pointermove")); document.dispatchEvent(new PointerEvent("pointerover")); });
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "away" }));
      // and the island's own eyes (hidden while BB is out) don't keep yawning and waking
      const later = vi.mocked(play).mock.calls.slice(sounds).map(c => c[0]);
      expect(later.filter(s => s === "sleepy" || s === "wake")).toEqual([]);
      // a real key or mouse move (Windows says so): home
      act(() => inputListeners.forEach(l => l()));
      expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "home" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("dances for you on the Music page, or wants music when nothing plays", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Music" }));
    await user.click(screen.getByRole("button", { name: "Dance, BB!" }));
    expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "demand" }));
    expect(played()).toContain("angry");
    audio.playing = true;
    playSong(song());
    await user.click(screen.getByRole("button", { name: "Dance, BB!" }));
    expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "dance" }));
    expect(played()).toContain("happy");
    audio.playing = false;
    playSong(null);
  });
});

describe("BB and a new song", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.companion.mockClear();
    setLook({ companion: true });
  });

  it("leaves BB alone when the song changes (it became a distraction)", async () => {
    render(<Island />);
    playSong(song({ title: "One More Time" }));
    playSong(song({ title: "Aerodynamic", track_id: "t2" }));
    await act(() => new Promise(r => setTimeout(r, 600)));
    expect(bridge.companion).not.toHaveBeenCalledWith(expect.objectContaining({ mode: expect.not.stringMatching(/^home$/) }));
    playSong(null);
  });
});

describe("BB is never lost", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.companion.mockClear();
    setLook({ companion: true });
  });

  it("puts its eyes back on the pill if BB doesn't say it's home (its window gone)", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Add files…" })); // BB takes a file
    expect(island()).toHaveAttribute("data-bb", "out");
    act(() => companionDone.forEach(l => l("send")));
    expect(bridge.companion).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "home" }));
    // ...and BB's window never answers
    await act(() => new Promise(r => setTimeout(r, 4200)));
    expect(island()).not.toHaveAttribute("data-bb");
  }, 10_000);
});

// ---------- macOS (platform.ts; electron/mac.cjs gives the platform and the notch) ----------

describe("On a Mac", () => {
  const windowsConfig = bridge.config;
  const mac = (notch: { top: number; width: number } | null = { top: 38, width: 189 }) => {
    bridge.config = () => ({ shortcut: "Control+Alt+A", keepHidden: false, platform: "darwin", notch }) as any;
  };
  beforeEach(() => {
    window.bb4Island = bridge;
    trayNow = null;
    return () => {
      bridge.config = windowsConfig;
    };
  });

  it("grows the island out of the notch: content below it, never narrower than it", async () => {
    mac();
    render(<Island />);
    await act(() => new Promise(r => setTimeout(r, 7000))); // the hello comes and goes
    expect(island().style.getPropertyValue("--notch")).toBe("38px");
    expect(parseFloat(island().style.height)).toBe(34 + 38);
    expect(parseFloat(island().style.width)).toBeGreaterThanOrEqual(189 + 24);
  }, 12_000);

  it("draws no notch room on a Mac without one", () => {
    mac(null);
    render(<Island />);
    expect(island().style.getPropertyValue("--notch")).toBe("");
  });

  it("offers Sleep, Restart and Shut down, but no Hibernate, and Quit BB4", async () => {
    mac();
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Power options" }));
    const sheet = screen.getByRole("group", { name: "Power" });
    expect(within(sheet).getAllByRole("button").map(b => b.textContent)).toEqual(["Sleep", "Restart", "Shut down", "Quit BB4"]);
  });

  it("says Start at login, and shows the shortcut the Mac way", async () => {
    mac();
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("button", { name: "Start at login" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start BB4 with Windows" })).toBeNull();
    expect(screen.getAllByText("⌃⌥A").length).toBeGreaterThan(0);
  });

  it("offers AirDrop and the Mac's firewall note in the Tray", async () => {
    mac();
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Tray" }));
    await user.click(await screen.findByRole("button", { name: "Open AirDrop" }));
    expect(bridge.quickShare).toHaveBeenCalled();
    expect(screen.getByText(/macOS firewall/)).toBeInTheDocument();
    expect(screen.queryByText(/Windows Firewall/)).toBeNull();
  });

  it("says honestly which players it can't read", async () => {
    mac();
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Music" }));
    act(() => mediaListeners.forEach(l => l({ state: null, cover: null, note: "On a Mac, BB4 can read Spotify and Music only." })));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Nothing is playing in Spotify or Music. On a Mac, BB4 can read Spotify and Music only.");
  });
});
