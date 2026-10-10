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


# --- granted folders & files ---
class FolderGrant(_Strict):
    path: str = Field(max_length=1000)
    project_id: int | None = None


class FolderLink(_Strict):
    project_id: int | None  # required: null explicitly unlinks


class FolderOut(BaseModel):
    id: int
    path: str
    project_id: int | None
    created_at: str
    last_scanned_at: str | None
    file_count: int


class ScanReport(BaseModel):
    added: int
    updated: int
    unchanged: int
    removed: int
    skipped_large: int
    skipped_binary: int
    skipped_links: int
    skipped_secret: int
    truncated: bool
    errors: list[str]
    files_indexed: int


class FileHit(BaseModel):
    file_id: int
    folder_id: int
    rel_path: str
    path: str
    project_id: int | None
    snippet: str


# --- search ---
class SearchMatch(BaseModel):
    kind: Literal["project", "note", "action"]
    ref_id: int
    snippet: str


class SearchResult(BaseModel):
    project: ProjectOut
    matches: list[SearchMatch]
