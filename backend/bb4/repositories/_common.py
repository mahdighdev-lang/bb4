import sqlite3
from datetime import datetime, timezone

from bb4.repositories.errors import NotFoundError, ValidationError


def now() -> str:
    """UTC ISO-8601 timestamp with millisecond precision."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


MAX_LENGTHS = {"name": 200, "title": 500, "body": 20_000, "description": 5_000}


def require_text(value: str, field: str) -> str:
    """Strip; reject blank or oversized text."""
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(f"{field} must not be blank")
    value = value.strip()
    check_length(value, field)
    return value


def check_length(value: str, field: str) -> None:
    limit = MAX_LENGTHS.get(field)
    if limit is not None and len(value) > limit:
        raise ValidationError(f"{field} must be at most {limit} characters")


def require_project(conn: sqlite3.Connection, project_id: int) -> None:
    row = conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        raise NotFoundError(f"Project {project_id} not found")


def touch_project(conn: sqlite3.Connection, project_id: int, ts: str) -> None:
    """Record activity on a project so 'recently worked on' ordering works."""
    conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (ts, project_id))
