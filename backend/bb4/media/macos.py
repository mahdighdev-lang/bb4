"""What's playing on a Mac, for the island: Spotify and Apple's Music app, asked through
`osascript` (Apple events). macOS has no public "now playing" for every app the way Windows'
media controls have, so other players (a browser, VLC...) can't be read; the island says so.

- Status: one small script in osascript's JavaScript mode (it answers in JSON, so numbers never
  come back in the locale's "12,5" form). It only looks at an app that is already running: it
  never opens Spotify or Music.
- Controls: play, pause, play/pause, next, previous and seek, in the app shown.
- Cover: Music's artwork is read from the app itself into a temporary file (deleted at once).
  Spotify only gives an address of the picture on its own image server (i.scdn.co), the same
  picture the Spotify app shows; BB4 fetches it from there only (BB4_SPOTIFY_COVERS=off stops it).

The first time, macOS asks whether BB4 (Terminal, or the app that started it) may control
Spotify / Music (System Settings > Privacy & Security > Automation). Nothing is stored.

The parsing and the decisions are plain functions, tested with sample answers
(tests/test_media_macos.py); the osascript calls themselves can only run on a Mac.
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from bb4.media.base import Action, MediaState, SessionInfo, choose, track_id

APPS = ("Spotify", "Music")
NOTE = "On a Mac, BB4 can read Spotify and Music only; other players (a browser, VLC…) don't show here."
NOT_ALLOWED = ("macOS didn't allow BB4 to read your music app. Allow it in System Settings → "
               "Privacy & Security → Automation, then restart BB4.")
COVER_HOSTS = ("i.scdn.co", "mosaic.scdn.co", "image-cdn-ak.spotifycdn.com", "image-cdn-fa.spotifycdn.com")
MAX_COVER = 5_000_000
TIMEOUT_S = 5

# Each running app's state as JSON. Application(name) throws if the app isn't installed;
# running() never starts it. Errors (e.g. Automation not allowed) come back as `error`.
STATUS_SCRIPT = """
function read(name) {
  var app;
  try { app = Application(name); } catch (e) { return null; }
  try { if (!app.running()) return null; } catch (e) { return null; }
  var out = { app: name };
  try { out.state = String(app.playerState()); } catch (e) { out.error = String(e); return out; }
  try {
    var t = app.currentTrack;
    out.title = String(t.name() || "");
    out.artist = String(t.artist() || "");
    out.album = String(t.album() || "");
    out.duration = Number(t.duration()) || 0;
    out.position = Number(app.playerPosition()) || 0;
    if (name === "Spotify") {
      out.id = String(t.id() || "");
      try { out.artwork_url = String(t.artworkUrl() || ""); } catch (e) {}
    } else {
      try { out.id = String(t.persistentID() || ""); } catch (e) {}
      try { out.artworks = t.artworks.length; } catch (e) { out.artworks = 0; }
    }
  } catch (e) {}
  return out;
}
JSON.stringify([read("Spotify"), read("Music")].filter(function (x) { return x; }));
"""

# Music's artwork into the file named by the first argument; answers "ok" or "none".
MUSIC_COVER_SCRIPT = """
on run argv
  tell application "Music"
    if (count of artworks of current track) is 0 then return "none"
    set d to raw data of artwork 1 of current track
  end tell
  set fh to open for access (POSIX file (item 1 of argv)) with write permission
  try
    set eof fh to 0
    write d to fh
    close access fh
  on error
    close access fh
    return "none"
  end try
  return "ok"
