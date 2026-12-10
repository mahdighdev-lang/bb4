"""The island's Agents tab (bb4.agents): what Claude Code, Codex and Antigravity are doing, their
limits where they can be read, and the order BB4 tries them in. Read from local files only."""

import re
import sqlite3
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from bb4 import config, platforms
from bb4.agents import AgentPaths, read_all
from bb4.agents import chat as agent_chat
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


def _tool(request: Request, agent: str) -> str | None:
    tools = getattr(request.app.state, "agent_tools", None)
    return tools.get(agent) if tools is not None else agent_chat.find_tool(agent)


def _with_chat(request: Request, info: dict) -> dict:
    for a in info["agents"]:
        a["chat"] = agent_chat.availability(a["id"], _tool(request, a["id"]) if a["id"] != "antigravity" else None)
    return info


def _codex(request: Request):
    """The one Codex kept running for chats (bb4/agents/codex_server.py), started on first use.
    None in tests that give their own runner, or when Codex isn't on this PC."""
    state = request.app.state
    if getattr(state, "agent_chat_runner", None) is not None:
        return getattr(state, "codex_server", None)
    if getattr(state, "codex_server", None) is None:
        tool = _tool(request, "codex")
        if not tool:
            return None
        from bb4.agents.codex_server import CodexServer
        state.codex_server = CodexServer(tool, getattr(state, "agent_chat_dir", None) or _workdir())
    return state.codex_server


def _live_codex_limits(request: Request, info: dict) -> None:
    """While Codex runs for chats it reports its usage live: use that instead of the last log."""
    server = getattr(request.app.state, "codex_server", None)
    live = server.rate_limits() if server is not None else None
    if not live:
        return
    from bb4.agents.readers import codex_limits

    def window(w):
        return w and {"used_percent": w.get("usedPercent"), "window_minutes": w.get("windowDurationMins"),
                      "resets_at": w.get("resetsAt")}

    limit = codex_limits({"primary": window(live.get("primary")), "secondary": window(live.get("secondary")),
                          "plan_type": live.get("planType")}, time.time())
    for a in info["agents"]:
        if a["id"] == "codex":
            keep = a["limit"]["limited"] and a.get("marked_until")
            a["limit"] = {**limit, "limited": bool(keep) or any(w["used"] >= 100 for w in limit["windows"])}


def _read(request: Request, order: list[str], marked: dict[str, int]) -> dict:
    info = _with_chat(request, read_all(_paths(request), order, marked))
    _live_codex_limits(request, info)
    return info


@router.get("/agents")
async def agents(request: Request, db: sqlite3.Connection = Depends(get_db)):
    order, marked = _order(db), _marked(db)
    return await run_in_threadpool(_read, request, order, marked)


class ChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: str = Field(min_length=1, max_length=8000)
    session: str | None = Field(default=None, pattern=r"^[A-Za-z0-9-]{8,80}$")  # from the last reply


STATUS = {"limit": 429, "login": 401, "missing": 503, "failed": 502}


def _workdir() -> Path:
    """An empty folder of BB4's own for the agents to start in (not your projects, and not inside
    BB4's own git folder): %LOCALAPPDATA%\\BB4, ~/Library/Application Support/BB4 on a Mac."""
    base = platforms.app_data_dir()
    return base / "BB4" / "agent-chat" if base else config.REPO_ROOT / "data" / "agent-chat"


