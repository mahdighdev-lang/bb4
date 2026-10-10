import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { Highlight } from "../highlight";
import type { SearchResult } from "../types";

interface Props {
  onSelect: (projectId: number) => void;
  debounceMs?: number;
}

export function CommandBar({ onSelect, debounceMs = 200 }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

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

  // Debounced search; superseded requests are aborted so stale results
  // can never overwrite newer ones.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .search(q, controller.signal)
        .then((r) => {
          setResults(r);
          setActive(0);
          setError(null);
        })
        .catch((e: unknown) => {
          if (e instanceof DOMException && e.name === "AbortError") return;
          setResults([]);
          setError(e instanceof Error ? e.message : "Search failed");
        });
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, debounceMs]);

  const choose = (r: SearchResult | undefined) => {
    if (!r) return;
    onSelect(r.project.id);
    setQuery("");
    setResults([]);
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      choose(results[active]);
    } else if (e.key === "Escape") {
      setQuery("");
      setOpen(false);
      inputRef.current?.blur();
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
        aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
        placeholder="Search projects, notes, actions…  (Ctrl+K)"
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
          {!error && results.length === 0 && (
            <li className="results-message">No matches</li>
          )}
          {results.map((r, i) => (
            <li
              key={r.project.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus so blur doesn't close first
                choose(r);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="result-name">{r.project.name}</span>
              <span className={`badge status-${r.project.status}`}>{r.project.status}</span>
              {r.matches
                .filter((m) => m.kind !== "project")
                .slice(0, 2)
                .map((m) => (
                  <div key={`${m.kind}-${m.ref_id}`} className="result-snippet">
                    <em>{m.kind}</em> <Highlight text={m.snippet} />
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