end run
"""

_CALLS = {"play": "play()", "pause": "pause()", "toggle": "playpause()",
          "next": "nextTrack()", "previous": "previousTrack()"}


@dataclass(frozen=True)
class Player:
    app: str                  # "Spotify" or "Music"
    playing: bool
    title: str
    artist: str
    album: str
    position_ms: int | None
    duration_ms: int | None
    key: str                  # the app's own id for the song (may be "")
    artwork_url: str | None   # Spotify
    artworks: int             # Music: how many pictures the song has


def _num(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def parse_players(text: str) -> tuple[list[Player], str | None]:
    """The status script's answer -> the apps with a song loaded, and an error if one couldn't be
    read (e.g. Automation not allowed). Anything unexpected gives ([], None)."""
    try:
        rows = json.loads(text or "[]")
    except ValueError:
        return [], None
    if not isinstance(rows, list):
        return [], None
    players, error = [], None
    for row in rows:
        if not isinstance(row, dict) or row.get("app") not in APPS:
            continue
        if row.get("error"):
            error = str(row["error"])
            continue
        title = str(row.get("title") or "").strip()
        state = str(row.get("state") or "").lower()
        if not title or state in ("stopped", "kpss"):  # nothing loaded
            continue
        # Spotify gives the length in ms, Music in seconds; both give the position in seconds.
        duration = _num(row.get("duration"))
        duration_ms = int(duration if row["app"] == "Spotify" else duration * 1000) or None
        position_ms = int(_num(row.get("position")) * 1000)
        if duration_ms:
            position_ms = max(0, min(position_ms, duration_ms))
        url = str(row.get("artwork_url") or "") or None
        players.append(Player(
            app=row["app"], playing=state in ("playing", "kpsp"), title=title,
            artist=str(row.get("artist") or ""), album=str(row.get("album") or ""),
            position_ms=position_ms if duration_ms else None, duration_ms=duration_ms,
            key=str(row.get("id") or ""), artwork_url=url, artworks=int(_num(row.get("artworks"))),
        ))
    return players, error


def not_allowed(error: str | None) -> bool:
    """Did macOS refuse the Apple event (Automation permission)? Error -1743."""
    return bool(error) and ("-1743" in error or "not authori" in error.lower() or "not allowed" in error.lower())


def cover_allowed(url: str | None, env: dict | None = None) -> bool:
    """Only an https picture on Spotify's own image servers, and only while not switched off."""
    env = os.environ if env is None else env
    if not url or str(env.get("BB4_SPOTIFY_COVERS", "on")).lower() in ("off", "0", "false", "no"):
        return False
    parts = urlsplit(url)
    return parts.scheme == "https" and (parts.hostname or "") in COVER_HOSTS and not parts.username


