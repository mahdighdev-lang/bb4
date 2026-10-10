"""Keyword search over projects, notes and next actions (SQLite FTS5).

Search is project-centric: a project matches a multi-word query when every
word appears somewhere in the project (its name/description, any note, any
next action) -- not necessarily in the same record.
"""

import re
import sqlite3

from bb4.repositories import projects as projects_repo
from bb4.repositories.errors import ValidationError

# Snippet highlight markers; unlikely to occur in user text.
MARK_START = "⟦"
MARK_END = "⟧"

MAX_QUERY_LENGTH = 200
MAX_TERMS = 8
_TOKEN_RE = re.compile(r"\w+", re.UNICODE)

# Column order of search_index: kind, ref_id, project_id, title, body.
# Title hits (project names, action titles) count 5x body hits.
_HITS_SQL = (
    "SELECT kind, ref_id, project_id, "
    "       snippet(search_index, -1, ?, ?, '…', 12) AS snippet, "
    "       bm25(search_index, 0, 0, 0, 5.0, 1.0) AS rank "
    "FROM search_index WHERE search_index MATCH ?"
)


def tokenize(text: str) -> list[str]:
    """Words of the user's text, de-duplicated, case-folded, order kept."""
    seen: dict[str, None] = {}
    for token in _TOKEN_RE.findall(text):
        seen.setdefault(token.casefold(), None)
    return list(seen)


def _match_expr(token: str) -> str:
    # Quoted => FTS syntax (AND/NEAR/colon/...) is inert; trailing * => prefix.
    return f'"{token}"*'


def search(
    conn: sqlite3.Connection,
    query: str,
    limit: int = 20,
    status: str | None = None,
) -> list[dict]:
    """Return matching projects, best first.

    Each result: {"project": {...}, "matches": [{"kind", "ref_id", "snippet"}]}
    A project appears once, however many of its notes/actions matched.
    """
    if len(query) > MAX_QUERY_LENGTH:
        raise ValidationError(f"query must be at most {MAX_QUERY_LENGTH} characters")
    if limit < 1:
        raise ValidationError("limit must be at least 1")
    if status is not None:
        projects_repo._check_status(status)
    tokens = tokenize(query)[:MAX_TERMS]
    if not tokens:
        return []

    # project_id -> {"score": summed best bm25 per term, "matches": {(kind, id): hit}}
    candidates: dict[int, dict] | None = None
    for token in tokens:
        per_project: dict[int, dict] = {}
        for row in conn.execute(_HITS_SQL, (MARK_START, MARK_END, _match_expr(token))):
            entry = per_project.setdefault(
                row["project_id"], {"best": row["rank"], "matches": {}}
            )
            entry["best"] = min(entry["best"], row["rank"])
            entry["matches"].setdefault(
                (row["kind"], row["ref_id"]),
                {"kind": row["kind"], "ref_id": row["ref_id"], "snippet": row["snippet"]},
            )
        if candidates is None:
            candidates = {
                pid: {"score": e["best"], "matches": e["matches"]}
                for pid, e in per_project.items()
            }
        else:  # AND across terms at the project level
            candidates = {
                pid: {
                    "score": c["score"] + per_project[pid]["best"],
                    "matches": {**c["matches"], **per_project[pid]["matches"]},
                }
                for pid, c in candidates.items()
                if pid in per_project
            }
        if not candidates:
            return []

    results = []
    # bm25 is lower-is-better; ties broken by id for determinism.
    for pid, c in sorted(candidates.items(), key=lambda kv: (kv[1]["score"], kv[0])):
        project = projects_repo.get(conn, pid)
        if project is None or (status is not None and project["status"] != status):
            continue
        results.append({"project": project, "matches": list(c["matches"].values())})
        if len(results) == limit:
            break
    return results
