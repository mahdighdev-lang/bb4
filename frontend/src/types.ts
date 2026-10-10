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

export interface SearchMatch {
  kind: "project" | "note" | "action";
  ref_id: number;
  snippet: string;
}

export interface SearchResult {
  project: Project;
  matches: SearchMatch[];
}
