import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from bb4.api.assistant import get_provider
from bb4.api.deps import get_db
from bb4.api.schemas import (
    ChatCreate, ChatDetail, ChatMessageIn, ChatMessageOut, ChatOut,
)
from bb4.chat import service
from bb4.llm.base import LLMProvider
from bb4.repositories import NotFoundError, chats

router = APIRouter(tags=["chat"])


@router.get("/chats", response_model=list[ChatOut])
def list_chats(db: sqlite3.Connection = Depends(get_db)):
    return chats.list_all(db)


@router.post("/chats", response_model=ChatOut, status_code=201)
def create_chat(body: ChatCreate, db: sqlite3.Connection = Depends(get_db)):
    return chats.create(db, body.title)


@router.get("/chats/{chat_id}", response_model=ChatDetail)
def get_chat(chat_id: int, db: sqlite3.Connection = Depends(get_db)):
    chat = chats.get(db, chat_id)
    if chat is None:
        raise NotFoundError(f"Chat {chat_id} not found")
    return {"chat": chat, "messages": chats.list_messages(db, chat_id)}


@router.delete("/chats/{chat_id}", status_code=204)
def delete_chat(chat_id: int, confirm: bool = False, db: sqlite3.Connection = Depends(get_db)):
    """Deletes the conversation and all its messages (not your projects or files)."""
    if not confirm:
        raise HTTPException(400, "Deleting a chat requires confirm=true")
    if not chats.delete(db, chat_id):
        raise NotFoundError(f"Chat {chat_id} not found")
    return Response(status_code=204)


@router.post("/chats/{chat_id}/messages", response_model=ChatMessageOut)
def send_message(
    chat_id: int,
    body: ChatMessageIn,
    request: Request,
    provider: LLMProvider = Depends(get_provider),
    db: sqlite3.Connection = Depends(get_db),
):
    """One turn. The web is searched only if body.web is true."""
    web_providers = request.app.state.web_provider_factory() if body.web else []
    return service.answer(db, provider, web_providers, chat_id, body.content, body.web)
