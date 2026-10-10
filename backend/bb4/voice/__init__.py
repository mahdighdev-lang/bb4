"""Local speech-to-text. Audio is processed in memory on this computer and never
stored or sent anywhere."""

from bb4.voice.base import (
    AudioRejected, Transcriber, Transcript, VoiceBusy, VoiceError, VoiceStatus, VoiceUnavailable,
)

__all__ = [
    "AudioRejected", "Transcriber", "Transcript", "VoiceBusy", "VoiceError", "VoiceStatus",
    "VoiceUnavailable",
]
