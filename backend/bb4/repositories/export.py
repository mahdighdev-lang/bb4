"""Portable snapshot of a project and everything under it, and its inverse."""

import sqlite3

from bb4.repositories import actions, notes, projects
from bb4.repositories._common import check_length, now, require_text
from bb4.repositories.errors import NotFoundError, ValidationError


def export_project(conn: sqlite3.Connection, project_id: int) -> dict:
    project = projects.get(conn, project_id)
    if project is None:
        raise NotFoundError(f"Project {project_id} not found")
    return {
        "project": project,
        "notes": notes.list_for_project(conn, project_id),
        "next_actions": actions.list_for_project(conn, project_id),
    }


def import_project(conn: sqlite3.Connection, data: dict) -> dict:
    """Recreate a project from an export_project() snapshot.

    Always creates a NEW project (new ids); never overwrites existing data.
    Original timestamps, status and done-state are preserved. All-or-nothing.
    """
    if not isinstance(data, dict) or not isinstance(data.get("project"), dict):
        raise ValidationError("Not a BB4 project snapshot")
    src = data["project"]
    name = require_text(src.get("name"), "name")
    description = src.get("description") or ""
    check_length(description, "description")
    status = src.get("status", "active")
    if status not in projects.STATUSES:
        raise ValidationError(f"Invalid status in snapshot: {status!r}")
    fallback = now()
    created = src.get("created_at") or fallback
    updated = src.get("updated_at") or created

    note_rows = []
    for n in data.get("notes") or []:
        body = require_text(n.get("body"), "body")
        note_rows.append((body, n.get("created_at") or created, n.get("updated_at") or created))
    action_rows = []
    for a in data.get("next_actions") or []:
        title = require_text(a.get("title"), "title")
        done = bool(a.get("done"))
        action_rows.append(
            (
                title,
                int(done),
                (a.get("completed_at") or updated) if done else None,
                a.get("created_at") or created,
                a.get("updated_at") or created,
            )
        )

    with conn:  # one transaction: all rows or none
        pid = conn.execute(
            "INSERT INTO projects (name, description, status, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (name, description, status, created, updated),
        ).lastrowid
        conn.executemany(
            "INSERT INTO notes (project_id, body, created_at, updated_at) VALUES (?, ?, ?, ?)",
            [(pid, *row) for row in note_rows],
        )
        conn.executemany(
            "INSERT INTO next_actions "
            "(project_id, title, done, completed_at, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            [(pid, *row) for row in action_rows],
        )
    return projects.get(conn, pid)
