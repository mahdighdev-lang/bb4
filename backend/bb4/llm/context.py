"""Assemble the (small) slice of a project the model is allowed to see.

Small local models have small context windows and are easily swamped, so the
context is budgeted, numbered, and every item is traceable to a stored record.
"""

import sqlite3
from dataclasses import dataclass

from bb4.repositories import NotFoundError, actions, notes, projects

# ~4 characters per token; 10k characters is roughly 2.5k tokens, leaving room
# for instructions and the answer inside a 4k context window.
DEFAULT_BUDGET_CHARS = 10_000
_MAX_ITEM_CHARS = 1_500


@dataclass(frozen=True)
class Source:
    n: int              # citation number the model must use: [n]
    kind: str           # 'project' | 'note' | 'action'
    ref_id: int
    label: str          # short human-readable text shown in the UI
    text: str           # exactly what the model saw


@dataclass
class ProjectContext:
    project: dict
    sources: list[Source]
    omitted: int        # records that did not fit the budget

    @property
    def has_substance(self) -> bool:
        """False when there is nothing to reason about beyond the project's name
        and status. Asking a model then only produces generic filler."""
        return bool(self.project["description"].strip()) or any(
            s.kind != "project" for s in self.sources
        )

    def render(self) -> str:
        """Plain text block handed to the model."""
        return "\n".join(f"[{s.n}] ({s.kind}) {s.text}" for s in self.sources)


def _clip(text: str, limit: int = _MAX_ITEM_CHARS) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def build_project_context(
    conn: sqlite3.Connection, project_id: int, budget_chars: int = DEFAULT_BUDGET_CHARS
) -> ProjectContext:
    project = projects.get(conn, project_id)
    if project is None:
        raise NotFoundError(f"Project {project_id} not found")

    sources: list[Source] = []
    used = 0
    omitted = 0

    def add(kind: str, ref_id: int, label: str, text: str) -> bool:
        nonlocal used
        text = _clip(text)
        cost = len(text) + 12
        if used + cost > budget_chars:
            return False
        sources.append(Source(len(sources) + 1, kind, ref_id, _clip(label, 80), text))
        used += cost
        return True

    header = f"Project: {project['name']} (status: {project['status']})"
    if project["description"]:
        header += f". Description: {project['description']}"
    add("project", project["id"], project["name"], header)

    # Open next actions first (most decision-relevant), then newest notes,
    # then completed actions as history.
    open_actions = actions.list_for_project(conn, project_id, include_done=False)
    done_actions = [a for a in actions.list_for_project(conn, project_id) if a["done"]]
    for a in open_actions:
        if not add("action", a["id"], a["title"], f"Open next action: {a['title']}"):
            omitted += 1
    for n in notes.list_for_project(conn, project_id):
        if not add("note", n["id"], n["body"], f"Note ({n['created_at'][:10]}): {n['body']}"):
            omitted += 1
    for a in done_actions:
        if not add("action", a["id"], a["title"], f"Completed action: {a['title']}"):
            omitted += 1
    return ProjectContext(project=project, sources=sources, omitted=omitted)
