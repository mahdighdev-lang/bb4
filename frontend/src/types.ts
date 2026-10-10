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

export interface ContextSource {
  n: number;
  kind: "project" | "note" | "action";
  ref_id: number;
  label: string;
}

export interface AiSummary {
  summary: string;
  cited: number[];
  sources: ContextSource[];
  omitted: number;
  model: string;
  elapsed_ms: number;
}

export interface AiSuggestion {
  title: string;
  why: string;
  sources: number[];
}

export interface AiSuggestions {
  suggestions: AiSuggestion[];
  sources: ContextSource[];
  omitted: number;
  model: string;
  elapsed_ms: number;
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
