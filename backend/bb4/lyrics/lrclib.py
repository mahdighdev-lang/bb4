"""LRCLIB (lrclib.net): free, open lyrics with a time for every line; no account or key.
Only a song's title, artist, album and length are sent."""

from dataclasses import dataclass
from typing import Literal

import httpx

from bb4.lyrics.lrc import first_artist, simple_title
from bb4.web.base import USER_AGENT

_API = "https://lrclib.net/api"
LENGTH_TOLERANCE_S = 3  # a search result this close in length is the same recording

Kind = Literal["synced", "plain", "instrumental", "none"]


class LyricsError(Exception):
    """LRCLIB couldn't be reached or answered strangely (not cached: try again later)."""


@dataclass(frozen=True)
class Found:
    kind: Kind
    body: str  # LRC text for "synced", plain text for "plain", else ""


def _found(record: dict | None) -> Found:
    if not record:
        return Found("none", "")
    if record.get("instrumental"):
        return Found("instrumental", "")
    if record.get("syncedLyrics"):
        return Found("synced", record["syncedLyrics"])
    if record.get("plainLyrics"):
        return Found("plain", record["plainLyrics"])
    return Found("none", "")


class LrclibClient:
    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 8.0):
        self._transport = transport
        self._timeout = timeout

    def find(self, title: str, artist: str, album: str, duration_s: int | None) -> Found:
        """The exact song first; else a search under its simple name, the same length (when known)
        and the first artist. Timed lyrics are preferred over plain ones."""
        try:
            with httpx.Client(
                timeout=self._timeout, transport=self._transport,
                headers={"User-Agent": USER_AGENT}, follow_redirects=False,
            ) as client:
                exact = {"track_name": title, "artist_name": artist}
                if album:
                    exact["album_name"] = album
                if duration_s:
                    exact["duration"] = duration_s
                r = client.get(f"{_API}/get", params=exact)
                if r.status_code == 200:
                    found = _found(r.json())
                    if found.kind in ("synced", "instrumental"):
                        return found
                elif r.status_code != 404:
                    r.raise_for_status()

                r = client.get(f"{_API}/search", params={
                    "track_name": simple_title(title), "artist_name": first_artist(artist),
                })
                r.raise_for_status()
                results = r.json()
        except httpx.HTTPError:
            raise LyricsError("Couldn't reach lrclib.net") from None
        except ValueError:
            raise LyricsError("lrclib.net sent a reply BB4 couldn't read") from None

        if not isinstance(results, list):
            raise LyricsError("lrclib.net sent a reply BB4 couldn't read")
        same = [
            rec for rec in results if isinstance(rec, dict) and (
                not duration_s or abs(float(rec.get("duration") or 0) - duration_s) <= LENGTH_TOLERANCE_S
            )
        ]
        for rec in same:
            if rec.get("syncedLyrics"):
                return _found(rec)
        return _found(same[0]) if same else Found("none", "")
