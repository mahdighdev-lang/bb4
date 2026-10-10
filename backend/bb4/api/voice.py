import dataclasses

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from bb4.voice import VoiceBusy
from bb4.voice.base import MAX_AUDIO_BYTES

router = APIRouter(tags=["voice"])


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
