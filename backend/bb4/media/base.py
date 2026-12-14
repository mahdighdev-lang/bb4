"""What is playing on this PC, as Windows' media controls report it (the same information as
the media flyout next to the volume): any app, no account. Plain data and decisions here; the
Windows calls are in windows.py."""

import hashlib
from dataclasses import dataclass
from typing import Literal, Protocol

Action = Literal["play", "pause", "toggle", "next", "previous", "seek"]
ACTIONS: tuple[Action, ...] = ("play", "pause", "toggle", "next", "previous", "seek")


@dataclass(frozen=True)
class SessionInfo:
    """One app that can play media, as far as choosing between apps needs to know."""

    app: str       # Windows' app id, e.g. "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"
    playing: bool


@dataclass(frozen=True)
class MediaState:
    app: str
    app_name: str             # short name for people: "Spotify", "Chrome"
    title: str
    artist: str
    album: str
    playing: bool
    position_ms: int | None   # where the song is at `measured_at`
    duration_ms: int | None
    measured_at: float        # unix time; while playing, add the time since then
    track_id: str             # changes when the song changes
    has_cover: bool


def track_id(app: str, title: str, artist: str, album: str) -> str:
    return hashlib.sha1("\x1f".join((app, title, artist, album)).encode()).hexdigest()[:16]


def app_name(app: str) -> str:
    """'SpotifyAB.SpotifyMusic_zp...!Spotify' -> 'Spotify'; 'chrome.exe' -> 'Chrome'."""
    name = app.rsplit("!", 1)[-1].rsplit("\\", 1)[-1]
    if name.lower().endswith(".exe"):
        name = name[:-4]
    name = name.split(".")[-1] if "." in name else name
    return name[:1].upper() + name[1:] if name else "Media"


def image_type(data: bytes) -> str | None:
    """The picture's type from its first bytes, for the formats the island can show; None for
    anything else. Apps don't all label their artwork (browsers often give no type, or a wrong
    one), so the bytes decide rather than the label."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:2] == b"BM":
        return "image/bmp"
    if data[4:12] == b"ftypavif":
        return "image/avif"
    return None


def is_spotify(app: str) -> bool:
    return "spotify" in app.lower()


def choose(sessions: list[SessionInfo], current: str | None, remembered: str | None) -> SessionInfo | None:
    """Which app to show when several can play.

    Whatever is really playing wins: Spotify first, then the app Windows itself shows, then any
    other. When nothing plays: the app shown last (now paused), then Windows' own choice, then
    Spotify, then anything."""
    playing = [s for s in sessions if s.playing]
    for wanted in (lambda s: is_spotify(s.app), lambda s: s.app == current, lambda s: True):
        for s in playing:
            if wanted(s):
                return s
    for wanted in (lambda s: s.app == remembered, lambda s: s.app == current, lambda s: is_spotify(s.app)):
        for s in sessions:
            if wanted(s):
                return s
    return sessions[0] if sessions else None


def position_now(state: MediaState, now: float) -> int | None:
    """Where the song is at `now`: while playing it moves on from the last measurement."""
    if state.position_ms is None:
        return None
    pos = state.position_ms + (int((now - state.measured_at) * 1000) if state.playing else 0)
    if state.duration_ms:
        pos = min(pos, state.duration_ms)
    return max(0, pos)


def worth_sending(before: MediaState | None, after: MediaState | None, now: float) -> bool:
    """Should a listener hear about `after`? Yes when the song, app, play/pause or cover changed,
    or the position jumped (a seek). Normal progress isn't news: listeners count along."""
    if before is None or after is None:
        return before is not after
    if (before.track_id, before.playing, before.app, before.has_cover, before.duration_ms) != (
        after.track_id, after.playing, after.app, after.has_cover, after.duration_ms
    ):
        return True
    expected, actual = position_now(before, now), position_now(after, now)
    if expected is None or actual is None:
        return expected != actual
    return abs(expected - actual) > 2000


class MediaSource(Protocol):
    # A source may also have `note`: a short line for people about what it can't read (the Mac
    # one reads Spotify and Music only). Read with getattr(source, "note", None).

    async def snapshot(self) -> MediaState | None:
        """What's playing now (None: no app has media). Never raises."""
        ...

    async def cover(self) -> tuple[bytes, str] | None:
        """The current song's artwork and its content type, if it has one."""
        ...

    async def control(self, action: Action, position_ms: int | None = None) -> bool:
        """Play, pause, skip or seek in the app shown. False if it refused or nothing plays."""
        ...
