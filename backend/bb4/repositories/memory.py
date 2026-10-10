"""Project memory: a short, user-readable note every chat in a project can see."""

import sqlite3

from bb4.repositories._common import now
from bb4.repositories.errors import NotFoundError, ValidationError

MAX_MEMORY_CHARS = 2_000


def _require_project(conn: sqlite3.Connection, project_id: int) -> None:
    if conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone() is None:
        raise NotFoundError(f"Project {project_id} not found")


def get(conn: sqlite3.Connection, project_id: int) -> dict:
    """Always returns a dict (empty content if nothing is saved)."""
    _require_project(conn, project_id)
    row = conn.execute(
        "SELECT project_id, content, updated_at FROM project_memory WHERE project_id = ?",
        (project_id,),
    ).fetchone()
    if row:
        return dict(row)
    return {"project_id": project_id, "content": "", "updated_at": None}


def set_content(conn: sqlite3.Connection, project_id: int, content: str) -> dict:
    _require_project(conn, project_id)
    content = (content or "").strip()
    if len(content) > MAX_MEMORY_CHARS:
        raise ValidationError(f"Memory must be at most {MAX_MEMORY_CHARS} characters")
    with conn:
        if content:
            conn.execute(
                "INSERT INTO project_memory (project_id, content, updated_at) VALUES (?, ?, ?) "
                "ON CONFLICT(project_id) DO UPDATE SET content = excluded.content, "
                "updated_at = excluded.updated_at",
                (project_id, content, now()),
            )
        else:
            conn.execute("DELETE FROM project_memory WHERE project_id = ?", (project_id,))
    return get(conn, project_id)


def append(conn: sqlite3.Connection, project_id: int, text: str) -> dict:
    """Add one remembered line (user clicked 'Remember this')."""
    text = " ".join((text or "").split())
    if not text:
        raise ValidationError("Nothing to remember")
    if len(text) > 500:
        text = text[:499] + "…"
    current = get(conn, project_id)["content"]
    combined = f"{current}\n- {text}" if current else f"- {text}"
    if len(combined) > MAX_MEMORY_CHARS:
        raise ValidationError(
            "Project memory is full. Edit or clear it, then try again."
        )
    return set_content(conn, project_id, combined)
