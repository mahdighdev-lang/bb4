import sqlite3

from bb4.repositories._common import now, require_project, require_text, touch_project
from bb4.repositories.errors import NotFoundError


def add(conn: sqlite3.Connection, project_id: int, body: str) -> dict:
    body = require_text(body, "body")
    require_project(conn, project_id)
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO notes (project_id, body, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (project_id, body, ts, ts),
        )
        touch_project(conn, project_id, ts)
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, note_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
    return dict(row) if row else None


def list_for_project(conn: sqlite3.Connection, project_id: int) -> list[dict]:
    """Newest first."""
    rows = conn.execute(
        "SELECT * FROM notes WHERE project_id = ? ORDER BY created_at DESC, id DESC",
        (project_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def update(conn: sqlite3.Connection, note_id: int, body: str) -> dict:
    body = require_text(body, "body")
    note = get(conn, note_id)
    if note is None:
        raise NotFoundError(f"Note {note_id} not found")
    ts = now()
    with conn:
        conn.execute(
            "UPDATE notes SET body = ?, updated_at = ? WHERE id = ?", (body, ts, note_id)
        )
        touch_project(conn, note["project_id"], ts)
    return get(conn, note_id)


def delete(conn: sqlite3.Connection, note_id: int) -> bool:
    note = get(conn, note_id)
    if note is None:
        return False
    with conn:
        conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        touch_project(conn, note["project_id"], now())
    return True
