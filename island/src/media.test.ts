import { describe, expect, it } from "vitest";
import { LYRIC_LEAD_MS, type MediaState, formatTime, lineAt, optimistic, positionAt, syncedLines } from "./media";

const T = 1_800_000_000_000; // ms
const s: MediaState = {
  app: "a", app_name: "Spotify", title: "t", artist: "a", album: "b", playing: true,
  position_ms: 10_000, duration_ms: 200_000, measured_at: T / 1000, track_id: "x", has_cover: false,
};

describe("media", () => {
  it("counts the position on while playing, and stops at the end", () => {
    expect(positionAt(s, T + 2500)).toBe(12_500);
    expect(positionAt({ ...s, playing: false }, T + 2500)).toBe(10_000);
    expect(positionAt(s, T + 999_999)).toBe(200_000);
    expect(positionAt({ ...s, position_ms: null }, T)).toBeNull();
  });

  it("has no timed lyrics to follow when the app doesn't say where the song is (Telegram)", () => {
    const lyrics = { kind: "synced" as const, lines: [{ t: 0, text: "la" }] };
    expect(syncedLines({ state: s, cover: null, lyrics })).toEqual(lyrics.lines);
    expect(syncedLines({ state: { ...s, position_ms: null, duration_ms: null }, cover: null, lyrics })).toBeNull();
  });

  it("formats times like a player", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(83_400)).toBe("1:23");
    expect(formatTime(3_723_000)).toBe("1:02:03");
  });

  it("shows a pause or a seek at once, where the song is now", () => {
    const paused = optimistic(s, "toggle", T + 3000);
    expect(paused.playing).toBe(false);
    expect(positionAt(paused, T + 60_000)).toBe(13_000);
    expect(optimistic(s, "seek", T, 90_000).position_ms).toBe(90_000);
    expect(optimistic(s, "next", T)).toBe(s);
  });

  it("finds the line being sung, a moment early", () => {
    const lines = [{ t: 1000, text: "a" }, { t: 4000, text: "b" }, { t: 9000, text: "c" }];
    expect(lineAt(lines, 0)).toBe(-1);
    expect(lineAt(lines, 1000 - LYRIC_LEAD_MS)).toBe(0);
    expect(lineAt(lines, 5000)).toBe(1);
    expect(lineAt(lines, 60_000)).toBe(2);
    expect(lineAt([{ t: null, text: "plain" }], 5000)).toBe(-1);
  });
});
