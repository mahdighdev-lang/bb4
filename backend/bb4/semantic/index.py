"""Keeping the embedding index in step with the data, and searching it.

`sync` embeds whatever changed since last time (by comparing each source's
updated_at / indexed_at with the signature stored next to its chunks) and drops
chunks of deleted sources. It can be bounded in time so it fits in front of a
chat turn; the rest is picked up by the next call or the background sync.

`search` scores every stored vector against the query with one numpy matrix
product. The vectors are cached in memory and reloaded only when the index's
version number changes.
"""

import sqlite3
import threading
import time
from dataclasses import dataclass

import numpy as np

from bb4.semantic.chunking import chunk_file, chunk_prose
from bb4.semantic.embedder import Embedder

BATCH = 32
PER_SOURCE_HITS = 2   # passages kept per note/file, so one long file can't take all slots

_sync_lock = threading.Lock()
_cache_lock = threading.Lock()
_cache: dict[tuple, "_Matrix"] = {}
_MISSING = object()


@dataclass(frozen=True)
class Hit:
    kind: str               # 'project' | 'note' | 'action' | 'file'
    ref_id: int
    project_id: int | None  # None: a file in a folder not linked to any project
    chunk_no: int
    text: str
    score: float


@dataclass
class _Matrix:
    version: int
    ids: np.ndarray        # chunk ids
    kinds: list[str]
    ref_ids: np.ndarray
    vectors: np.ndarray    # (n, dim) float32, rows L2-normalised


# --- sync ------------------------------------------------------------------------

def _current_sources(conn: sqlite3.Connection) -> dict[tuple[str, int], str]:
    out: dict[tuple[str, int], str] = {}
    for kind, sql in (
        ("project", "SELECT id, updated_at AS sig FROM projects"),
        ("action", "SELECT id, updated_at AS sig FROM next_actions"),
        ("note", "SELECT id, updated_at AS sig FROM notes"),
        ("file", "SELECT id, indexed_at AS sig FROM indexed_files ORDER BY indexed_at DESC"),
    ):
        for r in conn.execute(sql):
            out[(kind, r["id"])] = r["sig"]
    return out


def _embedded_sources(conn: sqlite3.Connection) -> dict[tuple[str, int], tuple[str, str]]:
    return {
        (r["kind"], r["ref_id"]): (r["signature"], r["model"])
        for r in conn.execute(
            "SELECT kind, ref_id, signature, model FROM semantic_chunks WHERE chunk_no = 0"
        )
    }


def _passages(conn: sqlite3.Connection, kind: str, ref_id: int) -> list[tuple[str, str]]:
    """[(passage, text to embed)] for one source; [] if it no longer exists."""
    if kind == "project":
        r = conn.execute("SELECT name, description FROM projects WHERE id = ?",
                         (ref_id,)).fetchone()
        if r is None:
            return []
        body = f"Project \"{r['name']}\". {r['description']}".strip()
        return [(c, c) for c in chunk_prose(body)]
    if kind == "action":
        r = conn.execute(
            "SELECT a.title, p.name FROM next_actions a JOIN projects p ON p.id = a.project_id "
            "WHERE a.id = ?", (ref_id,)).fetchone()
        if r is None:
            return []
        return [(r["title"], f"Next action in project \"{r['name']}\": {r['title']}")]
    if kind == "note":
        r = conn.execute(
            "SELECT n.body, p.name FROM notes n JOIN projects p ON p.id = n.project_id "
            "WHERE n.id = ?", (ref_id,)).fetchone()
        if r is None:
            return []
        return [(c, f"Note in project \"{r['name']}\": {c}") for c in chunk_prose(r["body"])]
    if kind == "file":
        r = conn.execute(
            "SELECT f.rel_path, i.content FROM indexed_files f "
            "JOIN file_index i ON i.rowid = f.id WHERE f.id = ?", (ref_id,)).fetchone()
        if r is None:
            return []
        chunks = chunk_file(r["rel_path"], r["content"] or "") or [r["rel_path"]]
        return [(c, f"File {r['rel_path']}:\n{c}") for c in chunks]
    raise ValueError(f"unknown kind {kind!r}")


