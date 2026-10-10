"""User settings. Only whitelisted keys; never store secrets here."""

import re
import sqlite3

from bb4.repositories._common import now
from bb4.repositories.errors import ValidationError

_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$")

# key -> validator returning the normalised value
_KEYS = {
    "llm_model": lambda v: _validate_model(v),
}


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
