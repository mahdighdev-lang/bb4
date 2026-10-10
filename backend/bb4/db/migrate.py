"""Minimal forward-only SQL migration runner.

Migrations are files named NNNN_description.sql in the migrations directory,
numbered contiguously from 0001. The applied version is stored in SQLite's
PRAGMA user_version. Each migration runs in its own transaction: it either
applies completely (and bumps the version) or not at all.
"""

import re
import sqlite3
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
_NAME_RE = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


class MigrationError(Exception):
    pass


def discover(directory: Path = MIGRATIONS_DIR) -> list[tuple[int, Path]]:
    """Return [(version, path)] sorted by version; validate numbering."""
    found: list[tuple[int, Path]] = []
    for path in directory.glob("*.sql"):
        match = _NAME_RE.match(path.name)
        if not match:
            raise MigrationError(f"Invalid migration filename: {path.name}")
        found.append((int(match.group(1)), path))
    found.sort()
    for expected, (version, path) in enumerate(found, start=1):
        if version != expected:
            raise MigrationError(
                f"Migration numbering must be contiguous from 0001; "
                f"expected {expected:04d}, found {path.name}"
            )
    return found


def current_version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def migrate(conn: sqlite3.Connection, directory: Path = MIGRATIONS_DIR) -> int:
    """Apply all pending migrations. Returns the resulting schema version."""
    migrations = discover(directory)
    latest = len(migrations)
    version = current_version(conn)
    if version > latest:
        raise MigrationError(
            f"Database schema version {version} is newer than this code "
            f"supports ({latest}). Refusing to touch it."
        )
    for number, path in migrations[version:]:
        sql = path.read_text(encoding="utf-8")
        try:
            # executescript commits any open transaction first, then runs the
            # whole script, so BEGIN/COMMIT inside it gives per-file atomicity.
            conn.executescript(
                f"BEGIN;\n{sql}\nPRAGMA user_version = {number};\nCOMMIT;"
            )
        except Exception as exc:
            if conn.in_transaction:
                conn.rollback()
            raise MigrationError(f"Migration {path.name} failed: {exc}") from exc
    return current_version(conn)
