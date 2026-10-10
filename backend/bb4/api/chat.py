import json
import sqlite3

import anyio

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse

from bb4.api.assistant import get_provider
from bb4.api.deps import get_db
from bb4.api.schemas import (
    ChatCreate, ChatDetail, ChatMessageIn, ChatMessageOut, ChatMove, ChatOut,
    MemoryAppend, MemoryIn, MemoryOut, MemoryProposalOut,
)
from bb4.chat import service
from bb4.db import connect
from bb4.llm.base import LLMProvider
from bb4.llm.memory_task import suggest_memory
from bb4.repositories import NotFoundError, chats, memory

router = APIRouter(tags=["chat"])


@router.get("/chats", response_model=list[ChatOut])
def list_chats(
    project_id: int | None = Query(default=None, description="only this project's chats"),
    general: bool = Query(default=False, description="only chats not in any project"),
    db: sqlite3.Connection = Depends(get_db),
):
    if general:
        return chats.list_all(db, "general")
    if project_id is not None:
        return chats.list_all(db, project_id)
    return chats.list_all(db)


@router.post("/chats", response_model=ChatOut, status_code=201)
def create_chat(body: ChatCreate, db: sqlite3.Connection = Depends(get_db)):
    return chats.create(db, body.title, body.project_id)


@router.get("/chats/{chat_id}", response_model=ChatDetail)
def get_chat(chat_id: int, db: sqlite3.Connection = Depends(get_db)):
    chat = chats.get(db, chat_id)
    if chat is None:
        raise NotFoundError(f"Chat {chat_id} not found")
    return {"chat": chat, "messages": chats.list_messages(db, chat_id)}


@router.patch("/chats/{chat_id}", response_model=ChatOut)
def move_chat(chat_id: int, body: ChatMove, db: sqlite3.Connection = Depends(get_db)):
    """Move a chat into a project, or back to General (project_id: null)."""
    return chats.set_project(db, chat_id, body.project_id)


@router.delete("/chats/{chat_id}", status_code=204)
def delete_chat(chat_id: int, confirm: bool = False, db: sqlite3.Connection = Depends(get_db)):
    """Deletes the conversation and all its messages (not your projects or files)."""
    if not confirm:
        raise HTTPException(400, "Deleting a chat requires confirm=true")
    if not chats.delete(db, chat_id):
        raise NotFoundError(f"Chat {chat_id} not found")
    return Response(status_code=204)


NDJSON = "application/x-ndjson"


@router.post(
    "/chats/{chat_id}/messages",
    response_model=ChatMessageOut,
    responses={200: {"content": {NDJSON: {}}, "description": "JSON, or a stream of events"}},
)
def send_message(
    chat_id: int,
    body: ChatMessageIn,
    request: Request,
    provider: LLMProvider = Depends(get_provider),
    db: sqlite3.Connection = Depends(get_db),
):
    """One turn. The web is searched only if body.web is true.

    With `Accept: application/x-ndjson` the answer is streamed as one JSON event
    per line: `{"type":"delta","text"}` ..., then `{"type":"done","message"}` (the
    saved answer) or `{"type":"error","detail"}`. Otherwise a single JSON message.
    """
    web_providers = request.app.state.web_provider_factory() if body.web else []
    if NDJSON not in request.headers.get("accept", ""):
        return service.answer(db, provider, web_providers, chat_id, body.content, body.web)

    # Retrieval and validation happen first, so a bad request is a normal HTTP error.
    turn = service.prepare(db, web_providers, chat_id, body.content, body.web)
    db_path = request.app.state.db_path

    async def events():
        # The request's own connection may be closed by now, so open a private one.
        conn = connect(db_path, check_same_thread=False)
        it = service.stream_events(conn, provider, turn)
        end = object()

        def step():
            return next(it, end)

        try:
            while True:
                # Checked between pieces, so closing the tab (Cancel) stops the model
                # at the next piece and frees the one-at-a-time slot straight away.
                if await request.is_disconnected():
                    break
                ev = await anyio.to_thread.run_sync(step)
                if ev is end:
                    break
                if ev["type"] == "done":
                    ev = {"type": "done",
                          "message": ChatMessageOut.model_validate(ev["message"]).model_dump(mode="json")}
                yield json.dumps(ev) + "\n"
        finally:
            with anyio.CancelScope(shield=True):
                await anyio.to_thread.run_sync(it.close)  # releases the slot, closes the model stream
                conn.close()

    return StreamingResponse(
        events(), media_type=NDJSON, headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    )


# --- project memory --------------------------------------------------------------

@router.get("/projects/{project_id}/memory", response_model=MemoryOut)
def get_memory(project_id: int, db: sqlite3.Connection = Depends(get_db)):
    return memory.get(db, project_id)


@router.put("/projects/{project_id}/memory", response_model=MemoryOut)
def put_memory(project_id: int, body: MemoryIn, db: sqlite3.Connection = Depends(get_db)):
    """Replace the memory (an empty string clears it)."""
    return memory.set_content(db, project_id, body.content)


@router.post("/projects/{project_id}/memory/append", response_model=MemoryOut)
def append_memory(project_id: int, body: MemoryAppend, db: sqlite3.Connection = Depends(get_db)):
    """Add one remembered line ("Remember this" on a message)."""
    return memory.append(db, project_id, body.text)


@router.post("/projects/{project_id}/memory/suggest", response_model=MemoryProposalOut)
def suggest(
    project_id: int,
    provider: LLMProvider = Depends(get_provider),
    db: sqlite3.Connection = Depends(get_db),
):
    """Draft an updated memory from recent chats. NOTHING is saved; the user
    reviews the proposal and saves it with PUT."""
    r = suggest_memory(provider, db, project_id)
    return {"proposal": r.proposal, "generated": r.generated,
            "based_on_chats": r.based_on_chats, "model": r.model, "elapsed_ms": r.elapsed_ms}
