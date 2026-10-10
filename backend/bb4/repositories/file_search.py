"""Keyword search over indexed files (SQLite FTS5)."""

import os
import sqlite3

from bb4.repositories.errors import ValidationError
from bb4.repositories.search import MARK_END, MARK_START, MAX_QUERY_LENGTH, MAX_TERMS, tokenize

__all__ = ["search_files", "MARK_START", "MARK_END"]


def search_files(
    conn: sqlite3.Connection,
    query: str,
    limit: int = 20,
    folder_id: int | None = None,
    snippet_tokens: int = 12,
) -> list[dict]:
    """Files containing ALL query words (prefix match) in path or content.

    Each hit: {file_id, folder_id, rel_path, path, project_id, snippet}.
    """
    if len(query) > MAX_QUERY_LENGTH:
        raise ValidationError(f"query must be at most {MAX_QUERY_LENGTH} characters")
    if limit < 1:
        raise ValidationError("limit must be at least 1")
    tokens = tokenize(query)[:MAX_TERMS]
    if not tokens:
        return []
    match = " ".join(f'"{t}"*' for t in tokens)

    sql = (
        "SELECT f.id AS file_id, f.folder_id, f.rel_path, g.path AS folder_path, "
        "       g.project_id, "
        "       snippet(file_index, -1, ?, ?, '…', ?) AS snippet "
        "FROM file_index "
        "JOIN indexed_files f ON f.id = file_index.rowid "
        "JOIN granted_folders g ON g.id = f.folder_id "
        "WHERE file_index MATCH ? "
    )
    params: list = [MARK_START, MARK_END, max(1, min(snippet_tokens, 64)), match]
    if folder_id is not None:
        sql += "AND f.folder_id = ? "
        params.append(folder_id)
    # bm25 column weights: path hits count 3x content hits.
    sql += "ORDER BY bm25(file_index, 3.0, 1.0) LIMIT ?"
    params.append(limit)

    return [
        {
            "file_id": r["file_id"],
            "folder_id": r["folder_id"],
            "rel_path": r["rel_path"],
            "path": os.path.join(r["folder_path"], *r["rel_path"].split("/")),
            "project_id": r["project_id"],
            "snippet": r["snippet"],
        }
        for r in conn.execute(sql, params)
    ]
