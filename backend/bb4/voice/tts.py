"""Local neural text-to-speech (Kokoro and Piper). Offline; nothing is downloaded
at request time and no text leaves this computer."""

import importlib.util
import io
import logging
import re
import threading
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from bb4.voice.base import VoiceBusy, VoiceError, VoiceUnavailable

log = logging.getLogger("bb4.voice.tts")  # never logs the text being spoken

MAX_TEXT_CHARS = 1_000          # callers split answers into sentences
DEFAULT_VOICE = "kokoro:af_heart"

# Kokoro voices worth offering (id -> label). The pack has many more.
KOKORO_VOICES = {
    "af_heart": "Heart (US, female)",
    "af_bella": "Bella (US, female)",
    "am_michael": "Michael (US, male)",
    "bf_emma": "Emma (UK, female)",
    "bm_george": "George (UK, male)",
}
KOKORO_FILES = ("kokoro-v1.0.int8.onnx", "voices-v1.0.bin")


class AudioTooLong(VoiceError):
    """Text too long for one request."""


@dataclass(frozen=True)
class TtsVoice:
    id: str        # "kokoro:af_heart" / "piper:en_US-ryan-high"
    engine: str    # "kokoro" | "piper"
    label: str


@dataclass
class TtsStatus:
    available: bool
    voices: list[TtsVoice]
    error: str | None = None


class Synthesizer(Protocol):
    def status(self) -> TtsStatus: ...
    def synthesize(self, text: str, voice_id: str) -> bytes:
        """Returns a complete WAV file. Raises a VoiceError subclass."""
        ...


def piper_label(name: str) -> str:
    """'en_US-ryan-high' -> 'Ryan (US, high quality, Piper)'."""
    m = re.match(r"^[a-z]{2}_([A-Z]{2})-([A-Za-z0-9_]+)-(x_low|low|medium|high)$", name)
    if not m:
        return f"{name} (Piper)"
    region, speaker, quality = m.groups()
    return f"{speaker.replace('_', ' ').title()} ({region}, {quality.replace('_', ' ')} quality, Piper)"


def clean_for_speech(text: str) -> str:
    text = re.sub(r"\[(\d{1,3})\]", "", text)
    text = re.sub(r"https?://\S+", "a link", text)
    text = re.sub(r"[*_`#>]+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _wav_bytes(samples, rate: int) -> bytes:
    import numpy as np

    pcm = (np.clip(np.asarray(samples, dtype="float32"), -1.0, 1.0) * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


class LocalSynthesizer:
    def __init__(self, models_dir: Path):
        self.dir = Path(models_dir)
        self._kokoro = None
        self._piper: dict[str, object] = {}
        self._load_lock = threading.Lock()
        self._run_lock = threading.Lock()

    # -- discovery ------------------------------------------------------------
    def _kokoro_ready(self) -> bool:
        return importlib.util.find_spec("kokoro_onnx") is not None and all(
            (self.dir / "kokoro" / f).is_file() for f in KOKORO_FILES
        )

    def _piper_voices(self) -> list[str]:
        if importlib.util.find_spec("piper") is None:
            return []
        folder = self.dir / "piper"
        if not folder.is_dir():
            return []
        return sorted(
            p.stem for p in folder.glob("*.onnx") if (folder / f"{p.name}.json").is_file()
        )

    def status(self) -> TtsStatus:
        voices: list[TtsVoice] = []
        if self._kokoro_ready():
            voices += [TtsVoice(f"kokoro:{k}", "kokoro", v) for k, v in KOKORO_VOICES.items()]
        voices += [
            TtsVoice(f"piper:{name}", "piper", piper_label(name))
            for name in self._piper_voices()
        ]
        if voices:
            return TtsStatus(True, voices)
        return TtsStatus(
            False, [],
            "No neural voice is installed. Run: pip install -e \".[tts]\" then "
            "python -m bb4 voice-setup --tts --yes",
        )

    # -- synthesis ------------------------------------------------------------
    def _load_kokoro(self):
        with self._load_lock:
            if self._kokoro is None:
                from kokoro_onnx import Kokoro

                self._kokoro = Kokoro(
                    str(self.dir / "kokoro" / KOKORO_FILES[0]),
                    str(self.dir / "kokoro" / KOKORO_FILES[1]),
                )
            return self._kokoro

    def _load_piper(self, name: str):
        with self._load_lock:
            if name not in self._piper:
                from piper import PiperVoice

                self._piper[name] = PiperVoice.load(str(self.dir / "piper" / f"{name}.onnx"))
            return self._piper[name]

    def synthesize(self, text: str, voice_id: str) -> bytes:
        text = clean_for_speech(text)
        if not text:
            raise AudioTooLong("There is nothing to say.")
        if len(text) > MAX_TEXT_CHARS:
            raise AudioTooLong(f"That text is too long to speak in one go (max {MAX_TEXT_CHARS}).")
        st = self.status()
        voice = next((v for v in st.voices if v.id == voice_id), None)
        if voice is None:
            raise VoiceUnavailable(
                st.error or f"The voice '{voice_id}' isn't installed. Pick one from the list."
            )
        if not self._run_lock.acquire(timeout=30):
            raise VoiceBusy("Still preparing the previous sentence. Give it a moment.")
        try:
            try:
                if voice.engine == "kokoro":
                    kokoro = self._load_kokoro()
                    key = voice.id.split(":", 1)[1]
                    lang = "en-gb" if key.startswith("b") else "en-us"
                    samples, rate = kokoro.create(text, voice=key, speed=1.0, lang=lang)
                    return _wav_bytes(samples, rate)
                piper = self._load_piper(voice.id.split(":", 1)[1])
                buf = io.BytesIO()
                with wave.open(buf, "wb") as w:
                    piper.synthesize_wav(text, w)
                return buf.getvalue()
            except VoiceError:
                raise
            except Exception as exc:
                log.exception("speech synthesis failed (%s)", voice.engine)
                raise VoiceUnavailable(
                    f"The voice engine ({voice.engine}) failed "
                    f"({exc.__class__.__name__}). See the BB4 console for details."
                ) from exc
        finally:
            self._run_lock.release()
