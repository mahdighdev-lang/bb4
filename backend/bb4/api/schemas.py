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


# --- assistant (local LLM) ---
class ModelChoice(_Strict):
    model: str = Field(max_length=100)


class LLMStatus(BaseModel):
    provider: str
    base_url: str
    reachable: bool
    model: str
    model_installed: bool
    installed_models: list[str]
    error: str | None


class ContextSource(BaseModel):
    n: int
    kind: Literal["project", "note", "action"]
    ref_id: int
    label: str


class SummaryOut(BaseModel):
    summary: str
    cited: list[int]
    sources: list[ContextSource]
    omitted: int
    model: str
    elapsed_ms: int
    generated: bool = True  # False: answered by BB4 without a model


class SuggestionOut(BaseModel):
    title: str
    why: str
    sources: list[int]


class SuggestionsOut(BaseModel):
    suggestions: list[SuggestionOut]
    sources: list[ContextSource]
    omitted: int
    model: str
    elapsed_ms: int
    generated: bool = True


# --- chat ---
class ChatCreate(_Strict):
    title: str = Field(default="New chat", max_length=100)
    project_id: int | None = None  # None = General


class ChatMove(_Strict):
    project_id: int | None  # required key: null moves the chat back to General


class ChatOut(BaseModel):
    id: int
    title: str
    project_id: int | None
    created_at: str
    updated_at: str


class MemoryOut(BaseModel):
    project_id: int
    content: str
    updated_at: str | None


class MemoryIn(_Strict):
    content: str = Field(max_length=2000)


class MemoryAppend(_Strict):
    text: str = Field(max_length=2000)


class MemoryProposalOut(BaseModel):
    proposal: str
    generated: bool
    based_on_chats: int
    model: str
    elapsed_ms: int


class ChatSource(BaseModel):
    n: int
    kind: Literal["project", "note", "action", "file", "web", "memory", "chat"]
    label: str
    ref_id: int | None = None
    project_id: int | None = None
    path: str | None = None
    url: str | None = None
    origin: str | None = None
    withheld: bool = False


class WebUse(BaseModel):
    requested: bool
    used: bool
    query: str | None
    errors: list[str]


class MessageMeta(BaseModel):
    sources: list[ChatSource]
    cited: list[int]
    grounded: bool
    web: WebUse
    model: str
    elapsed_ms: int


class ChatMessageIn(_Strict):
    content: str = Field(max_length=8000)
    web: bool = False  # off unless the user switches it on for this message


class ChatMessageOut(BaseModel):
    id: int
    conversation_id: int
    role: Literal["user", "assistant"]
    content: str
    meta: MessageMeta | None
    created_at: str


class ChatDetail(BaseModel):
    chat: ChatOut
    messages: list[ChatMessageOut]


# --- search ---
class SearchMatch(BaseModel):
    kind: Literal["project", "note", "action"]
    ref_id: int
    snippet: str


class SearchResult(BaseModel):
    project: ProjectOut
    matches: list[SearchMatch]
