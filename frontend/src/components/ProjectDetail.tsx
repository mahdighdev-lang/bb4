import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { STATUSES, type NextAction, type Note, type Project, type Status } from "../types";
import { AssistantPanel } from "./AssistantPanel";
import { ProjectMemoryPanel } from "./ProjectMemoryPanel";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  projectId: number;
  /** Called after any change so the sidebar can refresh (name, order, status). */
  onChanged: () => void;
  onDeleted: () => void;
  /** Reports whether there is unsaved input (must be a stable function). */
  onDirtyChange?: (dirty: boolean) => void;
}

interface Undo {
  label: string;
  restore: () => Promise<unknown>;
}

const UNDO_WINDOW_MS = 8000;

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function ProjectDetail({ projectId, onChanged, onDeleted, onDirtyChange }: Props) {
  const [project, setProject] = useState<Project | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [actions, setActions] = useState<NextAction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [newNote, setNewNote] = useState("");
  const [newAction, setNewAction] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);

  const fieldsDirty =
    project !== null &&
    (name !== project.name || description !== project.description || status !== project.status);
  const isDirty = fieldsDirty || newNote.trim() !== "" || newAction.trim() !== "";

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // The undo offer disappears on its own.
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), UNDO_WINDOW_MS);
    return () => clearTimeout(t);
  }, [undo]);

  const adopt = (p: Project) => {
    setProject(p);
    setName(p.name);
    setDescription(p.description);
    setStatus(p.status);
  };

  const load = useCallback(async () => {
    try {
      const [p, n, a] = await Promise.all([
        api.getProject(projectId),
        api.listNotes(projectId),
        api.listActions(projectId),
      ]);
      adopt(p);
      setNotes(n);
      setActions(a);
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  /** Run a mutation, then refresh; surface failures instead of swallowing. */
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    try {
      await fn();
      after?.();
      await load();
      onChanged();
    } catch (e) {
      setError(message(e));
    }
  };

  if (loading) return <main className="detail">Loading…</main>;
  if (!project) {
    return (
      <main className="detail">
        <p role="alert" className="error">
          {error ?? "Project not found."}
        </p>
      </main>
    );
  }

  const dirty = fieldsDirty;

  return (
    <main className="detail">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <section aria-label="Project details">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => adopt(await api.updateProject(project.id, { name, description, status })));
          }}
        >
          <input
            aria-label="Project name"
            className="title-input"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
          <textarea
            aria-label="Project description"
            placeholder="Description"
            value={description}
            maxLength={5000}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="row">
            <label>
              Status{" "}
              <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={!dirty || !name.trim()}>
              Save changes
            </button>
            <span className="spacer" />
            <button type="button" className="danger" onClick={() => setConfirmingDelete(true)}>
              Delete project…
            </button>
          </div>
        </form>
      </section>

      <AssistantPanel
        key={project.id}
        projectId={project.id}
        onAddAction={async (title) => {
          await api.addAction(project.id, title);
          await load();
          onChanged();
        }}
      />

      <ProjectMemoryPanel key={`memory-${project.id}`} projectId={project.id} />

      <section aria-label="Next actions">
        <h2>Next actions</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (newAction.trim())
              void run(() => api.addAction(project.id, newAction.trim()), () => setNewAction(""));
          }}
        >
          <input
            aria-label="New next action"
            placeholder="What's the next step?"
            value={newAction}
            maxLength={500}
            onChange={(e) => setNewAction(e.target.value)}
          />
          <button type="submit" disabled={!newAction.trim()}>
            Add action
          </button>
        </form>
        {actions.length === 0 && <p className="empty">No next actions yet.</p>}
        <ul className="items">
          {actions.map((a) => (
            <li key={a.id} className={a.done ? "done" : undefined}>
              <label>
                <input
                  type="checkbox"
                  checked={a.done}
                  onChange={(e) => void run(() => api.updateAction(a.id, { done: e.target.checked }))}
                />
                <span>{a.title}</span>
              </label>
              <button
                className="link"
                aria-label={`Delete action ${a.title}`}
                onClick={() =>
                  void run(
                    () => api.deleteAction(a.id),
                    () =>
                      setUndo({
                        label: `Deleted action “${a.title}”`,
                        restore: async () => {
                          const again = await api.addAction(project.id, a.title);
                          if (a.done) await api.updateAction(again.id, { done: true });
                        },
                      }),
                  )
                }
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Notes">
        <h2>Notes</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newNote.trim())
              void run(() => api.addNote(project.id, newNote.trim()), () => setNewNote(""));
          }}
        >
          <textarea
            aria-label="New note"
            placeholder="Write a note…"
            value={newNote}
            maxLength={20000}
            rows={3}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <button type="submit" disabled={!newNote.trim()}>
            Add note
          </button>
        </form>
        {notes.length === 0 && <p className="empty">No notes yet.</p>}
        <ul className="items notes">
          {notes.map((n) => (
            <NoteItem
              key={n.id}
              note={n}
              onSave={(body) => run(() => api.updateNote(n.id, body))}
              onDelete={() =>
                run(
                  () => api.deleteNote(n.id),
                  () =>
                    setUndo({
                      label: "Deleted note",
                      restore: () => api.addNote(project.id, n.body),
                    }),
                )
              }
            />
          ))}
        </ul>
      </section>

      {undo && (
        <div role="status" className="undo">
          <span>{undo.label}.</span>
          <button
            onClick={() => {
              const pending = undo;
              setUndo(null);
              void run(pending.restore);
            }}
          >
            Undo
          </button>
        </div>
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title={`Delete “${project.name}”?`}
          message={`This will permanently delete the project along with its ${notes.length} note(s) and ${actions.length} next action(s). A backup copy is saved in data/deleted/, just in case.`}
          confirmLabel="Delete project"
          busy={deleting}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={async () => {
            setDeleting(true);
            try {
              await api.deleteProject(project.id);
              setConfirmingDelete(false);
              onDeleted();
            } catch (e) {
              setConfirmingDelete(false);
              setError(message(e));
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}
    </main>
  );
}

function NoteItem({
  note,
  onSave,
  onDelete,
}: {
  note: Note;
  onSave: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note.body);

  if (editing) {
    return (
      <li>
        <textarea
          aria-label="Edit note"
          value={body}
          rows={3}
          maxLength={20000}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="row">
          <button
            disabled={!body.trim()}
            onClick={async () => {
              await onSave(body.trim());
              setEditing(false);
            }}
          >
            Save
          </button>
          <button
            onClick={() => {
              setBody(note.body);
              setEditing(false);
            }}
          >
            Cancel
          </button>
        </div>
      </li>
    );
  }
  return (
    <li>
      <p className="note-body">{note.body}</p>
      <div className="row meta">
        <time dateTime={note.created_at}>{new Date(note.created_at).toLocaleString()}</time>
        <button className="link" onClick={() => setEditing(true)}>
          Edit
        </button>
        <button className="link" onClick={() => void onDelete()}>
          Delete
        </button>
      </div>
    </li>
  );
}
