"""The island's Agents tab (bb4.agents): what Claude Code, Codex and Antigravity are doing, their
limits where they can be read, and the order BB4 tries them in. Read from local files only."""

import sqlite3
import time
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from bb4.agents import AgentPaths, read_all
from bb4.api.deps import get_db
from bb4.repositories import settings
from bb4.repositories.settings import AGENT_IDS

router = APIRouter(tags=["agents"])

AgentId = Literal["claude", "codex", "antigravity"]


class Mark(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: AgentId
    hours: float | None = Field(default=None, ge=0, le=24 * 31)  # None / 0: not limited any more


class AgentSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    preferred: AgentId | None = None          # moves it to the front of the order
    order: list[AgentId] | None = None
    mark: Mark | None = None                  # "it says I'm at my limit" (or not any more)


def _order(db: sqlite3.Connection) -> list[str]:
    saved = settings.get(db, "agents_order") or ""
    ids = [i for i in saved.split(",") if i in AGENT_IDS]
    return ids if sorted(ids) == sorted(AGENT_IDS) else list(AGENT_IDS)


def _marked(db: sqlite3.Connection) -> dict[str, int]:
    out = {}
    for part in (settings.get(db, "agents_limited") or "").split(","):
        name, _, until = part.partition(":")
        if name in AGENT_IDS and until.isdigit():
            out[name] = int(until)
    return out


def _paths(request: Request) -> AgentPaths:
    return getattr(request.app.state, "agent_paths", None) or AgentPaths.default()


@router.get("/agents")
async def agents(request: Request, db: sqlite3.Connection = Depends(get_db)):
    order, marked = _order(db), _marked(db)
    return await run_in_threadpool(read_all, _paths(request), order, marked)


@router.put("/agents/settings")
async def set_agents(body: AgentSettingsIn, request: Request, db: sqlite3.Connection = Depends(get_db)):
    order = _order(db)
    if body.order is not None:
        settings.set_value(db, "agents_order", ",".join(body.order))
        order = list(body.order)
    if body.preferred is not None:
        order = [body.preferred] + [i for i in order if i != body.preferred]
        settings.set_value(db, "agents_order", ",".join(order))
    if body.mark is not None:
        marked = _marked(db)
        now_ms = int(time.time() * 1000)
        marked = {k: v for k, v in marked.items() if v > now_ms and k != body.mark.id}
        if body.mark.hours:
            marked[body.mark.id] = now_ms + int(body.mark.hours * 3600 * 1000)
        settings.set_value(db, "agents_limited", ",".join(f"{k}:{v}" for k, v in marked.items()))
    return await run_in_threadpool(read_all, _paths(request), order, _marked(db))
