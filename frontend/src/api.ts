import type {
  AiSuggestions, AiSummary, Chat, ChatMessage, FileHit, Folder, LLMStatus, NextAction, Note,
  Project, ScanReport, SearchResult, Status, Transcript, VoiceStatus,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** FastAPI's `detail` is a string for our errors, a list for schema errors. */
function describe(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((d) => (d && typeof d === "object" && "msg" in d ? String(d.msg) : null))
      .filter(Boolean);
    if (msgs.length) return msgs.join("; ");
  }
  return fallback;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      // Callers sending non-JSON bodies (audio) pass their own headers.
      headers: init?.headers ?? (init?.body ? { "Content-Type": "application/json" } : undefined),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "Cannot reach the BB4 backend. Is it running?");
  }
  if (!res.ok) {
    let detail: unknown;
    try {
      detail = (await res.json()).detail;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, describe(detail, `Request failed (${res.status})`));
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const api = {
  listProjects: (status?: Status) =>
    request<Project[]>(`/projects${status ? `?status=${status}` : ""}`),
  getProject: (id: number) => request<Project>(`/projects/${id}`),
  createProject: (name: string, description = "") =>
    request<Project>("/projects", json("POST", { name, description })),
  updateProject: (id: number, fields: Partial<Pick<Project, "name" | "description" | "status">>) =>
    request<Project>(`/projects/${id}`, json("PATCH", fields)),
  /** Irreversible (a snapshot is kept server-side). Call only after confirmation. */
  deleteProject: (id: number) =>
    request<void>(`/projects/${id}?confirm=true`, { method: "DELETE" }),

  listNotes: (projectId: number) => request<Note[]>(`/projects/${projectId}/notes`),
  addNote: (projectId: number, body: string) =>
    request<Note>(`/projects/${projectId}/notes`, json("POST", { body })),
  updateNote: (id: number, body: string) =>
    request<Note>(`/notes/${id}`, json("PATCH", { body })),
  deleteNote: (id: number) => request<void>(`/notes/${id}`, { method: "DELETE" }),

  listActions: (projectId: number) => request<NextAction[]>(`/projects/${projectId}/actions`),
  addAction: (projectId: number, title: string) =>
    request<NextAction>(`/projects/${projectId}/actions`, json("POST", { title })),
  updateAction: (id: number, fields: { title?: string; done?: boolean }) =>
    request<NextAction>(`/actions/${id}`, json("PATCH", fields)),
  deleteAction: (id: number) => request<void>(`/actions/${id}`, { method: "DELETE" }),

  search: (q: string, signal?: AbortSignal) =>
    request<SearchResult[]>(`/search?q=${encodeURIComponent(q)}&limit=8`, { signal }),
  searchFiles: (q: string, signal?: AbortSignal) =>
    request<FileHit[]>(`/files/search?q=${encodeURIComponent(q)}&limit=5`, { signal }),

  listChats: () => request<Chat[]>("/chats"),
  createChat: () => request<Chat>("/chats", json("POST", {})),
  getChat: (id: number) => request<{ chat: Chat; messages: ChatMessage[] }>(`/chats/${id}`),
  /** Deletes the conversation only (never projects or files). */
  deleteChat: (id: number) => request<void>(`/chats/${id}?confirm=true`, { method: "DELETE" }),
  /** `web` must be true only when the user switched it on for this message. */
  sendMessage: (id: number, content: string, web: boolean, signal?: AbortSignal) =>
    request<ChatMessage>(`/chats/${id}/messages`, { ...json("POST", { content, web }), signal }),

  voiceStatus: () => request<VoiceStatus>("/voice/status"),
  /** Sends a recording to the LOCAL speech engine; returns the text only. */
  transcribe: (audio: Blob, signal?: AbortSignal) =>
    request<Transcript>("/voice/transcribe", {
      method: "POST",
      body: audio,
      headers: { "Content-Type": audio.type || "audio/webm" },
      signal,
    }),

  llmStatus: () => request<LLMStatus>("/llm/status"),
  chooseModel: (model: string) => request<LLMStatus>("/llm/model", json("PUT", { model })),
  /** Read-only: returns text; nothing is created or changed. */
  summarize: (projectId: number, signal?: AbortSignal) =>
    request<AiSummary>(`/projects/${projectId}/ai/summary`, { method: "POST", signal }),
  /** Proposals only; the user adds one via addAction. */
  suggestActions: (projectId: number, signal?: AbortSignal) =>
    request<AiSuggestions>(`/projects/${projectId}/ai/suggestions`, { method: "POST", signal }),

  listFolders: () => request<Folder[]>("/folders"),
  /** Records permission only; nothing is read until a scan. */
  grantFolder: (path: string, projectId: number | null = null) =>
    request<Folder>("/folders", json("POST", { path, project_id: projectId })),
  linkFolder: (id: number, projectId: number | null) =>
    request<Folder>(`/folders/${id}`, json("PATCH", { project_id: projectId })),
  /** Removes access and the index; the files on disk are never touched. */
  revokeFolder: (id: number) => request<void>(`/folders/${id}`, { method: "DELETE" }),
  scanFolder: (id: number) => request<ScanReport>(`/folders/${id}/scan`, { method: "POST" }),
};
