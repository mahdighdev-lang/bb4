"""What's playing on a Mac (bb4/media/macos.py): the osascript answers are replaced by sample
answers in the shape the status script prints, so this runs anywhere. Whether Spotify and Music
really answer like this can only be checked on a Mac."""

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from bb4.main import create_app
from bb4.media import macos
from bb4.media.macos import (
    MacMediaSource, cover_allowed, control_script, image_type, not_allowed, osascript, parse_players,
)

# Spotify playing (duration in ms), Music paused (duration in seconds, as Music reports it).
BOTH = json.dumps([
    {"app": "Spotify", "state": "playing", "title": "Midnight City", "artist": "M83",
     "album": "Hurry Up, We're Dreaming", "duration": 243960, "position": 61.234,
     "id": "spotify:track:1eyzqe2QqGZUmfcPZtrIyt",
     "artwork_url": "https://i.scdn.co/image/ab67616d0000b273fff2cb485c36a6d8f639bdba"},
    {"app": "Music", "state": "paused", "title": "Clair de lune", "artist": "Debussy", "album": "Suite bergamasque",
     "duration": 301.5, "position": 12.0, "id": "8E2B9F7E4C1A0D33", "artworks": 1},
])
MUSIC_ONLY = json.dumps([{"app": "Music", "state": "playing", "title": "Clair de lune", "artist": "Debussy",
                          "album": "", "duration": 301.5, "position": 400.0, "id": "8E2B", "artworks": 0}])
SPOTIFY_IDLE = json.dumps([{"app": "Spotify", "state": "stopped", "title": "", "artist": "", "album": "",
                            "duration": 0, "position": 0, "id": ""}])
REFUSED = json.dumps([{"app": "Spotify", "error": "Error: Not authorized to send Apple events to Spotify. (-1743)"}])
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 20
JPEG = b"\xff\xd8\xff\xe0" + b"\0" * 20


def test_parse_both_apps_with_their_own_units():
    players, error = parse_players(BOTH)
    assert error is None
    spotify, music = players
    assert (spotify.app, spotify.playing, spotify.duration_ms, spotify.position_ms) == ("Spotify", True, 243960, 61234)
    assert spotify.artwork_url.startswith("https://i.scdn.co/")
    assert (music.app, music.playing, music.duration_ms, music.position_ms, music.artworks) == (
        "Music", False, 301500, 12000, 1)


def test_parse_keeps_the_position_inside_the_song_and_skips_empty_players():
    (music,), _ = parse_players(MUSIC_ONLY)
    assert music.position_ms == 301500
    assert parse_players(SPOTIFY_IDLE) == ([], None)


def test_parse_is_forgiving():
    for text in ("", "not json", "{}", "[1, 2]", json.dumps([{"app": "VLC", "title": "x", "state": "playing"}])):
        assert parse_players(text) == ([], None)


def test_a_refused_apple_event_is_recognised():
    players, error = parse_players(REFUSED)
    assert players == [] and not_allowed(error)
    assert not_allowed("execution error: Not authorised to send Apple events to Music. (-1743)")
    assert not not_allowed(None) and not not_allowed("Can't get current track")


def test_spotify_covers_only_from_spotify_and_only_when_allowed():
    url = "https://i.scdn.co/image/ab67616d0000b273"
    assert cover_allowed(url, {})
    assert not cover_allowed(url, {"BB4_SPOTIFY_COVERS": "off"})
    assert not cover_allowed("http://i.scdn.co/image/x", {})            # never plain http
    assert not cover_allowed("https://evil.example/i.scdn.co/x", {})
    assert not cover_allowed("https://i.scdn.co.evil.example/x", {})
    assert not cover_allowed("https://user@i.scdn.co/x", {})
    assert not cover_allowed(None, {})


def test_image_type_by_its_first_bytes():
    assert image_type(PNG) == "image/png"
    assert image_type(JPEG) == "image/jpeg"
    assert image_type(b"<html>") is None


