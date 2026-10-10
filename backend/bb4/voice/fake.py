"""Deterministic transcriber for tests. No model, no audio decoding."""

from bb4.voice.base import (
    MAX_AUDIO_BYTES, AudioRejected, Transcript, VoiceError, VoiceStatus,
)


class FakeTranscriber:
    def __init__(self, text: str = "hello from the microphone", model: str = "fake-stt",
                 error: VoiceError | None = None, available: bool = True):
        self.model = model
        self._text, self._error, self._available = text, error, available
        self.calls: list[dict] = []

    def status(self) -> VoiceStatus:
        return VoiceStatus(
            self._available, self.model, self._available, self._available,
            None if self._available else "fake speech model is not installed",
        )

    def transcribe(self, audio: bytes, language: str | None = "en") -> Transcript:
        self.calls.append({"bytes": len(audio), "language": language})
        if self._error:
            raise self._error
        if not audio:
            raise AudioRejected("No audio was received.")
        if len(audio) > MAX_AUDIO_BYTES:
            raise AudioRejected("That recording is too long. Try a shorter one.")
        return Transcript(self._text, 1.0, 1, self.model)
