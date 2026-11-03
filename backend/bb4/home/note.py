"""The island's quick note: one ordinary BB4 note in an "Inbox" project, so it shows up in search
and chat like any other. Its id is remembered in the settings; clearing the note deletes it."""

import sqlite3

from bb4.repositories import notes, projects, settings

INBOX = "Inbox"


def _note(conn: sqlite3.Connection) -> dict | None:
    note_id = settings.get(conn, "island_note_id")
    return notes.get(conn, int(note_id)) if note_id and note_id.isdigit() else None


def _inbox(conn: sqlite3.Connection) -> int:
    for p in projects.list_all(conn):
        if p["name"].strip().lower() == INBOX.lower():
            return p["id"]
    return projects.create(conn, INBOX, "Quick notes from the island.")["id"]


def read(conn: sqlite3.Connection) -> dict:
    note = _note(conn)
    return {"body": note["body"] if note else "", "project_id": note["project_id"] if note else None,
            "updated_at": note["updated_at"] if note else None}


def save(conn: sqlite3.Connection, body: str) -> dict:
    note = _note(conn)
    if not body.strip():
        if note:
            notes.delete(conn, note["id"])
        settings.set_value(conn, "island_note_id", "")
        return read(conn)
    if note:
        notes.update(conn, note["id"], body)
    else:
        created = notes.add(conn, _inbox(conn), body)
        settings.set_value(conn, "island_note_id", str(created["id"]))
    return read(conn)
