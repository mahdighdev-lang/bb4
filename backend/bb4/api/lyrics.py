"""Song lyrics for the island: off until you switch them on, then looked up on LRCLIB once per
song and kept in the local database."""

import dataclasses
import sqlite3

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict

from bb4.api.deps import get_db
from bb4.lyrics import LyricsError, enabled, lookup
from bb4.repositories import settings

router = APIRouter(tags=["lyrics"])

SENDS = "the song's title, artist, album and length, to lrclib.net"


class LyricsSwitch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


def _switch(db: sqlite3.Connection) -> dict:
    return {"enabled": enabled(db), "sends": SENDS}


@router.get("/lyrics/settings")
def lyrics_settings(db: sqlite3.Connection = Depends(get_db)):
    """Whether lyrics are looked up, and what that sends."""
    return _switch(db)


@router.put("/lyrics/settings")
def set_lyrics_settings(body: LyricsSwitch, db: sqlite3.Connection = Depends(get_db)):
    settings.set_value(db, "lyrics", "on" if body.enabled else "off")
    return _switch(db)


@router.get("/lyrics")
def song_lyrics(
    request: Request,
    title: str = Query(min_length=1, max_length=300),
    artist: str = Query(default="", max_length=300),
    album: str = Query(default="", max_length=300),
    duration_ms: int | None = Query(default=None, ge=0, le=24 * 3600 * 1000),
    db: sqlite3.Connection = Depends(get_db),
):
    """`kind`: synced (lines with times), plain (no times), instrumental, none, off (switched
    off: nothing was sent), or error (lrclib.net unreachable; ask again later)."""
    if not enabled(db):
        return {"enabled": False, "kind": "off", "lines": []}
    try:
        found = lookup(db, request.app.state.lyrics_client, title, artist, album, duration_ms)
    except LyricsError as exc:
        return {"enabled": True, "kind": "error", "lines": [], "detail": str(exc)}
    return {"enabled": True, "kind": found.kind, "lines": [dataclasses.asdict(line) for line in found.lines]}
