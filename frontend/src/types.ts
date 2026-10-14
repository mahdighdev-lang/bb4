export const STATUSES = ["active", "paused", "completed", "archived"] as const;
export type Status = (typeof STATUSES)[number];

export interface Project {
  id: number;
  name: string;
  description: string;
  status: Status;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: number;
  project_id: number;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface NextAction {
  id: number;
  project_id: number;
  title: string;
  done: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Folder {
  id: number;
  path: string;
  project_id: number | null;
  created_at: string;
  last_scanned_at: string | null;
  file_count: number;
}

export interface ScanReport {
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped_large: number;
  skipped_binary: number;
  skipped_links: number;
  skipped_secret: number;
  truncated: boolean;
  errors: string[];
  files_indexed: number;
}

export interface FileHit {
  file_id: number;
  folder_id: number;
  rel_path: string;
  path: string;
  project_id: number | null;
  snippet: string;
}

export interface LLMStatus {
  provider: string;
  base_url: string;
  reachable: boolean;
  model: string;
  model_installed: boolean;
  installed_models: string[];
  error: string | null;
}

export interface CodeModelStatus {
  /** null when coding questions use the main model. */
  model: string | null;
  enabled: boolean;
  installed: boolean;
}

export interface VoiceStatus {
  available: boolean;
  model: string;
  engine_installed: boolean;
  model_downloaded: boolean;
  error: string | null;
}

export interface TtsVoice {
  id: string;
  engine: string;
  label: string;
}

export interface TtsStatus {
  available: boolean;
  voices: TtsVoice[];
  current: string | null;
  error: string | null;
}

export interface Transcript {
  text: string;
  duration_s: number;
  elapsed_ms: number;
  model: string;
}

export interface Chat {
  id: number;
  title: string;
  project_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ChatSource {
  n: number;
  kind: "project" | "note" | "action" | "file" | "web" | "memory" | "chat";
  label: string;
  ref_id: number | null;
  project_id: number | null;
  path: string | null;
  url: string | null;
  origin: string | null;
  /** Looked like instructions to an AI, so it was not shown to the model. */
  withheld?: boolean;
}

export interface ProjectMemory {
  project_id: number;
  content: string;
  updated_at: string | null;
}

export interface MemoryProposal {
  proposal: string;
  /** false: BB4 answered itself; no model was used. */
  generated: boolean;
  based_on_chats: number;
  model: string;
  elapsed_ms: number;
}

export interface ChatMeta {
  sources: ChatSource[];
  cited: number[];
  grounded: boolean;
  web: { requested: boolean; used: boolean; query: string | null; errors: string[] };
  model: string;
  elapsed_ms: number;
  /** The model hit its length limit; the answer is cut off. */
  truncated?: boolean;
  /** "code" when the coding model answered a programming request. */
  mode?: "chat" | "code";
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  role: "user" | "assistant";
  content: string;
  meta: ChatMeta | null;
  created_at: string;
}

export interface SearchMatch {
  kind: "project" | "note" | "action";
  ref_id: number;
  snippet: string;
}

export interface SearchResult {
  project: Project;
  matches: SearchMatch[];
}
