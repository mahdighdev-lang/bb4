"""Granted folders: the explicit list of places BB4 may read from."""

import sqlite3
from pathlib import Path

from bb4.files.policy import is_within
from bb4.repositories._common import now
from bb4.repositories.errors import ConflictError, NotFoundError

_SELECT = (
    "SELECT g.*, (SELECT count(*) FROM indexed_files f WHERE f.folder_id = g.id) "
    "AS file_count FROM granted_folders g"
)


def grant(conn: sqlite3.Connection, path: Path, project_id: int | None = None) -> dict:
    """Record a grant. `path` must already be validated (policy.validate_grant_path)."""
    for existing in conn.execute("SELECT path FROM granted_folders"):
        if is_within(path, existing["path"]) or is_within(existing["path"], path):
            raise ConflictError(
                f"Overlaps with an already granted folder: {existing['path']}"
            )
    _require_project(conn, project_id)
    with conn:
        cur = conn.execute(
            "INSERT INTO granted_folders (path, project_id, created_at) VALUES (?, ?, ?)",
            (str(path), project_id, now()),
        )
    return get(conn, cur.lastrowid)


def get(conn: sqlite3.Connection, folder_id: int) -> dict | None:
    row = conn.execute(f"{_SELECT} WHERE g.id = ?", (folder_id,)).fetchone()
    return dict(row) if row else None


def list_all(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(f"{_SELECT} ORDER BY g.path COLLATE NOCASE").fetchall()
    return [dict(r) for r in rows]


def set_project(conn: sqlite3.Connection, folder_id: int, project_id: int | None) -> dict:
    if get(conn, folder_id) is None:
        raise NotFoundError(f"Folder {folder_id} not found")
    _require_project(conn, project_id)
    with conn:
        conn.execute(
            "UPDATE granted_folders SET project_id = ? WHERE id = ?", (project_id, folder_id)
        )
    return get(conn, folder_id)


def revoke(conn: sqlite3.Connection, folder_id: int) -> bool:
    """Withdraw access and drop its index. Never touches the files themselves."""
    with conn:
        cur = conn.execute("DELETE FROM granted_folders WHERE id = ?", (folder_id,))
    return cur.rowcount > 0


def mark_scanned(conn: sqlite3.Connection, folder_id: int) -> None:
    with conn:
        conn.execute(
            "UPDATE granted_folders SET last_scanned_at = ? WHERE id = ?", (now(), folder_id)
        )


def _require_project(conn: sqlite3.Connection, project_id: int | None) -> None:
    if project_id is None:
        return
    if conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone() is None:
        raise NotFoundError(f"Project {project_id} not found")
