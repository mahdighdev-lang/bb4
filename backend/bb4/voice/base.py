from dataclasses import dataclass
from typing import Protocol

MAX_AUDIO_BYTES = 8 * 1024 * 1024   # ~minutes of opus; generous, bounded
MAX_AUDIO_SECONDS = 120.0


class VoiceError(Exception):
    """Message is safe to show to the user."""


class VoiceUnavailable(VoiceError):
    """Speech engine or model isn't installed."""


class AudioRejected(VoiceError):
    """Too big, too long, or not readable as audio."""


class VoiceBusy(VoiceError):
    """Another transcription is running."""


@dataclass
class Transcript:
    text: str
    duration_s: float
    elapsed_ms: int
    model: str


@dataclass
class VoiceStatus:
    available: bool
    model: str
    engine_installed: bool
    model_downloaded: bool
    error: str | None = None


class Transcriber(Protocol):
    model: str

    def status(self) -> VoiceStatus:
        """Cheap; never raises and never downloads anything."""
        ...

    def transcribe(self, audio: bytes, language: str | None = "en") -> Transcript:
        """Raises a VoiceError subclass on failure."""
        ...
