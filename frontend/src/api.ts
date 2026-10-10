import type {
  Chat, ChatMessage, FileHit, Folder, LLMStatus, NextAction, Note,
  MemoryProposal, Project, ProjectMemory, ScanReport, SearchResult, Status, Transcript,
  TtsStatus, VoiceStatus,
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

/** Binary response (audio). Same error handling as `request`. */
async function requestBlob(path: string, init?: RequestInit): Promise<Blob> {
  return (await send(path, init)).blob();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, init);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

async function send(path: string, init?: RequestInit): Promise<Response> {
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
  return res;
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
  /** `projectId` null creates a General chat. */
  createChat: (projectId: number | null = null) =>
    request<Chat>("/chats", json("POST", { project_id: projectId })),
  moveChat: (id: number, projectId: number | null) =>
    request<Chat>(`/chats/${id}`, json("PATCH", { project_id: projectId })),
  getMemory: (projectId: number) => request<ProjectMemory>(`/projects/${projectId}/memory`),
  saveMemory: (projectId: number, content: string) =>
    request<ProjectMemory>(`/projects/${projectId}/memory`, json("PUT", { content })),
  rememberLine: (projectId: number, text: string) =>
    request<ProjectMemory>(`/projects/${projectId}/memory/append`, json("POST", { text })),
  /** A draft only: nothing is saved until the user saves it. */
  suggestMemory: (projectId: number, signal?: AbortSignal) =>
    request<MemoryProposal>(`/projects/${projectId}/memory/suggest`, { method: "POST", signal }),
  getChat: (id: number) => request<{ chat: Chat; messages: ChatMessage[] }>(`/chats/${id}`),
  /** Deletes the conversation only (never projects or files). */
  deleteChat: (id: number) => request<void>(`/chats/${id}?confirm=true`, { method: "DELETE" }),
  /** `web` must be true only when the user switched it on for this message. */
  sendMessage: (id: number, content: string, web: boolean, signal?: AbortSignal) =>
    request<ChatMessage>(`/chats/${id}/messages`, { ...json("POST", { content, web }), signal }),

  /** Like sendMessage, but `onDelta` receives the answer as it is written. Resolves with
   *  the saved message. Falls back to a plain JSON reply if the server doesn't stream. */
  streamMessage: async (
    id: number,
    content: string,
    web: boolean,
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<ChatMessage> => {
    const res = await send(`/chats/${id}/messages`, {
      ...json("POST", { content, web }),
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      signal,
    });
    const type = res.headers?.get("content-type") ?? "";
    if (!type.includes("ndjson") || !res.body) return (await res.json()) as ChatMessage;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const handle = (line: string): ChatMessage | null => {
      if (!line.trim()) return null;
      const ev = JSON.parse(line) as
        | { type: "delta"; text: string }
        | { type: "done"; message: ChatMessage }
        | { type: "error"; detail: string };
      if (ev.type === "delta") onDelta(ev.text);
      else if (ev.type === "error") throw new ApiError(502, ev.detail);
      else return ev.message;
      return null;
    };
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const message = handle(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        if (message) return message;
      }
      if (done) break;
    }
    const last = handle(buffer);
    if (last) return last;
    throw new ApiError(0, "The answer was cut off before it finished. Please try again.");
  },

  ttsStatus: () => request<TtsStatus>("/voice/tts/status"),
  chooseVoice: (voice: string) => request<TtsStatus>("/voice/tts/voice", json("PUT", { voice })),
  /** Synthesised locally; returns a WAV. `voice` overrides the saved choice (previews). */
  speakAudio: (text: string, voice?: string, signal?: AbortSignal) =>
    requestBlob("/voice/speak", { ...json("POST", voice ? { text, voice } : { text }), signal }),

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
