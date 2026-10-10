"""faster-whisper adapter (CTranslate2, CPU int8).

Never downloads at request time: the model must already be on disk
(`python -m bb4 voice-setup`). Audio is decoded from memory; nothing is written.
"""

import importlib.util
import io
import logging
import threading
import time
from pathlib import Path

from bb4.voice.base import (
    MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, AudioRejected, Transcript, VoiceBusy, VoiceStatus,
    VoiceUnavailable,
)


log = logging.getLogger("bb4.voice")  # never logs audio or transcripts


class FasterWhisperTranscriber:
    def __init__(self, model: str, models_dir: Path, cpu_threads: int = 4):
        self.model = model
        self.path = Path(models_dir) / model
        self.cpu_threads = cpu_threads
        self._engine = None
        self._load_lock = threading.Lock()
        self._run_lock = threading.Lock()

    # -- status ---------------------------------------------------------------
    def _engine_installed(self) -> bool:
        return importlib.util.find_spec("faster_whisper") is not None

    def _downloaded(self) -> bool:
        return (self.path / "model.bin").is_file() and (self.path / "config.json").is_file()

    def status(self) -> VoiceStatus:
        engine, model = self._engine_installed(), self._downloaded()
        error = None
        if not engine:
            error = "The speech engine isn't installed. Run: pip install -e \".[voice]\""
        elif not model:
            error = (f"The speech model '{self.model}' isn't downloaded yet. "
                     f"Run: python -m bb4 voice-setup --yes")
        return VoiceStatus(engine and model, self.model, engine, model, error)

    # -- work -----------------------------------------------------------------
    def _load(self):
        with self._load_lock:
            if self._engine is None:
                from faster_whisper import WhisperModel  # heavy import, deferred

                self._engine = WhisperModel(
                    str(self.path), device="cpu", compute_type="int8",
                    cpu_threads=self.cpu_threads, local_files_only=True,
                )
            return self._engine

    def transcribe(self, audio: bytes, language: str | None = "en") -> Transcript:
        st = self.status()
        if not st.available:
            raise VoiceUnavailable(st.error or "Speech-to-text isn't available.")
        if not audio:
            raise AudioRejected("No audio was received.")
        if len(audio) > MAX_AUDIO_BYTES:
            raise AudioRejected("That recording is too long. Try a shorter one.")
        if not self._run_lock.acquire(blocking=False):
            raise VoiceBusy("Still transcribing your last recording. Give it a moment.")
        try:
            try:
                engine = self._load()
            except Exception as exc:  # a broken install is NOT a bad recording
                log.exception("speech model failed to load")
                raise VoiceUnavailable(
                    "The speech engine couldn't start "
                    f"({exc.__class__.__name__}: {str(exc)[:150]}). "
                    "See the BB4 console for details."
                ) from exc
            started = time.monotonic()
            try:
                segments, info = engine.transcribe(
                    io.BytesIO(audio), language=language, beam_size=1, vad_filter=True,
                    condition_on_previous_text=False, without_timestamps=True,
                )
                if info.duration > MAX_AUDIO_SECONDS:
                    raise AudioRejected("That recording is too long. Try a shorter one.")
                text = " ".join(s.text.strip() for s in segments).strip()
            except AudioRejected:
                raise
            except TypeError as exc:
                # Not a data problem: a library/API mismatch (e.g. the PyAV change).
                log.exception("speech engine API mismatch")
                raise VoiceUnavailable(
                    "The speech engine is installed incorrectly "
                    f"({str(exc)[:150]}). Try: pip install -e \".[voice]\""
                ) from exc
            except Exception as exc:  # undecodable / corrupt audio
                log.warning("could not decode audio: %s", exc.__class__.__name__)
                raise AudioRejected("Couldn't read that recording. Try again.") from exc
            return Transcript(
                text=text, duration_s=round(info.duration, 2),
                elapsed_ms=int((time.monotonic() - started) * 1000), model=self.model,
            )
        finally:
            self._run_lock.release()
