"""Exercises the REAL speech engine (skipped when the model isn't downloaded).

These exist because a mocked transcriber hid a real failure: faster-whisper
passed an argument the newest PyAV no longer accepts, so every real recording
failed while every unit test passed."""

import io
import math
import struct
import wave

import pytest

from bb4 import config
from bb4.voice.whisper import FasterWhisperTranscriber

MODEL_DIR = config.get_voice_models_dir() / config.get_voice_model()
pytestmark = pytest.mark.skipif(
    not (MODEL_DIR / "model.bin").is_file(),
    reason="speech model not downloaded (python -m bb4 voice-setup --yes)",
)


@pytest.fixture(scope="module")
def engine():
    return FasterWhisperTranscriber(
        config.get_voice_model(), config.get_voice_models_dir(), cpu_threads=2
    )


def sine_wav(seconds=1.0, rate=16000, freq=440.0) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        frames = b"".join(
            struct.pack("<h", int(8000 * math.sin(2 * math.pi * freq * i / rate)))
            for i in range(int(seconds * rate))
        )
        w.writeframes(frames)
    return buf.getvalue()


def sine_webm_opus(seconds=1.0, rate=48000) -> bytes | None:
    """What a browser's MediaRecorder produces (webm + opus), made in memory."""
    try:
        import av
        import numpy as np
    except ImportError:
        return None
    out = io.BytesIO()
    try:
        with av.open(out, mode="w", format="webm") as c:
            stream = c.add_stream("libopus", rate=rate)
            stream.layout = "mono"
            n = int(seconds * rate)
            t = np.arange(n) / rate
            samples = (0.3 * np.sin(2 * math.pi * 440 * t) * 32767).astype("<i2")
            frame = av.AudioFrame.from_ndarray(samples.reshape(1, -1), format="s16", layout="mono")
            frame.sample_rate = rate
            for packet in stream.encode(frame):
                c.mux(packet)
            for packet in stream.encode(None):
                c.mux(packet)
    except Exception:
        return None
    return out.getvalue()


def test_engine_decodes_wav_without_error(engine):
    result = engine.transcribe(sine_wav())
    assert isinstance(result.text, str)          # a tone has no words: "" is correct
    assert 0.9 < result.duration_s < 1.1
    assert result.model == config.get_voice_model()


def test_engine_decodes_browser_webm_opus(engine):
    audio = sine_webm_opus()
    if audio is None:
        pytest.skip("libopus/webm encoder not available to build the test clip")
    result = engine.transcribe(audio)
    assert 0.8 < result.duration_s < 1.3


def test_garbage_bytes_are_a_clean_rejection_not_a_crash(engine):
    from bb4.voice import AudioRejected

    with pytest.raises(AudioRejected, match="Couldn't read"):
        engine.transcribe(b"this is definitely not audio" * 50)


def test_engine_can_be_reused_after_a_rejection(engine):
    from bb4.voice import AudioRejected

    with pytest.raises(AudioRejected):
        engine.transcribe(b"nope" * 100)
    assert engine.transcribe(sine_wav(0.5)).duration_s > 0.4
