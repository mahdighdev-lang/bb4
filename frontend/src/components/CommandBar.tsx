import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { Highlight } from "../highlight";
import type { FileHit, SearchResult } from "../types";

interface Props {
  onSelect: (projectId: number) => void;
  debounceMs?: number;
}

type Item = { type: "project"; result: SearchResult } | { type: "file"; hit: FileHit };

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export function CommandBar({ onSelect, debounceMs = 200 }: Props) {
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<SearchResult[]>([]);
  const [files, setFiles] = useState<FileHit[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const items = useMemo<Item[]>(
    () => [
      ...projects.map((result): Item => ({ type: "project", result })),
      ...files.map((hit): Item => ({ type: "file", hit })),
    ],
    [projects, files],
  );

  // Ctrl/Cmd+K focuses the command bar from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Debounced search; superseded requests are aborted so stale results can
  // never overwrite newer ones. A file-search failure never hides project
  // results (files are a bonus; projects are the core).
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setProjects([]);
      setFiles([]);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      Promise.allSettled([api.search(q, controller.signal), api.searchFiles(q, controller.signal)])
        .then(([p, f]) => {
          if (controller.signal.aborted) return;
          if (p.status === "rejected") {
            if (isAbort(p.reason)) return;
            setProjects([]);
            setFiles([]);
            setError(p.reason instanceof Error ? p.reason.message : "Search failed");
            return;
          }
          setProjects(p.value);
          setFiles(f.status === "fulfilled" ? f.value : []);
          setActive(0);
          setError(null);
          setNotice(null);
        });
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, debounceMs]);

  const close = () => {
    setQuery("");
    setProjects([]);
    setFiles([]);
    setNotice(null);
    setOpen(false);
    inputRef.current?.blur();
  };

  const choose = async (item: Item | undefined) => {
    if (!item) return;
    if (item.type === "project") {
      onSelect(item.result.project.id);
      close();
      return;
    }
    // Opening files in other apps would be OS automation (out of scope):
    // copy the path so the user can open it themselves.
    try {
      await navigator.clipboard.writeText(item.hit.path);
      setNotice(`Path copied: ${item.hit.path}`);
    } catch {
      setNotice(`Path: ${item.hit.path}`);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      void choose(items[active]);
    } else if (e.key === "Escape") {
      close();
    }
  };

  const showPanel = open && query.trim() !== "";

  return (
    <div className="commandbar">
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label="Search projects"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
        placeholder="Search projects, notes, actions, files…  (Ctrl+K)"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        maxLength={200}
      />
      {showPanel && (
        <ul id={listId} role="listbox" className="results">
          {error && <li className="results-message error">{error}</li>}
          {!error && items.length === 0 && <li className="results-message">No matches</li>}
          {notice && <li className="results-message">{notice}</li>}
          {items.map((item, i) => {
            const common = {
              id: `${listId}-${i}`,
              role: "option" as const,
              "aria-selected": i === active,
              className: i === active ? "active" : undefined,
              onMouseDown: (e: React.MouseEvent) => {
                e.preventDefault(); // keep focus so blur doesn't close first
                void choose(item);
              },
              onMouseEnter: () => setActive(i),
            };
            if (item.type === "project") {
              const { project, matches } = item.result;
              return (
                <li key={`p-${project.id}`} {...common}>
                  <span className="result-name">{project.name}</span>
                  <span className={`badge status-${project.status}`}>{project.status}</span>
                  {matches
                    .filter((m) => m.kind !== "project")
                    .slice(0, 2)
                    .map((m) => (
                      <div key={`${m.kind}-${m.ref_id}`} className="result-snippet">
                        <em>{m.kind}</em> <Highlight text={m.snippet} />
                      </div>
                    ))}
                </li>
              );
            }
            const { hit } = item;
            return (
              <li key={`f-${hit.file_id}`} {...common}>
                <span className="result-name">{hit.rel_path}</span>
                <span className="badge">file</span>
                <div className="result-snippet">
                  <Highlight text={hit.snippet} />
                </div>
                <div className="result-snippet path">{hit.path} · Enter copies path</div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
