"""Chat conversations and messages (local only)."""

import json
import sqlite3

from bb4.repositories._common import now, require_text
from bb4.repositories.errors import NotFoundError

MAX_MESSAGE_CHARS = 4_000
_TITLE_CHARS = 60


def _title_from(text: str) -> str:
    one_line = " ".join(text.split())
    return one_line if len(one_line) <= _TITLE_CHARS else one_line[: _TITLE_CHARS - 1] + "…"


def create(conn: sqlite3.Connection, title: str = "New chat") -> dict:
    title = _title_from(require_text(title, "title"))
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)",
            (title, ts, ts),
        )
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, conversation_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
    return dict(row) if row else None


def list_all(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute("SELECT * FROM conversations ORDER BY updated_at DESC, id DESC")
    return [dict(r) for r in rows.fetchall()]


def delete(conn: sqlite3.Connection, conversation_id: int) -> bool:
    with conn:
        cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
    return cur.rowcount > 0


def add_message(
    conn: sqlite3.Connection, conversation_id: int, role: str, content: str,
    meta: dict | None = None,
) -> dict:
    if get(conn, conversation_id) is None:
        raise NotFoundError(f"Chat {conversation_id} not found")
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO messages (conversation_id, role, content, meta, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (conversation_id, role, content, json.dumps(meta) if meta is not None else None, ts),
        )
        conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (ts, conversation_id))
    return _message(conn.execute("SELECT * FROM messages WHERE id = ?", (cur.lastrowid,)).fetchone())


def rename_if_default(conn: sqlite3.Connection, conversation_id: int, first_message: str) -> None:
    """First user message names a still-untitled chat."""
    with conn:
        conn.execute(
            "UPDATE conversations SET title = ? WHERE id = ? AND title = 'New chat'",
            (_title_from(first_message), conversation_id),
        )


def list_messages(conn: sqlite3.Connection, conversation_id: int) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id", (conversation_id,)
    ).fetchall()
    return [_message(r) for r in rows]


def _message(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["meta"] = json.loads(d["meta"]) if d["meta"] else None
    return d
