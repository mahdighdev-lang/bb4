"""What's playing on this PC, for the island: a snapshot, a live stream of changes, the cover
and the controls. Read from Windows' media controls; nothing is stored."""

import asyncio
import dataclasses
import json
import time

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from bb4.media import Action, MediaState
from bb4.media.base import worth_sending

router = APIRouter(tags=["media"])

KEEP_ALIVE_SECONDS = 15


class ControlIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Action
    position_ms: int | None = Field(default=None, ge=0, le=24 * 3600 * 1000)


def _payload(available: bool, state: MediaState | None) -> dict:
    return {"available": available, "state": dataclasses.asdict(state) if state else None}


@router.get("/media")
async def media_now(request: Request):
    """What's playing now. `available` is false where BB4 can't read media (see README)."""
    source = request.app.state.media_source_factory()
    return _payload(source is not None, await source.snapshot() if source else None)


@router.get("/media/stream")
async def media_stream(request: Request, limit: int | None = Query(default=None, ge=1, le=1000)):
    """Server-sent events: one `media` event now, then one whenever the song, play/pause or
    position (a seek) changes. Listeners count the position on themselves in between.
    `limit` ends the stream after that many events (tests)."""
    source = request.app.state.media_source_factory()
    interval = request.app.state.media_poll_seconds

    async def events():
        sent = 0
        last: MediaState | None = None
        quiet = 0.0
        while not await request.is_disconnected():
            state = await source.snapshot() if source else None
            if sent == 0 or worth_sending(last, state, time.time()):
                yield f"event: media\ndata: {json.dumps(_payload(source is not None, state))}\n\n"
                last, sent, quiet = state, sent + 1, 0.0
                if limit and sent >= limit:
                    return
            elif (quiet := quiet + interval) >= KEEP_ALIVE_SECONDS:
                yield ": still here\n\n"
                quiet = 0.0
            await asyncio.sleep(interval)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


@router.get("/media/cover")
async def media_cover(request: Request):
    """The current song's artwork (ask again when its `track_id` changes)."""
    source = request.app.state.media_source_factory()
    art = await source.cover() if source else None
    if art is None:
        raise HTTPException(404, "No cover for what's playing")
    data, kind = art
    return Response(data, media_type=kind, headers={"Cache-Control": "no-store"})


@router.post("/media/control")
async def media_control(body: ControlIn, request: Request):
    """Play, pause, toggle, next, previous, or seek (`position_ms`) in the app shown."""
    source = request.app.state.media_source_factory()
    if source is None:
        raise HTTPException(503, "BB4 can't reach Windows' media controls here")
    if body.action == "seek" and body.position_ms is None:
        raise HTTPException(422, "seek needs position_ms")
    return {"ok": await source.control(body.action, body.position_ms)}
