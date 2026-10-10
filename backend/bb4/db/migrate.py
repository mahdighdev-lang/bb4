"""Minimal forward-only SQL migration runner.

Migrations are files named NNNN_description.sql in the migrations directory,
numbered contiguously from 0001. The applied version is stored in SQLite's
PRAGMA user_version. Each migration runs in its own transaction: it either
applies completely (and bumps the version) or not at all.
"""

import re
import sqlite3
from datetime import datetime, timezone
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


def _backup(conn: sqlite3.Connection, backup_dir: Path, version: int) -> Path:
    """Consistent snapshot via SQLite's online backup API (safe under WAL)."""
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")  # never collides
    target = backup_dir / f"bb4-v{version}-{stamp}.db"
    dest = sqlite3.connect(target)
    try:
        conn.backup(dest)
    finally:
        dest.close()
    return target


def prune_backups(backup_dir: Path, keep: int) -> list[Path]:
    """Delete all but the newest `keep` snapshots (only files we created)."""
    snapshots = sorted(
        (p for p in backup_dir.glob("bb4-v*-*.db") if p.is_file()),
        key=lambda p: (p.stat().st_mtime_ns, p.name),
        reverse=True,
    )
    removed = snapshots[keep:]
    for path in removed:
        path.unlink()
    return removed


def migrate(
    conn: sqlite3.Connection,
    directory: Path = MIGRATIONS_DIR,
    backup_dir: Path | None = None,
    keep_backups: int = 10,
) -> int:
    """Apply all pending migrations. Returns the resulting schema version.

    If backup_dir is given and an existing (non-empty) database is about to be
    upgraded, a snapshot is written there first, and older snapshots beyond the
    newest `keep_backups` are pruned.
    """
    migrations = discover(directory)
    latest = len(migrations)
    version = current_version(conn)
    if version > latest:
        raise MigrationError(
            f"Database schema version {version} is newer than this code "
            f"supports ({latest}). Refusing to touch it."
        )
    if backup_dir is not None and 0 < version < latest:
        _backup(conn, Path(backup_dir), version)
        prune_backups(Path(backup_dir), max(keep_backups, 1))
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
