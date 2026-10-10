import dataclasses
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from bb4.api.deps import get_db
from bb4.repositories import settings
from bb4.voice import VoiceBusy
from bb4.voice.base import MAX_AUDIO_BYTES
from bb4.voice.tts import DEFAULT_VOICE, MAX_TEXT_CHARS

router = APIRouter(tags=["voice"])


class TtsVoiceOut(BaseModel):
    id: str
    engine: str
    label: str


class TtsStatusOut(BaseModel):
    available: bool
    voices: list[TtsVoiceOut]
    current: str | None
    error: str | None


class VoiceChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    voice: str = Field(max_length=80)


class SpeakIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(max_length=MAX_TEXT_CHARS * 2)
    voice: str | None = Field(default=None, max_length=80)


def _current_voice(db: sqlite3.Connection, st) -> str | None:
    ids = [v.id for v in st.voices]
    chosen = settings.get(db, "tts_voice") or DEFAULT_VOICE
    if chosen in ids:
        return chosen
    return ids[0] if ids else None


@router.get("/voice/tts/status", response_model=TtsStatusOut)
def tts_status(request: Request, db: sqlite3.Connection = Depends(get_db)):
    """Which neural voices are installed and which is selected. Never downloads."""
    st = request.app.state.synthesizer_factory().status()
    return {
        "available": st.available,
        "voices": [dataclasses.asdict(v) for v in st.voices],
        "current": _current_voice(db, st),
        "error": st.error,
    }


@router.put("/voice/tts/voice", response_model=TtsStatusOut)
def choose_voice(body: VoiceChoice, request: Request, db: sqlite3.Connection = Depends(get_db)):
    st = request.app.state.synthesizer_factory().status()
    if body.voice not in {v.id for v in st.voices}:
        raise HTTPException(422, "That voice isn't installed.")
    settings.set_value(db, "tts_voice", body.voice)
    return tts_status(request, db)


@router.post("/voice/speak")
async def speak(body: SpeakIn, request: Request, db: sqlite3.Connection = Depends(get_db)):
    """Text in, WAV out, synthesised locally. The text is not stored or logged."""
    synth = request.app.state.synthesizer_factory()
    voice = body.voice or _current_voice(db, synth.status())
    if voice is None:
        raise HTTPException(503, synth.status().error or "No neural voice is installed.")
    wav = await run_in_threadpool(synth.synthesize, body.text, voice)
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})


class VoiceStatusOut(BaseModel):
    available: bool
    model: str
    engine_installed: bool
    model_downloaded: bool
    error: str | None


class TranscriptOut(BaseModel):
    text: str
    duration_s: float
    elapsed_ms: int
    model: str


@router.get("/voice/status", response_model=VoiceStatusOut)
def voice_status(request: Request):
    """Is local speech-to-text ready? Never downloads anything."""
    return dataclasses.asdict(request.app.state.transcriber_factory().status())


@router.post("/voice/transcribe", response_model=TranscriptOut)
async def transcribe(request: Request):
    """Body: raw audio (e.g. audio/webm from the browser's MediaRecorder).

    The audio is decoded in memory, transcribed locally and discarded. The text
    only fills the message box; nothing is sent or executed by voice.
    """
    ctype = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if not (ctype.startswith("audio/") or ctype in ("video/webm", "application/octet-stream")):
        raise HTTPException(415, "Send the recording as audio (for example audio/webm).")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "That recording is too long. Try a shorter one.")

    chunks, size = [], 0
    async for chunk in request.stream():  # bounded read: never buffer unlimited input
        size += len(chunk)
        if size > MAX_AUDIO_BYTES:
            raise HTTPException(413, "That recording is too long. Try a shorter one.")
        chunks.append(chunk)

    transcriber = request.app.state.transcriber_factory()
    try:
        result = await run_in_threadpool(transcriber.transcribe, b"".join(chunks), "en")
    except VoiceBusy as exc:
        raise HTTPException(409, str(exc)) from None
    return dataclasses.asdict(result)
