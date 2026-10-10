import sqlite3

from bb4.repositories._common import check_length, now, require_text
from bb4.repositories.errors import NotFoundError, ValidationError

STATUSES = ("active", "paused", "completed", "archived")
_UPDATABLE = ("name", "description", "status")


def _check_status(status: str) -> str:
    if status not in STATUSES:
        raise ValidationError(f"status must be one of {', '.join(STATUSES)}")
    return status


def create(
    conn: sqlite3.Connection, name: str, description: str = "", status: str = "active"
) -> dict:
    name = require_text(name, "name")
    check_length(description, "description")
    _check_status(status)
    ts = now()
    with conn:
        cur = conn.execute(
            "INSERT INTO projects (name, description, status, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (name, description, status, ts, ts),
        )
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, project_id: int) -> dict | None:
    row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    return dict(row) if row else None


def list_all(conn: sqlite3.Connection, status: str | None = None) -> list[dict]:
    """Most recently active first."""
    if status is None:
        rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC, id DESC")
    else:
        _check_status(status)
        rows = conn.execute(
            "SELECT * FROM projects WHERE status = ? ORDER BY updated_at DESC, id DESC",
            (status,),
        )
    return [dict(r) for r in rows.fetchall()]


def update(conn: sqlite3.Connection, project_id: int, **fields) -> dict:
    """Update name/description/status. Unknown fields are rejected."""
    unknown = set(fields) - set(_UPDATABLE)
    if unknown:
        raise ValidationError(f"Cannot update: {', '.join(sorted(unknown))}")
    if "name" in fields:
        fields["name"] = require_text(fields["name"], "name")
    if "description" in fields:
        check_length(fields["description"], "description")
    if "status" in fields:
        _check_status(fields["status"])
    if get(conn, project_id) is None:
        raise NotFoundError(f"Project {project_id} not found")
    if fields:
        assignments = ", ".join(f"{k} = ?" for k in fields)  # keys are whitelisted above
        with conn:
            conn.execute(
                f"UPDATE projects SET {assignments}, updated_at = ? WHERE id = ?",
                (*fields.values(), now(), project_id),
            )
    return get(conn, project_id)


def delete(conn: sqlite3.Connection, project_id: int) -> bool:
    """Delete a project and, by cascade, its notes and next actions.

    Returns False if it did not exist. Callers must obtain user confirmation.
    """
    with conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    return cur.rowcount > 0