@router.post("/agents/{agent_id}/chat")
async def chat_with(agent_id: AgentId, body: ChatIn, request: Request, db: sqlite3.Connection = Depends(get_db)):
    """One turn with Claude or Codex through their own command-line tools (bb4.agents.chat).
    At its limit: it's marked limited for 5 hours and `next` names the one to ask instead."""
    runner = getattr(request.app.state, "agent_chat_runner", None) or agent_chat.run
    workdir = getattr(request.app.state, "agent_chat_dir", None) or _workdir()
    tool = _tool(request, agent_id) if agent_id != "antigravity" else None
    try:
        reply = await run_in_threadpool(agent_chat.ask, agent_id, body.content, body.session,
                                        workdir=workdir, tool=tool, runner=runner,
                                        codex=_codex(request) if agent_id == "codex" else None)
    except agent_chat.AgentChatError as exc:
        nxt = None
        if exc.kind == "limit":
            marked = {k: v for k, v in _marked(db).items() if k != agent_id}
            marked[agent_id] = int(time.time() * 1000) + 5 * 3600 * 1000
            settings.set_value(db, "agents_limited", ",".join(f"{k}:{v}" for k, v in marked.items()))
            info = await run_in_threadpool(_read, request, _order(db), _marked(db))
            nxt = next((a["id"] for a in info["agents"] if a["id"] != agent_id and a["installed"]
                        and not a["limit"]["limited"] and a["chat"]["available"]), None)
        return JSONResponse(status_code=STATUS.get(exc.kind, 502),
                            content={"detail": str(exc), "kind": exc.kind, "next": nxt})
    return {"agent": agent_id, "reply": reply.text, "session": reply.session}


class AutoChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: str = Field(min_length=1, max_length=8000)
    # each agent's conversation so far (from earlier replies), so switching agents keeps both
    sessions: dict[AgentId, str] = Field(default_factory=dict)


NAMES = {"claude": "Claude", "codex": "Codex", "antigravity": "Antigravity"}


def _mark_limited(db: sqlite3.Connection, agent_id: str, hours: float = 5) -> None:
    marked = {k: v for k, v in _marked(db).items() if k != agent_id}
    marked[agent_id] = int(time.time() * 1000) + int(hours * 3600 * 1000)
    settings.set_value(db, "agents_limited", ",".join(f"{k}:{v}" for k, v in marked.items()))


@router.post("/agents/chat")
async def chat_auto(body: AutoChatIn, request: Request, db: sqlite3.Connection = Depends(get_db)):
    """The island's Chat tab in BB4 Agents: asks the agents in your order, starting with the first
    one that has room. One at its limit is marked limited for 5 hours and the next is asked; one
    that needs a sign-in or isn't there is skipped. `skipped` says who was passed over, and why."""
    for sid in body.sessions.values():
        if not re.fullmatch(r"[A-Za-z0-9-]{8,80}", sid):
            return JSONResponse(status_code=422, content={"detail": "bad session id"})
    runner = getattr(request.app.state, "agent_chat_runner", None) or agent_chat.run
    workdir = getattr(request.app.state, "agent_chat_dir", None) or _workdir()
    info = await run_in_threadpool(_read, request, _order(db), _marked(db))
    skipped = []
    for a in info["agents"]:
        why = ("not on this PC" if not a["installed"] else "at its limit" if a["limit"]["limited"]
               else "can't chat from here" if not a["chat"]["available"] else None)
        if why:
            skipped.append({"agent": a["id"], "why": why})
            continue
        try:
            reply = await run_in_threadpool(agent_chat.ask, a["id"], body.content, body.sessions.get(a["id"]),
                                            workdir=workdir, tool=_tool(request, a["id"]), runner=runner,
                                            codex=_codex(request) if a["id"] == "codex" else None)
        except agent_chat.AgentChatError as exc:
            if exc.kind == "limit":
                _mark_limited(db, a["id"])
            skipped.append({"agent": a["id"], "why": {"limit": "at its limit", "login": "needs you to sign in"}.get(exc.kind, str(exc))})
            continue
        return {"agent": a["id"], "reply": reply.text, "session": reply.session, "skipped": skipped}
    detail = "No agent could answer: " + "; ".join(f"{NAMES[s['agent']]} {s['why']}" for s in skipped) + "."
    return JSONResponse(status_code=503, content={"detail": detail, "skipped": skipped})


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
    return await run_in_threadpool(_read, request, order, _marked(db))
