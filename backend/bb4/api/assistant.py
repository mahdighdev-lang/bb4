import dataclasses
import sqlite3

from fastapi import APIRouter, Depends, Request

from bb4.api.deps import get_db
from bb4.api.schemas import CodeModelStatus, LLMStatus, ModelChoice
from bb4.llm.base import LLMProvider
from bb4.llm.service import code_model
from bb4.repositories import settings

router = APIRouter(tags=["assistant"])


def get_provider(request: Request, db: sqlite3.Connection = Depends(get_db)) -> LLMProvider:
    return request.app.state.provider_factory(db)


@router.get("/llm/status", response_model=LLMStatus)
def llm_status(provider: LLMProvider = Depends(get_provider)):
    """Is the local model server up, and is the chosen model installed?"""
    return dataclasses.asdict(provider.status())


@router.put("/llm/model", response_model=LLMStatus)
def choose_model(
    body: ModelChoice, request: Request, db: sqlite3.Connection = Depends(get_db)
):
    settings.set_value(db, "llm_model", body.model)
    return dataclasses.asdict(request.app.state.provider_factory(db).status())


def _code_status(request: Request, db: sqlite3.Connection) -> dict:
    model = code_model(db)
    provider = request.app.state.code_provider_factory(db) if model else None
    return {"model": model, "enabled": model is not None, "installed": provider is not None}


@router.get("/llm/code-model", response_model=CodeModelStatus)
def get_code_model(request: Request, db: sqlite3.Connection = Depends(get_db)):
    """The model used for programming questions (null when turned off)."""
    return _code_status(request, db)


@router.put("/llm/code-model", response_model=CodeModelStatus)
def choose_code_model(
    body: ModelChoice, request: Request, db: sqlite3.Connection = Depends(get_db)
):
    """Pick the coding model, or "off" to answer coding questions with the chat model."""
    settings.set_value(db, "code_model", body.model)
    return _code_status(request, db)


@router.get("/semantic/status")
def semantic_status(request: Request, db: sqlite3.Connection = Depends(get_db)):
    """Is search-by-meaning on, and how much of your data is embedded yet?"""
    semantic = request.app.state.semantic
    if semantic is None:
        return {"enabled": False}
    return {"enabled": True, **semantic.status(db)}


@router.post("/semantic/sync", status_code=202)
def semantic_sync(request: Request):
    """Embed anything pending now, in the background (normally automatic)."""
    semantic = request.app.state.semantic
    if semantic is None:
        return {"enabled": False, "started": False}
    semantic.sync_in_background(request.app.state.db_path)
    return {"enabled": True, "started": True}
