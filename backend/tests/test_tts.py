import io
import wave

import pytest
from fastapi.testclient import TestClient

from bb4 import config
from bb4.main import create_app
from bb4.voice import VoiceBusy
from bb4.voice.fake_tts import FakeSynthesizer
from bb4.voice.tts import LocalSynthesizer, MAX_TEXT_CHARS, clean_for_speech


def make(tmp_path, synth):
    app = create_app(tmp_path / "bb4.db", synthesizer=synth)
    return TestClient(app, base_url="http://localhost")


def wav_info(data: bytes):
    with wave.open(io.BytesIO(data)) as w:
        return w.getnchannels(), w.getframerate(), w.getnframes()


# --- API ---------------------------------------------------------------------

def test_status_lists_voices_and_defaults_to_the_first_when_unset(tmp_path):
    with make(tmp_path, FakeSynthesizer(("kokoro:af_heart", "piper:ryan"))) as c:
        s = c.get("/api/voice/tts/status").json()
        assert s["available"] is True
        assert [v["id"] for v in s["voices"]] == ["kokoro:af_heart", "piper:ryan"]
        assert s["current"] == "kokoro:af_heart" and s["error"] is None


def test_unavailable_status_has_an_actionable_message(tmp_path):
    with make(tmp_path, FakeSynthesizer(available=False)) as c:
        s = c.get("/api/voice/tts/status").json()
        assert s == {"available": False, "voices": [], "current": None, "error": "No neural voice is installed."}
        r = c.post("/api/voice/speak", json={"text": "Hello"})
        assert r.status_code == 503


def test_speak_returns_a_valid_wav_and_is_not_cacheable(tmp_path):
    synth = FakeSynthesizer()
    with make(tmp_path, synth) as c:
        r = c.post("/api/voice/speak", json={"text": "You have 175 euros left [1]."})
        assert r.status_code == 200
        assert r.headers["content-type"] == "audio/wav"
        assert r.headers["cache-control"] == "no-store"
        channels, rate, frames = wav_info(r.content)
        assert (channels, rate) == (1, 16000) and frames > 0
        assert synth.calls[0][1] == "fake:one"  # the default voice


def test_choose_voice_persists_and_is_used(tmp_path):
    synth = FakeSynthesizer()
    with make(tmp_path, synth) as c:
        assert c.put("/api/voice/tts/voice", json={"voice": "fake:two"}).json()["current"] == "fake:two"
        c.post("/api/voice/speak", json={"text": "Hi there"})
        assert synth.calls[-1][1] == "fake:two"
        assert c.get("/api/voice/tts/status").json()["current"] == "fake:two"


@pytest.mark.parametrize("voice", ["nope:nothing", "kokoro:af_heart", "../../etc", ""])
def test_cannot_choose_a_voice_that_is_not_installed(tmp_path, voice):
    with make(tmp_path, FakeSynthesizer()) as c:
        assert c.put("/api/voice/tts/voice", json={"voice": voice}).status_code == 422
        assert c.get("/api/voice/tts/status").json()["current"] == "fake:one"


def test_text_limits_and_validation(tmp_path):
    with make(tmp_path, FakeSynthesizer()) as c:
        assert c.post("/api/voice/speak", json={"text": "   "}).status_code == 422
        assert c.post("/api/voice/speak", json={"text": "[1][2]"}).status_code == 422  # nothing left to say
        assert c.post("/api/voice/speak", json={"text": "x" * (MAX_TEXT_CHARS + 1)}).status_code == 422
        assert c.post("/api/voice/speak", json={"text": "hi", "extra": 1}).status_code == 422
        assert c.post("/api/voice/speak", json={"text": "hi", "voice": "fake:missing"}).status_code == 503


def test_busy_synthesizer_maps_to_409(tmp_path):
    with make(tmp_path, FakeSynthesizer(error=VoiceBusy("Still preparing the previous sentence."))) as c:
        r = c.post("/api/voice/speak", json={"text": "Hello there"})
        assert r.status_code == 409


@pytest.mark.parametrize(
    "name,label",
    [("en_US-ryan-high", "Ryan (US, high quality, Piper)"),
     ("en_GB-alan-medium", "Alan (GB, medium quality, Piper)"),
     ("en_US-libritts_r-medium", "Libritts R (US, medium quality, Piper)"),
     ("custom-voice", "custom-voice (Piper)")],
)
def test_piper_labels_are_readable(name, label):
    from bb4.voice.tts import piper_label

    assert piper_label(name) == label


def test_clean_for_speech_removes_markers_links_and_markdown():
    assert clean_for_speech("Order it [1][2]. See https://x.org/a?b=1 **now**.") == "Order it . See a link now."


# --- the real engines (skipped unless the models are present) ----------------

TTS_DIR = config.get_tts_models_dir()
kokoro_ready = (TTS_DIR / "kokoro" / "kokoro-v1.0.int8.onnx").is_file() and (TTS_DIR / "kokoro" / "voices-v1.0.bin").is_file()
piper_ready = (TTS_DIR / "piper" / "en_US-ryan-high.onnx").is_file()


@pytest.mark.skipif(not kokoro_ready, reason="Kokoro voice pack not downloaded")
@pytest.mark.parametrize("voice", ["kokoro:af_heart", "kokoro:bm_george"])
def test_real_kokoro_speaks(voice):
    s = LocalSynthesizer(TTS_DIR)
    assert voice in [v.id for v in s.status().voices]
    channels, rate, frames = wav_info(s.synthesize("The telescope project is active.", voice))
    assert channels == 1 and rate >= 16000 and 1.0 < frames / rate < 6.0


@pytest.mark.skipif(not piper_ready, reason="Piper voice not downloaded")
def test_real_piper_speaks():
    s = LocalSynthesizer(TTS_DIR)
    channels, rate, frames = wav_info(s.synthesize("You have 175 euros left.", "piper:en_US-ryan-high"))
    assert channels == 1 and 1.0 < frames / rate < 6.0


@pytest.mark.skipif(not kokoro_ready, reason="Kokoro voice pack not downloaded")
def test_real_engine_rejects_unknown_voices_and_overlong_text():
    from bb4.voice import VoiceUnavailable
    from bb4.voice.tts import AudioTooLong

    s = LocalSynthesizer(TTS_DIR)
    with pytest.raises(VoiceUnavailable):
        s.synthesize("hello", "kokoro:not_a_voice")
    with pytest.raises(AudioTooLong):
        s.synthesize("x" * (MAX_TEXT_CHARS + 1), "kokoro:af_heart")


def test_missing_models_report_what_to_run(tmp_path):
    st = LocalSynthesizer(tmp_path / "empty").status()
    assert st.available is False and "voice-setup --tts --yes" in st.error
    assert not (tmp_path / "empty").exists()  # status never creates or downloads anything
