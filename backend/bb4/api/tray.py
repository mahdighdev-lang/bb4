"""The island's Tray (bb4.tray): turning the phone listener on and off, the files received from
the phone, and the files offered to it. This API itself stays on 127.0.0.1 like the rest of BB4."""

import os
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from bb4.tray import TrayService

router = APIRouter(tags=["tray"])


def downloads_folder() -> Path:
    """Downloads\\BB4, or BB4_TRAY_DIR."""
    override = os.environ.get("BB4_TRAY_DIR")
    return Path(override) if override else Path.home() / "Downloads" / "BB4"


def _tray(request: Request) -> TrayService:
    tray = getattr(request.app.state, "tray", None)
    if tray is None:
        tray = request.app.state.tray = TrayService(downloads_folder())
    return tray


class OfferIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=3, max_length=1000)  # a file you picked in the island's dialog


@router.get("/tray")
def tray_state(request: Request):
    return _tray(request).state()


@router.post("/tray/phone")
async def phone_on(request: Request):
    """Starts the phone listener (or keeps it going): its address and QR code come back."""
    return await run_in_threadpool(_tray(request).start)


@router.delete("/tray/phone")
async def phone_off(request: Request):
    tray = _tray(request)
    if tray.uploading:  # a file is on its way: it stops by itself once idle
        return tray.state()
    return await run_in_threadpool(tray.stop)


@router.post("/tray/offer")
def offer(body: OfferIn, request: Request):
    """Offers a file on this PC to the phone (it shows on the phone's page to save)."""
    try:
        _tray(request).offer(body.path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="That file isn't there.") from exc
    return _tray(request).state()


@router.delete("/tray/offer/{offer_id}")
def withdraw(offer_id: str, request: Request):
    _tray(request).withdraw(offer_id)
    return _tray(request).state()