def image_type(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[4:12] in (b"ftypheic", b"ftypavif"):
        return "image/heic" if data[8:12] == b"heic" else "image/avif"
    return None


def control_script(app: str, action: Action, position_ms: int | None = None) -> str | None:
    """The JavaScript for one control in `app`, or None if it can't be done. Only fixed text and
    a number go in: nothing that came from a song or a request."""
    if app not in APPS:
        return None
    if action == "seek":
        if position_ms is None:
            return None
        call = f"app.playerPosition = {max(0, int(position_ms)) / 1000:.3f};"
    elif action in _CALLS:
        call = f"app.{_CALLS[action]};"
    else:
        return None
    return (f'var app = Application("{app}");\n'
            f'if (!app.running()) {{ "no"; }} else {{ {call} "ok"; }}')


def osascript(script: str, *, javascript: bool = False, argv: tuple[str, ...] = ()) -> list[str]:
    """The command line for osascript: each line its own -e (osascript joins them again)."""
    args = ["osascript"] + (["-l", "JavaScript"] if javascript else [])
    for line in script.strip().splitlines():
        args += ["-e", line]
    return args + list(argv)


# (args, timeout) -> (exit code, stdout, stderr)
Runner = Callable[[list[str], float], tuple[int, str, str]]


def run(args: list[str], timeout: float = TIMEOUT_S) -> tuple[int, str, str]:
    try:
        p = subprocess.run(args, capture_output=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError) as exc:
        return 1, "", str(exc)
    return p.returncode, p.stdout.decode("utf-8", "replace"), p.stderr.decode("utf-8", "replace")


def _fetch(url: str) -> tuple[bytes, str] | None:
    import httpx

    try:
        with httpx.Client(timeout=TIMEOUT_S, follow_redirects=False, trust_env=False) as client:
            r = client.get(url)
    except httpx.HTTPError:
        return None
    if r.status_code != 200 or len(r.content) > MAX_COVER:
        return None
    kind = image_type(r.content)
    return (r.content, kind) if kind else None


class MacMediaSource:
    """Spotify and Music through osascript. `runner` and `fetch` are replaced in tests."""

    note = NOTE

    def __init__(self, runner: Runner = run, fetch: Callable[[str], tuple[bytes, str] | None] = _fetch,
                 now: Callable[[], float] = time.time) -> None:
        self._run, self._fetch, self._now = runner, fetch, now
        self._shown: str | None = None
        self._last: MediaState | None = None
        self._player: Player | None = None
        self._cover: tuple[str, bytes, str] | None = None
        self.note = NOTE

    def _status(self) -> list[Player]:
        code, out, err = self._run(osascript(STATUS_SCRIPT, javascript=True), TIMEOUT_S)
        players, error = parse_players(out if code == 0 else "")
        problem = error or (err if code != 0 else None)
        self.note = NOT_ALLOWED if not_allowed(problem) else NOTE
        return players

    def _snapshot(self) -> MediaState | None:
        players = self._status()
        pick = choose([SessionInfo(p.app, p.playing) for p in players], None, self._shown)
        if pick is None:
            self._last = self._player = None
            return None
        p = next(x for x in players if x.app == pick.app)
        self._shown, self._player = p.app, p
        self._last = MediaState(
            app=p.app, app_name=p.app, title=p.title, artist=p.artist, album=p.album, playing=p.playing,
            position_ms=p.position_ms, duration_ms=p.duration_ms, measured_at=self._now(),
            track_id=track_id(p.app + p.key, p.title, p.artist, p.album),
            has_cover=cover_allowed(p.artwork_url) if p.app == "Spotify" else p.artworks > 0,
        )
        return self._last

    async def snapshot(self) -> MediaState | None:
        try:
            return await asyncio.to_thread(self._snapshot)
        except Exception:
            return None

    def _music_cover(self) -> tuple[bytes, str] | None:
        folder = Path(tempfile.mkdtemp(prefix="bb4-cover-"))
        target = folder / "cover"
        try:
            code, out, _ = self._run(osascript(MUSIC_COVER_SCRIPT, argv=(str(target),)), TIMEOUT_S)
            if code != 0 or out.strip() != "ok" or not target.is_file():
                return None
            data = target.read_bytes()
        except OSError:
            return None
        finally:
            target.unlink(missing_ok=True)
            folder.rmdir()
        kind = image_type(data)
        return (data, kind) if kind and 0 < len(data) <= MAX_COVER else None

    def _cover_now(self) -> tuple[bytes, str] | None:
        state, player = self._last, self._player
        if state is None or player is None or not state.has_cover:
            return None
        if self._cover and self._cover[0] == state.track_id:
            return self._cover[1], self._cover[2]
        art = self._fetch(player.artwork_url) if player.app == "Spotify" else self._music_cover()
        if art:
            self._cover = (state.track_id, art[0], art[1])
        return art

    async def cover(self) -> tuple[bytes, str] | None:
        try:
            return await asyncio.to_thread(self._cover_now)
        except Exception:
            return None

    def _control(self, action: Action, position_ms: int | None) -> bool:
        if self._shown is None:
            self._snapshot()
        script = control_script(self._shown or "", action, position_ms)
        if script is None:
            return False
        code, out, _ = self._run(osascript(script, javascript=True), TIMEOUT_S)
        return code == 0 and out.strip() == "ok"

    async def control(self, action: Action, position_ms: int | None = None) -> bool:
        try:
            return await asyncio.to_thread(self._control, action, position_ms)
        except Exception:
            return False
