from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from bb4.repositories._common import MAX_LENGTHS

Status = Literal["active", "paused", "completed", "archived"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")  # reject unknown fields


# --- projects ---
class ProjectCreate(_Strict):
    name: str = Field(max_length=MAX_LENGTHS["name"] * 2)
    description: str = Field(default="", max_length=MAX_LENGTHS["description"])
    status: Status = "active"


class ProjectUpdate(_Strict):
    name: str | None = Field(default=None, max_length=MAX_LENGTHS["name"] * 2)
    description: str | None = Field(default=None, max_length=MAX_LENGTHS["description"])
    status: Status | None = None


class ProjectOut(BaseModel):
    id: int
    name: str
    description: str
    status: Status
    created_at: str
    updated_at: str


# --- notes ---
class NoteCreate(_Strict):
    body: str


class NoteUpdate(_Strict):
    body: str


class NoteOut(BaseModel):
    id: int
    project_id: int
    body: str
    created_at: str
    updated_at: str


# --- next actions ---
class ActionCreate(_Strict):
    title: str


class ActionUpdate(_Strict):
    title: str | None = None
    done: bool | None = None


class ActionOut(BaseModel):
    id: int
    project_id: int
    title: str
    done: bool
    completed_at: str | None
    created_at: str
    updated_at: str


# --- search ---
class SearchMatch(BaseModel):
    kind: Literal["project", "note", "action"]
    ref_id: int
    snippet: str


class SearchResult(BaseModel):
    project: ProjectOut
    matches: list[SearchMatch]
