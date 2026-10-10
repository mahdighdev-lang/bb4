"""Deterministic synthesizer for tests: a short sine WAV, no models."""

import io
import math
import struct
import wave

from bb4.voice.base import VoiceError, VoiceUnavailable
from bb4.voice.tts import AudioTooLong, MAX_TEXT_CHARS, TtsStatus, TtsVoice, clean_for_speech


class FakeSynthesizer:
    def __init__(self, voices=("fake:one", "fake:two"), available=True, error: VoiceError | None = None):
        self._voices = [TtsVoice(v, "fake", v) for v in voices] if available else []
        self._error = error
        self.calls: list[tuple[str, str]] = []

    def status(self) -> TtsStatus:
        if self._voices:
            return TtsStatus(True, self._voices)
        return TtsStatus(False, [], "No neural voice is installed.")

    def synthesize(self, text: str, voice_id: str) -> bytes:
        self.calls.append((text, voice_id))
        if self._error:
            raise self._error
        spoken = clean_for_speech(text)
        if not spoken:
            raise AudioTooLong("There is nothing to say.")
        if len(spoken) > MAX_TEXT_CHARS:
            raise AudioTooLong("That text is too long to speak in one go.")
        if voice_id not in {v.id for v in self._voices}:
            raise VoiceUnavailable(f"The voice '{voice_id}' isn't installed.")
        rate = 16000
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate)
            w.writeframes(b"".join(
                struct.pack("<h", int(6000 * math.sin(2 * math.pi * 440 * i / rate)))
                for i in range(rate // 4)
            ))
        return buf.getvalue()
