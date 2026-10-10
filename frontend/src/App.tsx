import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { CommandBar } from "./components/CommandBar";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ProjectDetail } from "./components/ProjectDetail";
import { ProjectList } from "./components/ProjectList";
import type { Project, Status } from "./types";

/** Selected project lives in the URL hash (#/projects/3) so reload keeps it. */
function readHash(): number | null {
  const m = /^#\/projects\/(\d+)$/.exec(window.location.hash);
  return m ? Number(m[1]) : null;
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [selectedId, setSelectedId] = useState<number | null>(readHash);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setSelectedId(readHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Unsaved input in the open project. Navigating away asks first.
  const dirty = useRef(false);
  const setDirty = useCallback((d: boolean) => {
    dirty.current = d;
  }, []);
  const [pendingId, setPendingId] = useState<number | null | undefined>(undefined);

  const go = useCallback((id: number | null) => {
    window.location.hash = id === null ? "" : `#/projects/${id}`;
    setSelectedId(id);
  }, []);

  const select = useCallback(
    (id: number | null) => {
      if (dirty.current && id !== selectedId) setPendingId(id);
      else go(id);
    },
    [go, selectedId],
  );

  // Closing/reloading the tab with unsaved input triggers the browser prompt.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setProjects(await api.listProjects(filter === "all" ? undefined : filter));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load projects");
    }
  }, [filter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="app">
      <header>
        <h1>BB4</h1>
        <CommandBar onSelect={select} />
      </header>
      {error && (
        <p role="alert" className="error banner">
          {error}
        </p>
      )}
      <div className="layout">
        <ProjectList
          projects={projects}
          selectedId={selectedId}
          filter={filter}
          onFilter={setFilter}
          onSelect={select}
          onCreate={async (name) => {
            const p = await api.createProject(name);
            await refresh();
            select(p.id); // asks first if the open project has unsaved input
          }}
        />
        {selectedId === null ? (
          <main className="detail empty">Select a project, or press Ctrl+K to search.</main>
        ) : (
          <ProjectDetail
            key={selectedId}
            projectId={selectedId}
            onChanged={() => void refresh()}
            onDirtyChange={setDirty}
            onDeleted={() => {
              go(null);
              void refresh();
            }}
          />
        )}
      </div>
      {pendingId !== undefined && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          message="You have unsaved edits in this project. Leaving now will lose them."
          confirmLabel="Discard changes"
          onCancel={() => setPendingId(undefined)}
          onConfirm={() => {
            dirty.current = false;
            go(pendingId);
            setPendingId(undefined);
          }}
        />
      )}
    </div>
  );
}
