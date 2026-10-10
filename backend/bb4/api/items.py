"""Routes addressing a single note or next action by its own id."""

import sqlite3

from fastapi import APIRouter, Depends, Response

from bb4.api.deps import get_db
from bb4.api.schemas import ActionOut, ActionUpdate, NoteOut, NoteUpdate
from bb4.repositories import NotFoundError, ValidationError, actions, notes

router = APIRouter(tags=["notes & actions"])


@router.patch("/notes/{note_id}", response_model=NoteOut)
def update_note(note_id: int, body: NoteUpdate, db: sqlite3.Connection = Depends(get_db)):
    return notes.update(db, note_id, body.body)


@router.delete("/notes/{note_id}", status_code=204)
def delete_note(note_id: int, db: sqlite3.Connection = Depends(get_db)):
    if not notes.delete(db, note_id):
        raise NotFoundError(f"Note {note_id} not found")
    return Response(status_code=204)


@router.patch("/actions/{action_id}", response_model=ActionOut)
def update_action(
    action_id: int, body: ActionUpdate, db: sqlite3.Connection = Depends(get_db)
):
    if body.title is None and body.done is None:
        raise ValidationError("Provide title and/or done")
    if actions.get(db, action_id) is None:
        raise NotFoundError(f"Next action {action_id} not found")
    result = None
    if body.title is not None:
        result = actions.update_title(db, action_id, body.title)
    if body.done is not None:
        result = actions.set_done(db, action_id, body.done)
    return result


@router.delete("/actions/{action_id}", status_code=204)
def delete_action(action_id: int, db: sqlite3.Connection = Depends(get_db)):
    if not actions.delete(db, action_id):
        raise NotFoundError(f"Next action {action_id} not found")
    return Response(status_code=204)
