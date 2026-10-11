"""Find what the user's own data says about a message.

Runs entirely locally over the existing indexes (full-text, plus the semantic
index when its embedding model is available). BB4 does the retrieval itself
(rather than letting a small model choose tools), which is more reliable on a
3B model and means the model can only ever see what is listed here.
"""

import os
import sqlite3
from collections.abc import Sequence
from dataclasses import dataclass

from bb4.repositories import actions, file_search, notes, search
from bb4.repositories import projects as projects_repo
from bb4.repositories.search import MARK_END, MARK_START
from bb4.semantic.index import Hit

MAX_PROJECTS = 3
MAX_FILES = 4
_PER_KEYWORD = 5
LONG_QUESTION = 3      # this many keywords or more ...
MIN_KEYWORD_HITS = 2   # ... must match at least this many in a project/file
RRF_K = 60             # standard reciprocal-rank-fusion constant


@dataclass(frozen=True)
class Evidence:
    kind: str                  # 'project' | 'note' | 'action' | 'file'
    ref_id: int
    label: str                 # short title shown in the UI
    text: str                  # exactly what the model sees
    project_id: int | None = None
    path: str | None = None    # files only


def _clip(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _plain(snippet: str) -> str:
    return snippet.replace(MARK_START, "").replace(MARK_END, "")


def _rrf(*ranks: int | None) -> float:
    """Reciprocal rank fusion: a result near the top of either list scores well,
    and one found by both keyword and semantic search scores best."""
    return sum(1.0 / (RRF_K + r) for r in ranks if r is not None)


def retrieve(
    conn: sqlite3.Connection,
    kws: list[str],
    budget_chars: int = 6_000,
    project_id: int | None = None,
    semantic: Sequence[Hit] = (),
) -> list[Evidence]:
    """Local evidence for a message.

    Keyword (full-text) matches and `semantic` hits (passages close in meaning,
    best first) are merged by reciprocal rank fusion, so a question worded
    differently from the note still finds it.

    With `project_id` the search is confined to that project (its notes,
    actions and the folders linked to it); nothing from other projects can
    appear, and the project's own header is always included so a question like
    "what's still open?" has something to work with.
    """
    scoped = project_id is not None
    if scoped:
        semantic = [h for h in semantic if h.project_id == project_id]
    if not kws and not scoped and not semantic:
        return []
    # When scoped, ask for more hits per keyword: other projects' hits would
    # otherwise crowd the project's own out of the top few before filtering.
    per_kw = 80 if scoped else _PER_KEYWORD

    # Score projects/files by how many distinct keywords they match.
    project_hits: dict[int, dict] = {}
    for kw in kws:
        for r in search.search(conn, kw, limit=per_kw):
            if scoped and r["project"]["id"] != project_id:
                continue
            entry = project_hits.setdefault(
                r["project"]["id"], {"project": r["project"], "kws": set(), "matches": {}}
            )
            entry["kws"].add(kw)
            for m in r["matches"]:
                entry["matches"][(m["kind"], m["ref_id"])] = m
    # A longer question that matches a project on just one generic word ("error",
    # "run") is noise: across everything, ask for at least two matching keywords.
    # (A project chat keeps its own project regardless.)
    need = MIN_KEYWORD_HITS if len(kws) >= LONG_QUESTION else 1
    keyword_ranked = sorted(
        (pid for pid, e in project_hits.items() if len(e["kws"]) >= need),
        key=lambda pid: (-len(project_hits[pid]["kws"]), -pid),
    )
    kw_rank = {pid: i for i, pid in enumerate(keyword_ranked)}

    # Semantic: a project ranks by its best passage; remember which passages.
    sem_rank: dict[int, int] = {}
    sem_records: dict[int, list[Hit]] = {}
    for rank, h in enumerate(semantic):
        if h.kind == "file" or h.project_id is None:
            continue
        sem_rank.setdefault(h.project_id, rank)
        sem_records.setdefault(h.project_id, []).append(h)

    candidates = set(kw_rank) | set(sem_rank)
    if scoped:
        candidates.add(project_id)
    ranked_pids = sorted(
        candidates,
        key=lambda pid: (
            not (scoped and pid == project_id),
            -_rrf(kw_rank.get(pid), sem_rank.get(pid)),
            -pid,
        ),
    )[:MAX_PROJECTS]

    top_projects = []
    for pid in ranked_pids:
        entry = project_hits.get(pid)
        if entry is None:
            p = projects_repo.get(conn, pid)
            if p is None:
                continue
            entry = {"project": p, "kws": set(), "matches": {}}
        top_projects.append(entry)

    # Files: keyword hits and semantic passages, fused the same way.
    file_hits: dict[int, dict] = {}
    for kw in kws:
        for h in file_search.search_files(conn, kw, limit=per_kw, snippet_tokens=48):
            if scoped and h["project_id"] != project_id:
                continue
            entry = file_hits.setdefault(h["file_id"], {"hit": h, "kws": set()})
            entry["kws"].add(kw)
    kw_files = sorted(
        (fid for fid, e in file_hits.items() if len(e["kws"]) >= need),
        key=lambda fid: (-len(file_hits[fid]["kws"]), fid),
    )
    kw_file_rank = {fid: i for i, fid in enumerate(kw_files)}
    sem_file_rank: dict[int, int] = {}
    sem_file_text: dict[int, str] = {}
    for rank, h in enumerate(h for h in semantic if h.kind == "file"):
        if h.ref_id not in sem_file_rank:
            sem_file_rank[h.ref_id] = rank
            sem_file_text[h.ref_id] = h.text
    top_files = sorted(
        set(kw_file_rank) | set(sem_file_rank),
        key=lambda fid: (-_rrf(kw_file_rank.get(fid), sem_file_rank.get(fid)), fid),
    )[:MAX_FILES]

    out: list[Evidence] = []
    used = 0

    def add(ev: Evidence) -> None:
        nonlocal used
        if used + len(ev.text) + 16 <= budget_chars:
            out.append(ev)
            used += len(ev.text) + 16

    for e in top_projects:
        p = e["project"]
        open_actions = actions.list_for_project(conn, p["id"], include_done=False)[:5]
        header = f"Project \"{p['name']}\" (status: {p['status']})."
        if p["description"]:
            header += f" {p['description']}"
        if open_actions:
            header += " Open next actions: " + "; ".join(a["title"] for a in open_actions) + "."
        add(Evidence("project", p["id"], p["name"], _clip(header, 700), p["id"]))

        # Semantic passages first (they are ranked by meaning), then keyword matches.
        passage: dict[int, str] = {}
        note_ids: list[int] = []
        for h in sem_records.get(p["id"], []):
            if h.kind == "note" and h.ref_id not in passage:
                passage[h.ref_id] = h.text
                note_ids.append(h.ref_id)
        note_ids += [ref for (kind, ref) in e["matches"] if kind == "note" and ref not in passage]
        matched_notes = [n for n in (notes.get(conn, ref) for ref in note_ids) if n][:3]
        if not matched_notes:  # matched on the name/description: add recent context
            matched_notes = notes.list_for_project(conn, p["id"])[:2]
        for n in matched_notes:
            # A long note is represented by the passage that matched, not its opening.
            body = n["body"]
            if len(body) > 600 and n["id"] in passage:
                body = passage[n["id"]]
            add(Evidence(
                "note", n["id"], _clip(n["body"], 60),
                f"Note in \"{p['name']}\" ({n['created_at'][:10]}): {_clip(body, 700)}",
                p["id"],
            ))
        action_ids = [ref for (kind, ref) in e["matches"] if kind == "action"]
        action_ids += [h.ref_id for h in sem_records.get(p["id"], [])
                       if h.kind == "action" and h.ref_id not in action_ids]
        for ref in action_ids:
            a = actions.get(conn, ref)
            if a:
                state = "completed" if a["done"] else "open"
                add(Evidence(
                    "action", a["id"], a["title"],
                    f"Next action in \"{p['name']}\" ({state}): {a['title']}", p["id"],
                ))

    for fid in top_files:
        if fid in file_hits:
            h = file_hits[fid]["hit"]
        else:
            h = _file_row(conn, fid)
            if h is None:
                continue
        if fid in sem_file_text:
            text = _clip(sem_file_text[fid], 900)
        else:
            text = _clip(_plain(h["snippet"]), 500)
        add(Evidence("file", fid, h["rel_path"], f"File {h['rel_path']}: {text}",
                     h["project_id"], h["path"]))
    return out


def _file_row(conn: sqlite3.Connection, file_id: int) -> dict | None:
    r = conn.execute(
        "SELECT f.rel_path, g.path AS folder_path, g.project_id FROM indexed_files f "
        "JOIN granted_folders g ON g.id = f.folder_id WHERE f.id = ?", (file_id,)
    ).fetchone()
    if r is None:
        return None
    return {"rel_path": r["rel_path"], "project_id": r["project_id"],
            "path": os.path.join(r["folder_path"], *r["rel_path"].split("/"))}
