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


def _require_project(conn: sqlite3.Connection, project_id: int | None) -> None:
    if project_id is None:
        return
    if conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone() is None:
        raise NotFoundError(f"Project {project_id} not found")


def create(conn: sqlite3.Connection, title: str = "New chat", project_id: int | None = None) -> dict:
    title = _title_from(require_text(title, "title"))
    _require_project(conn, project_id)
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO conversations (title, project_id, created_at, updated_at) "
            "VALUES (?, ?, ?, ?)",
            (title, project_id, ts, ts),
        )
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, conversation_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
    return dict(row) if row else None


def list_all(conn: sqlite3.Connection, scope: int | str = "all") -> list[dict]:
    """scope: "all", "general" (no project), or a project id."""
    sql = "SELECT * FROM conversations"
    params: tuple = ()
    if scope == "general":
        sql += " WHERE project_id IS NULL"
    elif isinstance(scope, int):
        sql += " WHERE project_id = ?"
        params = (scope,)
    sql += " ORDER BY updated_at DESC, id DESC"
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def set_project(conn: sqlite3.Connection, conversation_id: int, project_id: int | None) -> dict:
    """Move a chat into a project, or back to General (None)."""
    if get(conn, conversation_id) is None:
        raise NotFoundError(f"Chat {conversation_id} not found")
    _require_project(conn, project_id)
    with conn:
        conn.execute(
            "UPDATE conversations SET project_id = ? WHERE id = ?", (project_id, conversation_id)
        )
    return get(conn, conversation_id)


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


def related_messages(
    conn: sqlite3.Connection,
    project_id: int,
    exclude_chat_id: int,
    keywords: list[str],
    limit: int = 3,
) -> list[dict]:
    """Earlier messages from OTHER chats in the same project that mention the
    keywords. Strictly confined to that project's conversations."""
    if not keywords:
        return []
    match = " OR ".join(f'"{k}"*' for k in keywords)
    rows = conn.execute(
        "SELECT m.id AS message_id, m.role, m.content, c.id AS conversation_id, "
        "       c.title AS chat_title "
        "FROM message_index "
        "JOIN messages m ON m.id = message_index.rowid "
        "JOIN conversations c ON c.id = m.conversation_id "
        "WHERE message_index MATCH ? AND c.project_id = ? AND c.id != ? "
        "ORDER BY bm25(message_index) LIMIT ?",
        (match, project_id, exclude_chat_id, limit),
    ).fetchall()
    return [dict(r) for r in rows]


def _message(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["meta"] = json.loads(d["meta"]) if d["meta"] else None
    return d
