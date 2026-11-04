import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AssistantSettings } from "./components/AssistantSettings";
import { ChatView } from "./components/ChatView";
import { CommandBar } from "./components/CommandBar";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Eyes } from "./components/Eyes";
import { FoldersPanel } from "./components/FoldersPanel";
import { ProjectDetail } from "./components/ProjectDetail";
import { ProjectList } from "./components/ProjectList";
import type { Project, Status } from "./types";

/** The current screen lives in the URL hash so reload keeps it. */
type Route =
  | { view: "chat"; id: number | null; project?: number }
  | { view: "home" }
  | { view: "folders" }
  | { view: "assistant" }
  | { view: "project"; id: number };

/** Chat is the landing screen; "home" is the projects overview. */
function parseHash(): Route {
  const hash = window.location.hash;
  if (hash === "#/projects") return { view: "home" };
  if (hash === "#/folders") return { view: "folders" };
  if (hash === "#/assistant") return { view: "assistant" };
  const fresh = /^#\/chat\/new\/(\d+)$/.exec(hash);
  if (fresh) return { view: "chat", id: null, project: Number(fresh[1]) };
  const chat = /^#\/chat\/(\d+)$/.exec(hash);
  if (chat) return { view: "chat", id: Number(chat[1]) };
  const m = /^#\/projects\/(\d+)$/.exec(hash);
  return m ? { view: "project", id: Number(m[1]) } : { view: "chat", id: null };
}

function toHash(r: Route): string {
  if (r.view === "folders") return "#/folders";
  if (r.view === "assistant") return "#/assistant";
  if (r.view === "project") return `#/projects/${r.id}`;
  if (r.view === "home") return "#/projects";
  if (r.id !== null) return `#/chat/${r.id}`;
  return r.project !== undefined ? `#/chat/new/${r.project}` : "";
}

const sameRoute = (a: Route, b: Route) => toHash(a) === toHash(b);

type Theme = "system" | "light" | "dark";
const NEXT_THEME: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };

/** Appearance preference, remembered in this browser only. */
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const v = window.localStorage.getItem("bb4-theme");
      return v === "light" || v === "dark" ? v : "system";
    } catch {
      return "system";
    }
  });
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("bb4-theme", theme);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  }, [theme]);
  return [theme, setTheme];
}

function ThemeIcon({ theme }: { theme: Theme }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {theme === "light" ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </>
      ) : theme === "dark" ? (
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
      ) : (
        <>
          <rect x="3" y="4.5" width="18" height="12" rx="2" />
          <path d="M8.5 20h7M12 16.5V20" />
        </>
      )}
    </svg>
  );
}

/** The Projects page with nothing open: every project as a card. */
function ProjectsOverview({ projects, onSelect }: { projects: Project[]; onSelect: (id: number) => void }) {
  return (
    <main className="detail">
      <div className="overview-head">
        <h2 className="page-title">Projects</h2>
        <p className="muted">{projects.length} in all · Ctrl+K searches everything</p>
      </div>
      {projects.length === 0 ? (
        <p className="empty">No projects yet. Name your first one in the list on the left.</p>
      ) : (
        <ul className="overview">
          {projects.map((p) => (
            <li key={p.id}>
              <button onClick={() => onSelect(p.id)}>
                <span className="name">{p.name}</span>
                <span className={`badge status-${p.status}`}>{p.status}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [route, setRoute] = useState<Route>(parseHash);
  const [error, setError] = useState<string | null>(null);
  const selectedId = route.view === "project" ? route.id : null;
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Unsaved input in the open project. Navigating away asks first.
  const dirty = useRef(false);
  const setDirty = useCallback((d: boolean) => {
    dirty.current = d;
  }, []);
  const [pending, setPending] = useState<Route | null>(null);

  const go = useCallback((r: Route) => {
    window.location.hash = toHash(r);
    setRoute(r);
  }, []);

  const navigate = useCallback(
    (r: Route) => {
      if (dirty.current && !sameRoute(r, route)) setPending(r);
      else go(r);
    },
    [go, route],
  );

  const selectProject = useCallback(
    (id: number) => navigate({ view: "project", id }),
    [navigate],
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
        <h1>
          <span className="brand-mark">
            <Eyes size={26} />
          </span>
          BB4
        </h1>
        <nav className="topnav" aria-label="Main">
          <button
            className="link"
            aria-current={route.view === "chat" ? "page" : undefined}
            onClick={() => navigate({ view: "chat", id: null })}
          >
            Chat
          </button>
          <button
            className="link"
            aria-current={
              route.view === "home" || route.view === "project" ? "page" : undefined
            }
            onClick={() => navigate({ view: "home" })}
          >
            Projects
          </button>
          <button
            className="link"
            aria-current={route.view === "folders" ? "page" : undefined}
            onClick={() => navigate({ view: "folders" })}
          >
            Folders
          </button>
          <button
            className="link"
            aria-current={route.view === "assistant" ? "page" : undefined}
            onClick={() => navigate({ view: "assistant" })}
          >
            Assistant
          </button>
        </nav>
        <CommandBar onSelect={selectProject} />
        <button
          className="theme-toggle"
          onClick={() => setTheme(NEXT_THEME[theme])}
          title={`Appearance: ${theme} (click to switch between system, light and dark)`}
        >
          <span className="visually-hidden">Theme: {theme}</span>
          <ThemeIcon theme={theme} />
        </button>
      </header>
      {error && (
        <p role="alert" className="error banner">
          {error}
        </p>
      )}
      {/* the projects list is only beside the projects; chat has its own list, and the
          Folders and Assistant pages get the whole width */}
      <div className={route.view === "home" || route.view === "project" ? "layout" : "layout no-sidebar"}>
        <ProjectList
          projects={projects}
          selectedId={selectedId}
          filter={filter}
          onFilter={setFilter}
          onSelect={selectProject}
          onCreate={async (name) => {
            const p = await api.createProject(name);
            await refresh();
            selectProject(p.id); // asks first if the open project has unsaved input
          }}
        />
        {route.view === "chat" ? (
          <ChatView
            chatId={route.id}
            newChatProjectId={route.project ?? null}
            projects={projects}
            onOpenChat={(id, project) =>
              navigate({ view: "chat", id, ...(project !== undefined ? { project } : {}) })
            }
          />
        ) : route.view === "folders" ? (
          <FoldersPanel projects={projects} />
        ) : route.view === "assistant" ? (
          <AssistantSettings />
        ) : route.view === "home" ? (
          <ProjectsOverview projects={projects} onSelect={selectProject} />
        ) : (
          <ProjectDetail
            key={route.id}
            projectId={route.id}
            onChanged={() => void refresh()}
            onDirtyChange={setDirty}
            onDeleted={() => {
              go({ view: "home" });
              void refresh();
            }}
          />
        )}
      </div>
      {pending !== null && (
        <ConfirmDialog
          title="Discard unsaved changes?"
          message="You have unsaved edits in this project. Leaving now will lose them."
          confirmLabel="Discard changes"
          onCancel={() => setPending(null)}
          onConfirm={() => {
            dirty.current = false;
            go(pending);
            setPending(null);
          }}
        />
      )}
    </div>
  );
}
