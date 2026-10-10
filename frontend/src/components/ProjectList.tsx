import { useState } from "react";
import { STATUSES, type Project, type Status } from "../types";

interface Props {
  projects: Project[];
  selectedId: number | null;
  filter: Status | "all";
  onFilter: (f: Status | "all") => void;
  onSelect: (id: number) => void;
  onCreate: (name: string) => Promise<void>;
}

export function ProjectList({ projects, selectedId, filter, onFilter, onSelect, onCreate }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(name.trim());
      setName("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <nav className="sidebar" aria-label="Projects">
      <form onSubmit={submit} className="new-project">
        <input
          aria-label="New project name"
          placeholder="New project…"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.trim() || busy}>
          Add
        </button>
      </form>

      <label className="filter">
        Show{" "}
        <select value={filter} onChange={(e) => onFilter(e.target.value as Status | "all")}>
          <option value="all">all</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      {projects.length === 0 ? (
        <p className="empty">No projects yet. Add your first one above.</p>
      ) : (
        <ul>
          {projects.map((p) => (
            <li key={p.id}>
              <button
                className={p.id === selectedId ? "project selected" : "project"}
                aria-current={p.id === selectedId ? "page" : undefined}
                onClick={() => onSelect(p.id)}
              >
                <span>{p.name}</span>
                <span className={`badge status-${p.status}`}>{p.status}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
