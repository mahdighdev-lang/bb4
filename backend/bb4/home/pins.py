"""Texts pinned on the island's Clipboard page. Unlike the clipboard history (memory only), pins
are yours to keep: they stay until you unpin them, also after a restart."""

import sqlite3

from bb4.repositories._common import now
from bb4.repositories.errors import NotFoundError, ValidationError

MAX_PINS = 50
MAX_CHARS = 10_000


def list_all(conn: sqlite3.Connection) -> list[dict]:
    """Newest first."""
    rows = conn.execute("SELECT id, text, created_at FROM island_pins ORDER BY created_at DESC, id DESC").fetchall()
    return [dict(r) for r in rows]


def add(conn: sqlite3.Connection, text: str) -> dict:
    """Pins a text; pinning one that is already pinned returns that pin."""
    if not text or not text.strip():
        raise ValidationError("Nothing to pin")
    if len(text) > MAX_CHARS:
        raise ValidationError(f"A pin can be at most {MAX_CHARS} characters")
    existing = conn.execute("SELECT id, text, created_at FROM island_pins WHERE text = ?", (text,)).fetchone()
    if existing:
        return dict(existing)
    if conn.execute("SELECT COUNT(*) FROM island_pins").fetchone()[0] >= MAX_PINS:
        raise ValidationError(f"You can keep up to {MAX_PINS} pins; unpin one first")
    with conn:
        cur = conn.execute("INSERT INTO island_pins (text, created_at) VALUES (?, ?)", (text, now()))
    return dict(conn.execute("SELECT id, text, created_at FROM island_pins WHERE id = ?", (cur.lastrowid,)).fetchone())


def remove(conn: sqlite3.Connection, pin_id: int) -> None:
    with conn:
        if conn.execute("DELETE FROM island_pins WHERE id = ?", (pin_id,)).rowcount == 0:
            raise NotFoundError(f"Pin {pin_id} not found")
