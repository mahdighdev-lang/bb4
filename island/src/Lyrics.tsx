// Song lyrics: the line being sung, small, on the pill (a user's idea), and three lines with the
// on/off switch on the Music page. Lines come from LRCLIB through BB4 (backend/bb4/lyrics).
import { useEffect, useState } from "react";
import { type LyricLine, type Media, type MediaState, lineAt, positionAt, syncedLines } from "./media";

/** The song's position, re-checked every `everyMs` while it plays. */
function usePosition(state: MediaState | null, everyMs: number): number | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!state?.playing) return;
    const t = setInterval(() => tick(n => n + 1), everyMs);
    return () => clearInterval(t);
  }, [state?.playing, everyMs]);
  return state ? positionAt(state, Date.now()) : null;
}

/** The line being sung right now, rolling in as it starts; nothing in pauses between lines. */
export function PillLyric({ media }: { media: Media }) {
  const lines = syncedLines(media);
  const position = usePosition(media.state, 100);
  const index = lines && position != null ? lineAt(lines, position) : -1;
  const text = index >= 0 ? lines![index].text : "";
  return (
    <span className="pill-lyric" aria-live="off">
      {text && <span key={index} className="line">{text}</span>}
    </span>
  );
}

function LyricsSwitch({ media }: { media: Media }) {
  return (
    <button
      className="lyrics-switch"
      aria-pressed={media.lyricsOn === true}
      title={media.lyricsOn ? "Turn lyrics off" : "Show lyrics (sends the song's name to lrclib.net)"}
      onClick={() => media.setLyrics(!media.lyricsOn)}
    >
      Lyrics
    </button>
  );
}

const MESSAGES: Record<string, string> = {
  plain: "These lyrics have no timing, so they can't follow along.",
  instrumental: "Instrumental",
  none: "No lyrics found for this song.",
  error: "Couldn't reach lrclib.net. Trying again with the next song.",
  unplaced: "This app doesn't say where the song is, so the lyrics can't follow along.",
};

/** Previous, current and next line under the song on the Music page. */
export function LyricsPanel({ media }: { media: Media }) {
  const lines = syncedLines(media);
  const position = usePosition(media.state, 200);

  let body;
  if (!media.lyricsOn) {
    body = (
      <p className="lyrics-note">
        Lyrics are off. Turning them on sends the song's title, artist, album and length to lrclib.net.
      </p>
    );
  } else if (media.lyrics == null) {
    body = <p className="lyrics-note">Looking for lyrics…</p>;
  } else if (!lines) {
    // timed lyrics, but the app doesn't say where the song is
    const kind = media.lyrics.kind === "synced" ? "unplaced" : media.lyrics.kind;
    body = <p className="lyrics-note">{MESSAGES[kind] ?? ""}</p>;
  } else {
    const at = position == null ? -1 : lineAt(lines, position);
    const show = (line: LyricLine | undefined, role: string) => (
      <span className={`lyric ${role}`}>{line?.text || " "}</span>
    );
    body = (
      <div className="lyrics-lines" key={at}>
        {show(lines[at - 1], "before")}
        {show(lines[at], "now")}
        {show(lines[at + 1], "after")}
      </div>
    );
  }

  return (
    <div className="lyrics">
      {body}
      <LyricsSwitch media={media} />
    </div>
  );
}
