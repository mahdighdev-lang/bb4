"""SQLite connection factory."""

import sqlite3
from pathlib import Path


def connect(path: str | Path, check_same_thread: bool = True) -> sqlite3.Connection:
    """Open a connection with BB4's required settings.

    Pass ":memory:" for an in-memory database (used by tests).
    check_same_thread=False is for the API, where one request's connection is
    created and used on different pool threads but never concurrently.
    """
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=check_same_thread)
    conn.row_factory = sqlite3.Row
    # Off by default in SQLite; required for ON DELETE CASCADE and integrity.
    conn.execute("PRAGMA foreign_keys = ON")
    # Wait (rather than fail immediately) if another connection holds the lock.
    conn.execute("PRAGMA busy_timeout = 5000")
    if str(path) != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
        # Safe with WAL: durable across app crashes, faster commits.
        conn.execute("PRAGMA synchronous = NORMAL")
    return conn
