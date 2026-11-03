"""Song lyrics (bb4.lyrics) and their API: LRC parsing, finding the song on LRCLIB, the cache
and the opt-in switch. LRCLIB is replaced by a fake transport; nothing goes online."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from bb4.lyrics import LrclibClient, LyricsError, lookup
from bb4.lyrics.lrc import Line, first_artist, parse_lrc, simple_title
from bb4.main import create_app

LRC = "[ar: Artist]\n[00:01.50] First line\n[00:04.00][01:10.00] Chorus\n[00:07.25]\n[00:05.5] Second"


def test_parse_lrc_sorts_repeats_and_keeps_pauses():
    assert parse_lrc(LRC) == [
        Line(1500, "First line"), Line(4000, "Chorus"), Line(5500, "Second"),
        Line(7250, ""), Line(70_000, "Chorus"),
    ]
    assert parse_lrc("[offset:+500]\n[00:02.00] Hi") == [Line(1500, "Hi")]
    assert parse_lrc("no stamps here") == []


def test_simple_names():
    assert simple_title("One Of The Girls (with JENNIE, Lily Rose Depp)") == "One Of The Girls"
    assert simple_title("Song - Remastered 2011") == "Song"
    assert simple_title("Song [Live at Wembley]") == "Song"
    assert simple_title("(I Can't Get No) Satisfaction") == "(I Can't Get No) Satisfaction"
    assert first_artist("Daft Punk, Pharrell Williams") == "Daft Punk"
    assert first_artist("A feat. B") == "A"
    assert first_artist("Simon & Garfunkel") == "Simon"


class FakeLrclib:
    """Answers like lrclib.net; records what was asked."""

    def __init__(self, exact=None, search=None, fail=False):
        self.exact, self.search, self.fail = exact, search or [], fail
        self.asked = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.asked.append((request.url.path, dict(request.url.params)))
        if self.fail:
            raise httpx.ConnectError("offline")
        if request.url.path.endswith("/get"):
            return httpx.Response(200, json=self.exact) if self.exact else httpx.Response(404, json={})
        return httpx.Response(200, json=self.search)

    def client(self) -> LrclibClient:
        return LrclibClient(transport=httpx.MockTransport(self.handler))


def test_finds_the_exact_song():
    fake = FakeLrclib(exact={"syncedLyrics": LRC, "duration": 200})
    found = fake.client().find("Song", "Artist", "Album", 200)
    assert found.kind == "synced"
    assert fake.asked[0][1] == {"track_name": "Song", "artist_name": "Artist", "album_name": "Album", "duration": "200"}


def test_searches_under_the_simple_name_and_the_same_length():
    fake = FakeLrclib(search=[
        {"duration": 260, "syncedLyrics": "[00:01.00] wrong recording"},
        {"duration": 244, "plainLyrics": "plain only"},
        {"duration": 246, "syncedLyrics": LRC},
    ])
    found = fake.client().find("One Of The Girls (with JENNIE)", "The Weeknd, JENNIE", "", 245)
    assert found.kind == "synced" and found.body == LRC
    assert fake.asked[1][1] == {"track_name": "One Of The Girls", "artist_name": "The Weeknd"}


def test_instrumental_plain_and_nothing():
    assert FakeLrclib(exact={"instrumental": True}).client().find("a", "b", "", 100).kind == "instrumental"
    assert FakeLrclib(search=[{"duration": 100, "plainLyrics": "x"}]).client().find("a", "b", "", 100).kind == "plain"
    assert FakeLrclib().client().find("a", "b", "", 100).kind == "none"


def test_offline_is_an_error_not_an_answer():
    with pytest.raises(LyricsError):
        FakeLrclib(fail=True).client().find("a", "b", "", 100)


def test_each_song_is_asked_once_and_none_again_after_a_week(db):
    fake = FakeLrclib(exact={"syncedLyrics": LRC})
    first = lookup(db, fake.client(), "Song", "Artist", "", 200_000)
    again = lookup(db, fake.client(), "Song", "Artist", "", 200_400)  # same song, length rounds the same
    assert first == again and first.kind == "synced" and len(first.lines) == 5
    assert len(fake.asked) == 1

    nothing = FakeLrclib()
    now = datetime(2026, 11, 4, tzinfo=UTC)
    assert lookup(db, nothing.client(), "Rare", "Band", "", 90_000, now=now).kind == "none"
    lookup(db, nothing.client(), "Rare", "Band", "", 90_000, now=now + timedelta(days=6))
    asked_within_week = len(nothing.asked)
    lookup(db, nothing.client(), "Rare", "Band", "", 90_000, now=now + timedelta(days=8))
    assert len(nothing.asked) > asked_within_week


def test_nothing_is_cached_when_offline(db):
    with pytest.raises(LyricsError):
        lookup(db, FakeLrclib(fail=True).client(), "Song", "Artist", "", 1000)
    assert db.execute("SELECT COUNT(*) FROM lyrics_cache").fetchone()[0] == 0


# ---------- API ----------

@pytest.fixture
def api(tmp_path):
    fake = FakeLrclib(exact={"syncedLyrics": LRC})
    app = create_app(tmp_path / "bb4.db", media_source=None, lyrics_client=fake.client())
    with TestClient(app, base_url="http://localhost") as c:
        yield c, fake


def test_off_until_switched_on_and_then_nothing_is_sent(api):
    c, fake = api
    assert c.get("/api/lyrics/settings").json() == {
        "enabled": False, "sends": "the song's title, artist, album and length, to lrclib.net",
    }
    assert c.get("/api/lyrics", params={"title": "Song", "artist": "Artist"}).json() == {
        "enabled": False, "kind": "off", "lines": [],
    }
    assert fake.asked == []


def test_lyrics_once_switched_on(api):
    c, fake = api
    assert c.put("/api/lyrics/settings", json={"enabled": True}).json()["enabled"] is True
    body = c.get("/api/lyrics", params={"title": "Song", "artist": "Artist", "duration_ms": 200_000}).json()
    assert body["kind"] == "synced"
    assert body["lines"][0] == {"t": 1500, "text": "First line"}
    assert c.put("/api/lyrics/settings", json={"enabled": False}).json()["enabled"] is False
    assert c.put("/api/lyrics/settings", json={"enabled": "yes please"}).status_code == 422


def test_title_is_required(api):
    c, _ = api
    assert c.get("/api/lyrics").status_code == 422


def test_offline_reports_an_error(tmp_path):
    app = create_app(tmp_path / "bb4.db", media_source=None, lyrics_client=FakeLrclib(fail=True).client())
    with TestClient(app, base_url="http://localhost") as c:
        c.put("/api/lyrics/settings", json={"enabled": True})
        body = c.get("/api/lyrics", params={"title": "Song"}).json()
    assert body["kind"] == "error" and body["detail"] == "Couldn't reach lrclib.net"
    assert json.dumps(body)  # serialisable
