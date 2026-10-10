import dataclasses
import sqlite3

from fastapi import APIRouter, Depends, Request

from bb4.api.deps import get_db
from bb4.api.schemas import LLMStatus, ModelChoice, SuggestionsOut, SummaryOut
from bb4.llm import tasks
from bb4.llm.base import LLMProvider
from bb4.repositories import settings

router = APIRouter(tags=["assistant"])


def get_provider(request: Request, db: sqlite3.Connection = Depends(get_db)) -> LLMProvider:
    return request.app.state.provider_factory(db)


def _sources(ctx):
    return [
        {"n": s.n, "kind": s.kind, "ref_id": s.ref_id, "label": s.label} for s in ctx.sources
    ]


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


@router.post("/projects/{project_id}/ai/summary", response_model=SummaryOut)
def summarize(
    project_id: int,
    provider: LLMProvider = Depends(get_provider),
    db: sqlite3.Connection = Depends(get_db),
):
    """Summarise a project using only its own records. Read-only."""
    r = tasks.summarize_project(provider, db, project_id)
    return {
        "summary": r.summary, "cited": r.cited, "sources": _sources(r.context),
        "omitted": r.context.omitted, "model": r.model, "elapsed_ms": r.elapsed_ms,
        "generated": r.generated,
    }


@router.post("/projects/{project_id}/ai/suggestions", response_model=SuggestionsOut)
def suggest(
    project_id: int,
    provider: LLMProvider = Depends(get_provider),
    db: sqlite3.Connection = Depends(get_db),
):
    """Propose next actions. Nothing is created; the user adds a proposal
    explicitly through POST /projects/{id}/actions."""
    r = tasks.suggest_next_actions(provider, db, project_id)
    return {
        "suggestions": [dataclasses.asdict(s) for s in r.suggestions],
        "sources": _sources(r.context), "omitted": r.context.omitted,
        "model": r.model, "elapsed_ms": r.elapsed_ms, "generated": r.generated,
    }
