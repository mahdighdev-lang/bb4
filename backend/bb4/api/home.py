"""The island's Home page: weather, your next events, Wi-Fi and Bluetooth. Weather and calendar
are off until you set a city or a calendar address; answers are kept for 15 minutes."""

import dataclasses
import sqlite3
import time
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from bb4.api.deps import get_db
from bb4.home import note, pins, system
from bb4.home.calendar import CalendarError, now_utc, upcoming
from bb4.home.weather import WeatherError
from bb4.repositories import settings

router = APIRouter(tags=["home"])

KEEP_SECONDS = 15 * 60


class HomeSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    weather_city: str | None = Field(default=None, max_length=80)     # "" turns weather off
    calendar_url: str | None = Field(default=None, max_length=2000)   # "" turns the calendar off


def _cached(request: Request, key: tuple, make):
    """`make()`'s answer, kept for KEEP_SECONDS per key (errors are not kept)."""
    store = request.app.state.home_cache
    hit = store.get(key)
    if hit and time.monotonic() - hit[0] < KEEP_SECONDS:
        return hit[1]
    value = make()
    store[key] = (time.monotonic(), value)
    return value


def _settings(db: sqlite3.Connection) -> dict:
    url = settings.get(db, "calendar_url") or ""
    return {
        "weather_city": settings.get(db, "weather_city") or "",
        "calendar_set": bool(url),
        "calendar_host": urlsplit(url.replace("webcal://", "https://", 1)).hostname if url else None,
    }


@router.get("/home/settings")
def home_settings(db: sqlite3.Connection = Depends(get_db)):
    """The weather city, and whether a calendar is set (its address is never sent back)."""
    return _settings(db)


@router.put("/home/settings")
def set_home_settings(body: HomeSettingsIn, request: Request, db: sqlite3.Connection = Depends(get_db)):
    if body.weather_city is not None:
        settings.set_value(db, "weather_city", body.weather_city)
    if body.calendar_url is not None:
        settings.set_value(db, "calendar_url", body.calendar_url)
    request.app.state.home_cache.clear()
    return _settings(db)


@router.get("/home/weather")
def home_weather(request: Request, db: sqlite3.Connection = Depends(get_db)):
    """`enabled` false: no city set, nothing was sent."""
    city = settings.get(db, "weather_city") or ""
    if not city:
        return {"enabled": False, "weather": None}
    client = request.app.state.weather_client
    try:
        weather = _cached(request, ("weather", city.lower()), lambda: client.now(client.find(city)))
    except WeatherError as exc:
        return {"enabled": True, "weather": None, "error": str(exc)}
    return {"enabled": True, "weather": dataclasses.asdict(weather)}


@router.get("/home/calendar")
def home_calendar(request: Request, db: sqlite3.Connection = Depends(get_db)):
    """Your next three events this week. `enabled` false: no calendar set."""
    url = settings.get(db, "calendar_url") or ""
    if not url:
        return {"enabled": False, "events": []}
    client = request.app.state.calendar_client
    try:
        ics = _cached(request, ("calendar", url), lambda: client.fetch(url))
        events = upcoming(ics, now_utc())
    except CalendarError as exc:
        return {"enabled": True, "events": [], "error": str(exc)}
    return {"enabled": True, "events": [dataclasses.asdict(e) for e in events]}


class NoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: str = Field(max_length=20_000)  # "" deletes the note


@router.get("/home/note")
def island_note(db: sqlite3.Connection = Depends(get_db)):
    """The island's quick note (a note in the "Inbox" project)."""
    return note.read(db)


@router.put("/home/note")
def save_island_note(body: NoteIn, db: sqlite3.Connection = Depends(get_db)):
    return note.save(db, body.body)


class PinIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=pins.MAX_CHARS)


@router.get("/home/pins")
def clipboard_pins(db: sqlite3.Connection = Depends(get_db)):
    """Texts pinned on the island's Clipboard page, newest first. Kept until unpinned."""
    return pins.list_all(db)


@router.post("/home/pins", status_code=201)
def pin_text(body: PinIn, db: sqlite3.Connection = Depends(get_db)):
    return pins.add(db, body.text)


@router.delete("/home/pins/{pin_id}", status_code=204)
def unpin(pin_id: int, db: sqlite3.Connection = Depends(get_db)):
    pins.remove(db, pin_id)


@router.get("/home/system")
async def home_system():
    """Wi-Fi (`null` without an adapter), whether Bluetooth is on (`null` if unknown), and the
    battery where BB4 reads it itself (a Mac, from pmset; `null` elsewhere: the island then asks
    the browser engine)."""
    wifi = await run_in_threadpool(system.wifi)
    battery = await run_in_threadpool(system.battery)
    return {
        "wifi": dataclasses.asdict(wifi) if wifi else None,
        "bluetooth": await system.bluetooth_on(),
        "battery": dataclasses.asdict(battery) if battery else None,
    }