def test_control_scripts_hold_only_fixed_text_and_a_number():
    assert control_script("Spotify", "toggle") == (
        'var app = Application("Spotify");\nif (!app.running()) { "no"; } else { app.playpause(); "ok"; }')
    assert "app.nextTrack();" in control_script("Music", "next")
    assert "app.previousTrack();" in control_script("Music", "previous")
    assert "app.playerPosition = 83.500;" in control_script("Spotify", "seek", 83500)
    assert control_script("Spotify", "seek") is None
    assert control_script('Spotify"); evil("', "play") is None


def test_osascript_command_line():
    assert osascript("a\nb", javascript=True) == ["osascript", "-l", "JavaScript", "-e", "a", "-e", "b"]
    assert osascript("x", argv=("/tmp/f",)) == ["osascript", "-e", "x", "/tmp/f"]


class FakeMac:
    """Answers osascript like a Mac would: the status script, controls, Music's artwork."""

    def __init__(self, status=BOTH, code=0, err=""):
        self.status, self.code, self.err, self.calls = status, code, err, []

    def __call__(self, args, timeout):
        self.calls.append(args)
        script = "\n".join(args[i + 1] for i, a in enumerate(args) if a == "-e")
        if "JSON.stringify" in script:
            return self.code, self.status, self.err
        if "raw data of artwork" in script:
            with open(args[-1], "wb") as f:
                f.write(PNG)
            return 0, "ok\n", ""
        return 0, "ok\n", ""


def test_source_shows_the_playing_app_spotify_first():
    fake = FakeMac()
    source = MacMediaSource(runner=fake, fetch=lambda url: (JPEG, "image/jpeg"), now=lambda: 1000.0)
    state = asyncio.run(source.snapshot())
    assert (state.app, state.app_name, state.title, state.playing, state.measured_at) == (
        "Spotify", "Spotify", "Midnight City", True, 1000.0)
    assert state.has_cover and source.note == macos.NOTE


def test_source_cover_spotify_from_its_address_music_from_the_app():
    asked = []
    source = MacMediaSource(runner=FakeMac(), fetch=lambda url: asked.append(url) or (JPEG, "image/jpeg"))
    asyncio.run(source.snapshot())
    assert asyncio.run(source.cover()) == (JPEG, "image/jpeg")
    asyncio.run(source.cover())  # the same song: kept, not fetched again
    assert len(asked) == 1

    music = MacMediaSource(runner=FakeMac(status=json.dumps(json.loads(BOTH)[1:])), fetch=lambda url: None)
    assert asyncio.run(music.snapshot()).app == "Music"
    assert asyncio.run(music.cover()) == (PNG, "image/png")


def test_source_controls_the_app_shown():
    fake = FakeMac(status=json.dumps(json.loads(BOTH)[1:]))
    source = MacMediaSource(runner=fake)
    assert asyncio.run(source.control("next")) is True  # looks first, then asks Music
    assert any('Application("Music")' in " ".join(c) and "nextTrack" in " ".join(c) for c in fake.calls)
    assert asyncio.run(source.control("seek")) is False


def test_source_says_when_macos_refused():
    source = MacMediaSource(runner=FakeMac(status=REFUSED))
    assert asyncio.run(source.snapshot()) is None
    assert source.note == macos.NOT_ALLOWED
    failing = MacMediaSource(runner=FakeMac(status="", code=1, err="execution error: ... (-1743)"))
    assert asyncio.run(failing.snapshot()) is None and failing.note == macos.NOT_ALLOWED


def test_the_api_passes_the_note_on(tmp_path):
    source = MacMediaSource(runner=FakeMac(status="[]"))
    app = create_app(tmp_path / "bb4.db", media_source=source)
    with TestClient(app, base_url="http://localhost") as c:
        body = c.get("/api/media").json()
    assert body == {"available": True, "state": None, "note": macos.NOTE}


@pytest.mark.parametrize("platform, expected", [("darwin", "MacMediaSource"), ("linux", None)])
def test_default_source_by_platform(monkeypatch, platform, expected):
    from bb4 import media, platforms

    monkeypatch.setattr(platforms.sys, "platform", platform)
    source = media.default_media_source()
    assert (type(source).__name__ if source else None) == expected
