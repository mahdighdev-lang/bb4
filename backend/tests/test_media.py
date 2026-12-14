"""What's playing (bb4.media) and its API for the island."""

import json

import pytest
from fastapi.testclient import TestClient

from bb4.main import create_app
from bb4.media.base import (
    MediaState, SessionInfo, app_name, choose, image_type, position_now, track_id, worth_sending,
)

SPOTIFY = "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"
CHROME = "Chrome"
VLC = "vlc.exe"


def state(**changes) -> MediaState:
    base = dict(
        app=SPOTIFY, app_name="Spotify", title="Song", artist="Artist", album="Album",
        playing=True, position_ms=10_000, duration_ms=200_000, measured_at=1000.0,
        track_id=track_id(SPOTIFY, "Song", "Artist", "Album"), has_cover=True,
    )
    return MediaState(**{**base, **changes})


# ---------- choosing between apps ----------

def test_whatever_really_plays_wins_spotify_first():
    sessions = [SessionInfo(CHROME, True), SessionInfo(SPOTIFY, True)]
    assert choose(sessions, current=CHROME, remembered=None).app == SPOTIFY
    sessions = [SessionInfo(CHROME, True), SessionInfo(SPOTIFY, False)]
    assert choose(sessions, current=SPOTIFY, remembered=SPOTIFY).app == CHROME


def test_when_several_others_play_windows_own_choice_wins():
    sessions = [SessionInfo(VLC, True), SessionInfo(CHROME, True)]
    assert choose(sessions, current=CHROME, remembered=None).app == CHROME


def test_when_nothing_plays_the_last_shown_app_stays():
    sessions = [SessionInfo(CHROME, False), SessionInfo(SPOTIFY, False), SessionInfo(VLC, False)]
    assert choose(sessions, current=CHROME, remembered=VLC).app == VLC
    assert choose(sessions, current=CHROME, remembered=None).app == CHROME
    assert choose(sessions, current=None, remembered=None).app == SPOTIFY
    assert choose([], current=None, remembered=None) is None


def test_app_names_for_people():
    assert app_name(SPOTIFY) == "Spotify"
    assert app_name("chrome.exe") == "Chrome"
    assert app_name(r"C:\Program Files\VideoLAN\VLC\vlc.exe") == "Vlc"
    assert app_name("Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic") == "ZuneMusic"


# ---------- position and what's worth telling ----------

def test_position_counts_on_while_playing_and_stops_at_the_end():
    assert position_now(state(), 1002.5) == 12_500
    assert position_now(state(playing=False), 1002.5) == 10_000
    assert position_now(state(), 2000.0) == 200_000
    assert position_now(state(position_ms=None), 1002.5) is None


def test_news_is_a_new_song_a_pause_or_a_seek_not_normal_progress():
    before = state()
    assert not worth_sending(before, state(position_ms=12_000, measured_at=1002.0), 1002.0)
    assert worth_sending(before, state(playing=False), 1000.5)
    assert worth_sending(before, state(title="Next", track_id="other"), 1000.5)
    assert worth_sending(before, state(position_ms=90_000, measured_at=1002.0), 1002.0)  # a seek
    assert worth_sending(before, None, 1000.0)
    assert worth_sending(None, before, 1000.0)
    assert not worth_sending(None, None, 1000.0)


# ---------- API ----------

class FakeMedia:
    def __init__(self, states):
        self.states = list(states)
        self.calls = []

    async def snapshot(self):
        return self.states.pop(0) if len(self.states) > 1 else self.states[0]

    async def cover(self):
        return (b"\x89PNG fake", "image/png") if self.states[0] and self.states[0].has_cover else None

    async def control(self, action, position_ms=None):
        self.calls.append((action, position_ms))
        return True


@pytest.fixture
def client(tmp_path):
    def make(source, poll=0.01):
        app = create_app(tmp_path / "bb4.db", media_source=source, media_poll_seconds=poll)
        return TestClient(app, base_url="http://localhost")
    return make


def test_now_playing(client):
    with client(FakeMedia([state()])) as c:
        body = c.get("/api/media").json()
    assert body["available"] is True
    assert body["state"]["title"] == "Song" and body["state"]["playing"] is True


def test_not_available_without_a_source(client):
    with client(None) as c:
        assert c.get("/api/media").json() == {"available": False, "state": None, "note": None}
        assert c.post("/api/media/control", json={"action": "toggle"}).status_code == 503
        assert c.get("/api/media/cover").status_code == 404


def test_stream_sends_now_then_only_real_changes(client):
    # two identical snapshots (no news), then a pause
    source = FakeMedia([state(), state(), state(playing=False)])
    with client(source) as c, c.stream("GET", "/api/media/stream?limit=2") as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    assert [e["state"]["playing"] for e in events] == [True, False]


def test_cover(client):
    with client(FakeMedia([state()])) as c:
        c.get("/api/media")
        r = c.get("/api/media/cover")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    with client(FakeMedia([state(has_cover=False)])) as c:
        assert c.get("/api/media/cover").status_code == 404


def test_controls(client):
    source = FakeMedia([state()])
    with client(source) as c:
        assert c.post("/api/media/control", json={"action": "next"}).json() == {"ok": True}
        assert c.post("/api/media/control", json={"action": "seek", "position_ms": 5000}).json() == {"ok": True}
        assert c.post("/api/media/control", json={"action": "seek"}).status_code == 422
        assert c.post("/api/media/control", json={"action": "explode"}).status_code == 422
        assert c.post("/api/media/control", json={"action": "play", "x": 1}).status_code == 422
    assert source.calls == [("next", None), ("seek", 5000)]


def test_image_type_reads_the_bytes_not_the_label():
    assert image_type(b"\x89PNG\r\n\x1a\n" + b"x" * 10) == "image/png"
    assert image_type(b"\xff\xd8\xff\xe0" + b"x" * 10) == "image/jpeg"
    assert image_type(b"RIFF\0\0\0\0WEBPVP8 ") == "image/webp"
    assert image_type(b"GIF89a" + b"x" * 10) == "image/gif"
    assert image_type(b"\0\0\0\x1cftypavif") == "image/avif"
    assert image_type(b"\0\0\0\x1cftypheic") is None  # Chromium can't draw HEIC
    assert image_type(b"<html>not a picture</html>") is None
    assert image_type(b"") is None
