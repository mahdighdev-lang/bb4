import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Island } from "./App";
import type { MediaState, MediaUpdate } from "./media";
import { play } from "./sound";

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
const bridge = {
  setInteractive: vi.fn(),
  setFocused: vi.fn(),
  onCursor: vi.fn(() => () => {}),
  onFullScreen: (l: Listener<boolean>) => (fullScreenListeners.push(l), () => {}),
  onShortcut: (l: Listener<void>) => (shortcutListeners.push(l), () => {}),
  config: () => ({ shortcut: "Control+Alt+B", keepHidden: false }),
  onMedia: (l: Listener<MediaUpdate>) => (mediaListeners.push(l), () => {}),
  mediaNow: async (): Promise<MediaUpdate> => ({ state: null, cover: null }),
  mediaControl: vi.fn(async () => true),
  setLyrics: vi.fn(async (on: boolean) => on),
  wallpaper: vi.fn(async (): Promise<string | null> => "data:image/jpeg;base64,AAAA"),
  accentColor: async () => null,
};
const mediaListeners: Listener<MediaUpdate>[] = [];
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
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Home");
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
    await user.click(screen.getByRole("button", { name: "Glass" }));
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(document.querySelector("[data-backdrop]")).toBeNull();
    bridge.wallpaper.mockImplementation(async () => "data:image/jpeg;base64,AAAA");
    await user.click(screen.getByRole("button", { name: "Solid" }));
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

  it("the mood picker says each mood out loud", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    vi.mocked(play).mockClear();
    await user.click(screen.getByRole("button", { name: "Love" }));
    await user.click(screen.getByRole("button", { name: "Work done" }));
    expect(played()).toEqual(["love", "done"]);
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

  it("try every mood from the Home page", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Angry" }));
    expect(eyes()).toHaveAttribute("data-mood", "angry");
    await user.click(screen.getByRole("button", { name: "Love" }));
    expect(eyes()).toHaveAttribute("data-mood", "love");
    expect(screen.getByRole("button", { name: "Love" })).toHaveAttribute("aria-pressed", "true");
  });

  it("get angry when poked again and again", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    for (let i = 0; i < 4; i++) await user.click(eyes());
    expect(eyes()).toHaveAttribute("data-mood", "angry");
  });

  it("follow the cursor", () => {
    render(<Island />);
    const listeners = bridge.onCursor.mock.calls.map(call => (call as unknown as [(p: { x: number; y: number }) => void])[0]);
    act(() => listeners.forEach(l => l({ x: 5000, y: 0 })));
    const look = eyes().querySelector<SVGGElement>(".look")!;
    expect(look.style.transform).toMatch(/translate\(3\.\d+px/);
  });
});
