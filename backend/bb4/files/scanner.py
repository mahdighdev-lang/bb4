"""Read-only, incremental indexer for one granted folder.

Guarantees:
  * never writes to, renames or deletes anything inside the folder;
  * never follows symlinks/junctions, so it cannot leave the granted tree;
  * only opens allow-listed text extensions that don't look like secrets;
  * if the folder is unreachable, or the scan is cut short by a cap, existing
    index entries are kept (a flaky drive must not wipe the index).
"""

import os
import sqlite3
import threading
import time
from pathlib import Path

from bb4.files import policy
from bb4.repositories import folders
from bb4.repositories._common import now
from bb4.repositories.errors import ConflictError, NotFoundError

DEFAULT_MAX_FILES = 20_000
DEFAULT_MAX_SECONDS = 60.0
_BATCH = 200
_MAX_REPORTED_ERRORS = 10

_active: set[int] = set()
_active_lock = threading.Lock()


def _is_link(entry: os.DirEntry) -> bool:
    return entry.is_symlink() or os.path.isjunction(entry.path)


def _read_text(path: str) -> str | None:
    """File text, or None if it looks binary."""
    with open(path, "rb") as fh:
        data = fh.read(policy.MAX_FILE_BYTES + 1)
    if b"\x00" in data[:8192]:
        return None
    text = data.decode("utf-8", errors="replace")
    return text.lstrip("﻿")[: policy.MAX_CONTENT_CHARS]


def scan_folder(
    conn: sqlite3.Connection,
    folder_id: int,
    *,
    exclude_dirs: tuple[Path, ...] = (),
    max_files: int = DEFAULT_MAX_FILES,
    max_seconds: float = DEFAULT_MAX_SECONDS,
) -> dict:
    folder = folders.get(conn, folder_id)
    if folder is None:
        raise NotFoundError(f"Folder {folder_id} not found")
    with _active_lock:
        if folder_id in _active:
            raise ConflictError("This folder is already being scanned")
        _active.add(folder_id)
    try:
        return _scan(conn, folder, exclude_dirs, max_files, max_seconds)
    finally:
        with _active_lock:
            _active.discard(folder_id)


def _scan(conn, folder, exclude_dirs, max_files, max_seconds) -> dict:
    root = Path(folder["path"])
    if not root.is_dir():
        raise ConflictError(
            "The folder is not accessible right now (moved, deleted or drive "
            "disconnected). The existing index was left unchanged."
        )
    excluded = {os.path.normcase(str(p)) for p in exclude_dirs}
    existing = {
        r["rel_path"]: r
        for r in conn.execute(
            "SELECT id, rel_path, size, mtime_ns FROM indexed_files WHERE folder_id = ?",
            (folder["id"],),
        )
    }
    report = {
        "added": 0, "updated": 0, "unchanged": 0, "removed": 0,
        "skipped_large": 0, "skipped_binary": 0, "skipped_links": 0,
        "skipped_secret": 0, "errors": [], "truncated": False,
    }
    seen: set[str] = set()
    deadline = time.monotonic() + max_seconds
    processed = 0
    pending = 0
    stack = [str(root)]

    def commit_batch():
        nonlocal pending
        if pending:
            conn.commit()
            pending = 0

    def note_error(path: str, exc: Exception):
        if len(report["errors"]) < _MAX_REPORTED_ERRORS:
            report["errors"].append(f"{path}: {exc.__class__.__name__}")

    while stack and not report["truncated"]:
        current = stack.pop()
        try:
            with os.scandir(current) as it:
                entries = sorted(it, key=lambda e: e.name.lower())
        except OSError as exc:
            note_error(current, exc)
            continue
        for entry in entries:
            if time.monotonic() > deadline or processed >= max_files:
                report["truncated"] = True
                break
            try:
                if _is_link(entry):
                    report["skipped_links"] += 1
                    continue
                if entry.is_dir(follow_symlinks=False):
                    if policy.should_skip_dir(entry.name):
                        continue
                    if os.path.normcase(entry.path) in excluded:
                        continue
                    stack.append(entry.path)
                    continue
                if not entry.is_file(follow_symlinks=False):
                    continue
                if policy.is_secret_name(entry.name):
                    report["skipped_secret"] += 1
                    continue
                if not policy.is_eligible_file(entry.name):
                    continue
                st = entry.stat(follow_symlinks=False)
                if st.st_size > policy.MAX_FILE_BYTES:
                    report["skipped_large"] += 1
                    continue
                processed += 1
                rel = Path(entry.path).relative_to(root).as_posix()
                old = existing.get(rel)
                if old and old["size"] == st.st_size and old["mtime_ns"] == st.st_mtime_ns:
                    seen.add(rel)
                    report["unchanged"] += 1
                    continue
                text = _read_text(entry.path)
                if text is None:
                    report["skipped_binary"] += 1
                    continue
                seen.add(rel)
                _upsert(conn, folder["id"], rel, st, text, old)
                report["updated" if old else "added"] += 1
                pending += 1
                if pending >= _BATCH:
                    commit_batch()
            except OSError as exc:
                # Unreadable now: keep any existing entry rather than dropping it.
                if entry.name and (rel := _safe_rel(entry.path, root)) in existing:
                    seen.add(rel)
                note_error(entry.path, exc)
    commit_batch()

    if not report["truncated"]:  # only trust "not seen" when the walk completed
        gone = [r["id"] for rel, r in existing.items() if rel not in seen]
        with conn:
            conn.executemany("DELETE FROM indexed_files WHERE id = ?", [(i,) for i in gone])
        report["removed"] = len(gone)
    folders.mark_scanned(conn, folder["id"])
    report["files_indexed"] = conn.execute(
        "SELECT count(*) FROM indexed_files WHERE folder_id = ?", (folder["id"],)
    ).fetchone()[0]
    return report


def _safe_rel(path: str, root: Path) -> str | None:
    try:
        return Path(path).relative_to(root).as_posix()
    except ValueError:
        return None


def _upsert(conn, folder_id: int, rel: str, st: os.stat_result, text: str, old) -> None:
    ts = now()
    if old:
        file_id = old["id"]
        conn.execute(
            "UPDATE indexed_files SET size = ?, mtime_ns = ?, indexed_at = ? WHERE id = ?",
            (st.st_size, st.st_mtime_ns, ts, file_id),
        )
        conn.execute("DELETE FROM file_index WHERE rowid = ?", (file_id,))
    else:
        file_id = conn.execute(
            "INSERT INTO indexed_files (folder_id, rel_path, size, mtime_ns, indexed_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (folder_id, rel, st.st_size, st.st_mtime_ns, ts),
        ).lastrowid
    conn.execute(
        "INSERT INTO file_index (rowid, rel_path, content) VALUES (?, ?, ?)",
        (file_id, rel, text),
    )
