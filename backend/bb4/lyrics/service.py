"""Lyrics for a song, from the local cache or else from LRCLIB (each song is asked only once)."""

import hashlib
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from bb4.lyrics.lrc import Line, parse_lrc, plain_lines
from bb4.lyrics.lrclib import Found, Kind, LrclibClient
from bb4.repositories import settings

ASK_AGAIN_AFTER = timedelta(days=7)  # "none found": someone may have added them since


@dataclass(frozen=True)
class Lyrics:
    kind: Kind
    lines: list[Line]


def song_key(title: str, artist: str, duration_ms: int | None) -> str:
    seconds = round((duration_ms or 0) / 1000)
    return hashlib.sha1(f"{title}\x1f{artist}\x1f{seconds}".lower().encode()).hexdigest()


def enabled(conn: sqlite3.Connection) -> bool:
    """Off until you turn it on: looking lyrics up sends the song's name to lrclib.net."""
    return settings.get(conn, "lyrics") == "on"


def _lyrics(found: Found) -> Lyrics:
    if found.kind == "synced":
        lines = parse_lrc(found.body)
        return Lyrics("synced", lines) if lines else Lyrics("plain", plain_lines(found.body))
    if found.kind == "plain":
        return Lyrics("plain", plain_lines(found.body))
    return Lyrics(found.kind, [])


def lookup(conn: sqlite3.Connection, client: LrclibClient, title: str, artist: str, album: str,
           duration_ms: int | None, now: datetime | None = None) -> Lyrics:
    """Raises LyricsError when LRCLIB can't be reached (nothing is cached then)."""
    now = now or datetime.now(UTC)
    key = song_key(title, artist, duration_ms)
    row = conn.execute("SELECT kind, body, fetched_at FROM lyrics_cache WHERE song_key = ?", (key,)).fetchone()
    if row and not (row["kind"] == "none" and now - datetime.fromisoformat(row["fetched_at"]) > ASK_AGAIN_AFTER):
        return _lyrics(Found(row["kind"], row["body"]))

    seconds = round(duration_ms / 1000) if duration_ms else None
    found = client.find(title, artist, album, seconds)
    with conn:
        conn.execute(
            "INSERT INTO lyrics_cache (song_key, kind, body, fetched_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(song_key) DO UPDATE SET kind = excluded.kind, body = excluded.body, "
            "fetched_at = excluded.fetched_at",
            (key, found.kind, found.body, now.isoformat()),
        )
    return _lyrics(found)
