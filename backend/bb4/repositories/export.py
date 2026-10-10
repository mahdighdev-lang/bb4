"""Portable snapshot of a project and everything under it."""

import sqlite3

from bb4.repositories import actions, notes, projects
from bb4.repositories.errors import NotFoundError


def export_project(conn: sqlite3.Connection, project_id: int) -> dict:
    project = projects.get(conn, project_id)
    if project is None:
        raise NotFoundError(f"Project {project_id} not found")
    return {
        "project": project,
        "notes": notes.list_for_project(conn, project_id),
        "next_actions": actions.list_for_project(conn, project_id),
    }
