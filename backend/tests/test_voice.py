import importlib.util

import pytest
from fastapi.testclient import TestClient

from bb4.main import create_app
from bb4.voice import AudioRejected, VoiceBusy
from bb4.voice.base import MAX_AUDIO_BYTES
from bb4.voice.fake import FakeTranscriber
from bb4.voice.whisper import FasterWhisperTranscriber

# The real speech engine is the optional `[voice]` extra; without it these tests are skipped.
needs_whisper = pytest.mark.skipif(importlib.util.find_spec("faster_whisper") is None,
                                   reason="needs the [voice] extra (faster-whisper)")


def make(tmp_path, transcriber):
    app = create_app(tmp_path / "bb4.db", transcriber=transcriber)
    return TestClient(app, base_url="http://localhost")


AUDIO = b"RIFF....WAVEfmt fake audio bytes" * 10


def test_status_reports_availability(tmp_path):
    with make(tmp_path, FakeTranscriber()) as c:
        s = c.get("/api/voice/status").json()
        assert s == {"available": True, "model": "fake-stt", "engine_installed": True,
                     "model_downloaded": True, "error": None}
    with make(tmp_path, FakeTranscriber(available=False)) as c:
        s = c.get("/api/voice/status").json()
        assert s["available"] is False and "not installed" in s["error"]


def test_transcribe_returns_text_and_never_echoes_audio(tmp_path):
    fake = FakeTranscriber(text="what is still open on the telescope")
    with make(tmp_path, fake) as c:
        r = c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": "audio/webm;codecs=opus"})
        assert r.status_code == 200
        assert r.json()["text"] == "what is still open on the telescope"
        assert r.json()["model"] == "fake-stt"
        assert fake.calls == [{"bytes": len(AUDIO), "language": "en"}]


@pytest.mark.parametrize("ctype", ["audio/webm", "audio/wav", "video/webm", "application/octet-stream"])
def test_accepts_browser_audio_types(tmp_path, ctype):
    with make(tmp_path, FakeTranscriber()) as c:
        assert c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": ctype}).status_code == 200


@pytest.mark.parametrize("ctype", ["application/json", "text/plain", "image/png"])
def test_rejects_non_audio_content_types(tmp_path, ctype):
    fake = FakeTranscriber()
    with make(tmp_path, fake) as c:
        r = c.post("/api/voice/transcribe", content=b"{}", headers={"content-type": ctype})
        assert r.status_code == 415
        assert fake.calls == []


def test_empty_and_oversized_audio_are_rejected(tmp_path):
    fake = FakeTranscriber()
    with make(tmp_path, fake) as c:
        h = {"content-type": "audio/webm"}
        assert c.post("/api/voice/transcribe", content=b"", headers=h).status_code == 422
        calls_before = len(fake.calls)
        big = b"x" * (MAX_AUDIO_BYTES + 1)
        r = c.post("/api/voice/transcribe", content=big, headers=h)
        assert r.status_code == 413 and "too long" in r.json()["detail"]
        assert len(fake.calls) == calls_before  # an oversized body never reaches the engine


def test_unavailable_engine_gives_actionable_503(tmp_path):
    t = FasterWhisperTranscriber("distil-small.en", tmp_path / "no-models")
    with make(tmp_path, t) as c:
        s = c.get("/api/voice/status").json()
        assert s["available"] is False and "voice-setup" in s["error"] or "pip install" in s["error"]
        r = c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": "audio/webm"})
        assert r.status_code == 503
        assert "voice-setup" in r.json()["detail"] or "pip install" in r.json()["detail"]
    assert not (tmp_path / "no-models").exists()  # status/transcribe never download


def test_busy_maps_to_409(tmp_path):
    with make(tmp_path, FakeTranscriber(error=VoiceBusy("Still transcribing your last recording."))) as c:
        r = c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": "audio/webm"})
        assert r.status_code == 409 and "Still transcribing" in r.json()["detail"]


def test_unreadable_audio_maps_to_422(tmp_path):
    with make(tmp_path, FakeTranscriber(error=AudioRejected("Couldn't read that recording. Try again."))) as c:
        r = c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": "audio/webm"})
        assert r.status_code == 422


def test_audio_is_never_written_to_disk(tmp_path):
    before = {p for p in tmp_path.rglob("*")}
    with make(tmp_path, FakeTranscriber()) as c:
        c.post("/api/voice/transcribe", content=AUDIO, headers={"content-type": "audio/webm"})
    created = {p.name for p in set(tmp_path.rglob("*")) - before}
    assert not any(n.endswith((".webm", ".wav", ".ogg", ".mp3")) for n in created)


@needs_whisper
def test_real_engine_status_when_model_is_present(tmp_path):
    model_dir = tmp_path / "models" / "distil-small.en"
    model_dir.mkdir(parents=True)
    (model_dir / "model.bin").write_bytes(b"x")
    (model_dir / "config.json").write_text("{}")
    t = FasterWhisperTranscriber("distil-small.en", tmp_path / "models")
    st = t.status()
    assert st.model_downloaded is True and st.engine_installed is True and st.available is True


@needs_whisper
def test_transcriber_rejects_empty_input_before_loading_anything(tmp_path):
    model_dir = tmp_path / "models" / "m"
    model_dir.mkdir(parents=True)
    (model_dir / "model.bin").write_bytes(b"x")
    (model_dir / "config.json").write_text("{}")
    t = FasterWhisperTranscriber("m", tmp_path / "models")
    with pytest.raises(AudioRejected):
        t.transcribe(b"")
    assert t._engine is None  # the (expensive) model was never loaded
