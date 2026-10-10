"""Find what the user's own data says about a message.

Runs entirely locally over the existing indexes. BB4 does the retrieval itself
(rather than letting a small model choose tools), which is more reliable on a
3B model and means the model can only ever see what is listed here.
"""

import sqlite3
from dataclasses import dataclass

from bb4.repositories import actions, file_search, notes, search
from bb4.repositories.search import MARK_END, MARK_START

MAX_PROJECTS = 3
MAX_FILES = 4
_PER_KEYWORD = 5
LONG_QUESTION = 3      # this many keywords or more ...
MIN_KEYWORD_HITS = 2   # ... must match at least this many in a project/file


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


def retrieve(
    conn: sqlite3.Connection,
    kws: list[str],
    budget_chars: int = 6_000,
    project_id: int | None = None,
) -> list[Evidence]:
    """Local evidence for a message.

    With `project_id` the search is confined to that project (its notes,
    actions and the folders linked to it); nothing from other projects can
    appear, and the project's own header is always included so a question like
    "what's still open?" has something to work with.
    """
    scoped = project_id is not None
    if not kws and not scoped:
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
    if scoped and project_id not in project_hits:
        from bb4.repositories import projects as projects_repo

        own = projects_repo.get(conn, project_id)
        if own is not None:
            project_hits[project_id] = {"project": own, "kws": set(), "matches": {}}
    # A longer question that matches a project on just one generic word ("error",
    # "run") is noise: across everything, ask for at least two matching keywords.
    # (A project chat keeps its own project regardless.)
    need = MIN_KEYWORD_HITS if len(kws) >= LONG_QUESTION else 1
    top_projects = sorted(
        (
            e for pid, e in project_hits.items()
            if (scoped and pid == project_id) or len(e["kws"]) >= need
        ),
        key=lambda e: (-len(e["kws"]), -e["project"]["id"]),
    )[:MAX_PROJECTS]

    file_hits: dict[int, dict] = {}
    for kw in kws:
        for h in file_search.search_files(conn, kw, limit=per_kw, snippet_tokens=48):
            if scoped and h["project_id"] != project_id:
                continue
            entry = file_hits.setdefault(h["file_id"], {"hit": h, "kws": set()})
            entry["kws"].add(kw)
    top_files = sorted(
        (e for e in file_hits.values() if len(e["kws"]) >= need),
        key=lambda e: (-len(e["kws"]), e["hit"]["file_id"]),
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

        matched_notes = [
            notes.get(conn, ref) for (kind, ref) in e["matches"] if kind == "note"
        ]
        matched_notes = [n for n in matched_notes if n][:3]
        if not matched_notes:  # matched on the name/description: add recent context
            matched_notes = notes.list_for_project(conn, p["id"])[:2]
        for n in matched_notes:
            add(Evidence(
                "note", n["id"], _clip(n["body"], 60),
                f"Note in \"{p['name']}\" ({n['created_at'][:10]}): {_clip(n['body'], 600)}",
                p["id"],
            ))
        for (kind, ref) in e["matches"]:
            if kind == "action":
                a = actions.get(conn, ref)
                if a:
                    state = "completed" if a["done"] else "open"
                    add(Evidence(
                        "action", a["id"], a["title"],
                        f"Next action in \"{p['name']}\" ({state}): {a['title']}", p["id"],
                    ))

    for e in top_files:
        h = e["hit"]
        add(Evidence(
            "file", h["file_id"], h["rel_path"],
            f"File {h['rel_path']}: {_clip(_plain(h['snippet']), 500)}",
            h["project_id"], h["path"],
        ))
    return out