def _bump(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE semantic_state SET version = version + 1 WHERE id = 1")


def _to_blob(vector) -> bytes:
    v = np.asarray(vector, dtype=np.float32)
    norm = float(np.linalg.norm(v))
    return (v / norm if norm else v).tobytes()


def sync(
    conn: sqlite3.Connection,
    embedder: Embedder,
    *,
    max_seconds: float | None = None,
    blocking: bool = True,
) -> dict:
    """Embed new/changed sources, drop deleted ones. Returns a small report.

    Raises the embedder's LLMError if the model is unavailable (nothing is
    lost: what was committed stays, the rest is retried next time). With
    blocking=False it returns at once if another sync is running."""
    report = {"embedded": 0, "chunks": 0, "removed": 0, "remaining": 0, "busy": False}
    if not _sync_lock.acquire(blocking=blocking):
        report["busy"] = True
        return report
    try:
        deadline = None if max_seconds is None else time.monotonic() + max_seconds
        current = _current_sources(conn)
        embedded = _embedded_sources(conn)

        gone = [key for key in embedded if key not in current]
        if gone:
            with conn:
                conn.executemany(
                    "DELETE FROM semantic_chunks WHERE kind = ? AND ref_id = ?", gone
                )
                _bump(conn)
            report["removed"] = len(gone)

        stale = [
            (key, sig) for key, sig in current.items()
            if embedded.get(key) != (sig, embedder.model)
        ]
        for i, ((kind, ref_id), sig) in enumerate(stale):
            if deadline is not None and time.monotonic() > deadline:
                report["remaining"] = len(stale) - i
                break
            passages = _passages(conn, kind, ref_id)
            vectors: list = []
            for b in range(0, len(passages), BATCH):
                vectors.extend(
                    embedder.embed_documents([p[1] for p in passages[b:b + BATCH]])
                )
            with conn:
                conn.execute("DELETE FROM semantic_chunks WHERE kind = ? AND ref_id = ?",
                             (kind, ref_id))
                conn.executemany(
                    "INSERT INTO semantic_chunks "
                    "(kind, ref_id, chunk_no, signature, model, text, vector) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    [(kind, ref_id, n, sig, embedder.model, p[0], _to_blob(v))
                     for n, (p, v) in enumerate(zip(passages, vectors))],
                )
                _bump(conn)
            report["embedded"] += 1
            report["chunks"] += len(passages)
        return report
    finally:
        _sync_lock.release()


def status(conn: sqlite3.Connection, model: str) -> dict:
    current = _current_sources(conn)
    embedded = _embedded_sources(conn)
    done = sum(1 for k, sig in current.items() if embedded.get(k) == (sig, model))
    return {"model": model, "sources": len(current), "embedded": done,
            "pending": len(current) - done}


# --- search ----------------------------------------------------------------------

