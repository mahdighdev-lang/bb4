import json
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from bb4.api.deps import get_db
from bb4.api.schemas import (
    ActionCreate, ActionOut, NoteCreate, NoteOut, ProjectCreate, ProjectOut,
    ProjectUpdate, Status,
)
from bb4.repositories import NotFoundError, actions, export, notes, projects

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(status: Status | None = None, db: sqlite3.Connection = Depends(get_db)):
    return projects.list_all(db, status=status)


@router.post("", response_model=ProjectOut, status_code=201)
def create_project(body: ProjectCreate, db: sqlite3.Connection = Depends(get_db)):
    return projects.create(db, body.name, body.description, body.status)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, db: sqlite3.Connection = Depends(get_db)):
    project = projects.get(db, project_id)
    if project is None:
        raise NotFoundError(f"Project {project_id} not found")
    return project


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(
    project_id: int, body: ProjectUpdate, db: sqlite3.Connection = Depends(get_db)
):
    return projects.update(db, project_id, **body.model_dump(exclude_none=True))


@router.delete("/{project_id}", status_code=204)
def delete_project(
    project_id: int,
    request: Request,
    confirm: bool = False,
    db: sqlite3.Connection = Depends(get_db),
):
    """Deletes the project with its notes and next actions.

    Requires ?confirm=true. A JSON snapshot is written to data/deleted/ first;
    if that fails the project is left untouched.
    """
    if not confirm:
        raise HTTPException(400, "Deleting a project requires confirm=true")
    snapshot = export.export_project(db, project_id)  # 404 if missing
    directory = request.app.state.db_path.parent / "deleted"
    directory.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    path = directory / f"project-{project_id}-{stamp}.json"
    path.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False), encoding="utf-8")
    projects.delete(db, project_id)
    return Response(status_code=204)


# --- nested collections ---
@router.get("/{project_id}/notes", response_model=list[NoteOut])
def list_notes(project_id: int, db: sqlite3.Connection = Depends(get_db)):
    get_project(project_id, db)
    return notes.list_for_project(db, project_id)


@router.post("/{project_id}/notes", response_model=NoteOut, status_code=201)
def add_note(project_id: int, body: NoteCreate, db: sqlite3.Connection = Depends(get_db)):
    return notes.add(db, project_id, body.body)


@router.get("/{project_id}/actions", response_model=list[ActionOut])
def list_actions(
    project_id: int, include_done: bool = True, db: sqlite3.Connection = Depends(get_db)
):
    get_project(project_id, db)
    return actions.list_for_project(db, project_id, include_done=include_done)


@router.post("/{project_id}/actions", response_model=ActionOut, status_code=201)
def add_action(
    project_id: int, body: ActionCreate, db: sqlite3.Connection = Depends(get_db)
):
    return actions.add(db, project_id, body.title)
