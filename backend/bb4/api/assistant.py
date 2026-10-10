import dataclasses
import sqlite3

from fastapi import APIRouter, Depends, Request

from bb4.api.deps import get_db
from bb4.api.schemas import LLMStatus, ModelChoice
from bb4.llm.base import LLMProvider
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
