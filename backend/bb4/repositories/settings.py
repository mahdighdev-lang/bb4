"""User settings. Only whitelisted keys; never store secrets here."""

import re
import sqlite3

from bb4.repositories._common import now
from bb4.repositories.errors import ValidationError

_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$")

_VOICE_RE = re.compile(r"^[a-z0-9]+:[A-Za-z0-9_.-]{1,60}$")


def _validate_voice(value: str) -> str:
    value = (value or "").strip()
    if not _VOICE_RE.match(value):
        raise ValidationError("voice must look like 'engine:name'")
    return value


# key -> validator returning the normalised value
_KEYS = {
    "llm_model": lambda v: _validate_model(v),
    "tts_voice": lambda v: _validate_voice(v),
    # "off", or a model name: the coding model for programming questions.
    "code_model": lambda v: "off" if (v or "").strip().lower() in ("", "off")
    else _validate_model(v),
    # "on" / "off": look up song lyrics for the island (sends the song's name to lrclib.net).
    "lyrics": lambda v: _validate_switch(v),
    # The island's weather: a city name ("" = off). Sent to open-meteo.com to find it.
    "weather_city": lambda v: _validate_city(v),
    # The island's next events: a calendar's private iCal address ("" = off). Like the rest of
    # your data it stays in this local database; the API never sends it back out.
    "calendar_url": lambda v: _validate_calendar_url(v),
    # The id of the island's quick note (bb4.home.note); "" = none yet.
    "island_note_id": lambda v: _validate_id(v),
    # The island's Agents tab (bb4.agents): the order BB4 tries them in, e.g. "claude,codex,antigravity".
    "agents_order": lambda v: _validate_agents_order(v),
    # Agents you marked as out of use: "codex:1793790000000,antigravity:..." (id:until, ms since 1970).
    "agents_limited": lambda v: _validate_agents_limited(v),
}

AGENT_IDS = ("claude", "codex", "antigravity")


def _validate_agents_order(value: str) -> str:
    ids = [p.strip() for p in (value or "").split(",") if p.strip()]
    if sorted(ids) != sorted(AGENT_IDS):
        raise ValidationError("order must list claude, codex and antigravity once each")
    return ",".join(ids)


def _validate_agents_limited(value: str) -> str:
    out = []
    for part in (value or "").split(","):
        if not part.strip():
            continue
        name, _, until = part.strip().partition(":")
        if name not in AGENT_IDS or not until.isdigit():
            raise ValidationError("limited must look like 'codex:1793790000000'")
        out.append(f"{name}:{int(until)}")
    return ",".join(out)


def _validate_id(value: str) -> str:
    value = (value or "").strip()
    if value and not value.isdigit():
        raise ValidationError("must be a number")
    return value


def _validate_city(value: str) -> str:
    value = re.sub(r"\s+", " ", value or "").strip()
    if len(value) > 80 or re.search(r"[<>{}\[\]\\/@#$%^*=|~`\"]", value):
        raise ValidationError("city must be a place name, up to 80 characters")
    return value


def _validate_calendar_url(value: str) -> str:
    value = (value or "").strip()
    if value and (len(value) > 2000 or not re.match(r"^(https|webcal)://[^\s]+$", value, re.IGNORECASE)):
        raise ValidationError("calendar address must start with https:// or webcal://")
    return value


def _validate_switch(value: str) -> str:
    value = (value or "").strip().lower()
    if value not in ("on", "off"):
        raise ValidationError("must be 'on' or 'off'")
    return value


def _validate_model(value: str) -> str:
    value = (value or "").strip()
    if not _MODEL_RE.match(value):
        raise ValidationError("model must look like 'name' or 'name:tag' (letters, digits, . _ : / -)")
    return value


def get(conn: sqlite3.Connection, key: str, default: str | None = None) -> str | None:
    row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_value(conn: sqlite3.Connection, key: str, value: str) -> str:
    if key not in _KEYS:
        raise ValidationError(f"Unknown setting: {key}")
    clean = _KEYS[key](value)
    with conn:
        conn.execute(
            "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            (key, clean, now()),
        )
    return clean