def _version(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT version FROM semantic_state WHERE id = 1").fetchone()[0]


def _cache_key(conn: sqlite3.Connection, model: str) -> tuple | None:
    """None for an in-memory database: it has no stable identity to cache by
    (id() of a closed connection can be reused by a new one)."""
    db_file = conn.execute("PRAGMA database_list").fetchone()["file"]
    return (db_file, model) if db_file else None


def _matrix(conn: sqlite3.Connection, model: str) -> _Matrix:
    key = _cache_key(conn, model)
    version = _version(conn)
    with _cache_lock:
        cached = _cache.get(key) if key else None
        if cached is not None and cached.version == version:
            return cached
    rows = conn.execute(
        "SELECT id, kind, ref_id, vector FROM semantic_chunks WHERE model = ?", (model,)
    ).fetchall()
    if rows:
        vectors = np.vstack([np.frombuffer(r["vector"], dtype=np.float32) for r in rows])
    else:
        vectors = np.zeros((0, 1), dtype=np.float32)
    m = _Matrix(
        version=version,
        ids=np.array([r["id"] for r in rows], dtype=np.int64),
        kinds=[r["kind"] for r in rows],
        ref_ids=np.array([r["ref_id"] for r in rows], dtype=np.int64),
        vectors=vectors,
    )
    with _cache_lock:
        if key:
            _cache[key] = m
    return m


_OWNER_SQL = {
    "project": "SELECT id, id AS project_id FROM projects WHERE id IN ({})",
    "note": "SELECT id, project_id FROM notes WHERE id IN ({})",
    "action": "SELECT id, project_id FROM next_actions WHERE id IN ({})",
    "file": ("SELECT f.id, g.project_id FROM indexed_files f "
             "JOIN granted_folders g ON g.id = f.folder_id WHERE f.id IN ({})"),
}


def _owners(conn: sqlite3.Connection, keys: set[tuple[str, int]]) -> dict:
    """(kind, ref_id) -> project_id for sources that still exist."""
    out: dict = {}
    by_kind: dict[str, list[int]] = {}
    for kind, ref in keys:
        by_kind.setdefault(kind, []).append(ref)
    for kind, refs in by_kind.items():
        for b in range(0, len(refs), 500):
            part = refs[b:b + 500]
            sql = _OWNER_SQL[kind].format(",".join("?" * len(part)))
            for r in conn.execute(sql, part):
                out[(kind, r["id"])] = r["project_id"]
    return out


def search(
    conn: sqlite3.Connection,
    embedder: Embedder,
    query: str,
    *,
    project_id: int | None = None,
    k: int = 12,
    min_score: float = 0.3,
    margin: float | None = None,
) -> list[Hit]:
    """Best-matching passages, best first. With project_id, only that project's
    records and the files in folders linked to it. With `margin`, passages more
    than that far below the best one are dropped (same topic, not the answer)."""
    m = _matrix(conn, embedder.model)
    if not len(m.ids) or not query.strip():
        return []
    q = np.asarray(embedder.embed_query(query), dtype=np.float32)
    if q.shape[0] != m.vectors.shape[1]:
        return []  # vectors from a different model build; the next sync replaces them
    q /= float(np.linalg.norm(q)) or 1.0
    scores = m.vectors @ q
    order = np.argsort(-scores)

    hits: list[Hit] = []
    per_source: dict[tuple[str, int], int] = {}
    pos = 0
    window = max(k * 8, 64)
    while pos < len(order) and len(hits) < k:
        batch = [int(i) for i in order[pos:pos + window] if scores[i] >= min_score]
        if not batch:
            break
        owners = _owners(conn, {(m.kinds[i], int(m.ref_ids[i])) for i in batch})
        chosen = []
        for i in batch:
            key = (m.kinds[i], int(m.ref_ids[i]))
            owner = owners.get(key, _MISSING)
            if owner is _MISSING:
                continue  # source deleted since the last sync
            if project_id is not None and owner != project_id:
                continue
            if per_source.get(key, 0) >= PER_SOURCE_HITS:
                continue
            per_source[key] = per_source.get(key, 0) + 1
            chosen.append((i, owner))
            if len(hits) + len(chosen) >= k:
                break
        if chosen:
            texts = {
                r["id"]: (r["chunk_no"], r["text"])
                for r in conn.execute(
                    "SELECT id, chunk_no, text FROM semantic_chunks WHERE id IN ({})".format(
                        ",".join("?" * len(chosen))),
                    [int(m.ids[i]) for i, _ in chosen],
                )
            }
            for i, owner in chosen:
                found = texts.get(int(m.ids[i]))
                if found is None:
                    continue  # replaced by a concurrent sync
                hits.append(Hit(m.kinds[i], int(m.ref_ids[i]), owner, found[0], found[1],
                                float(scores[i])))
        pos += window
    if margin is not None and hits:
        hits = [h for h in hits if h.score >= hits[0].score - margin]
    return hits
