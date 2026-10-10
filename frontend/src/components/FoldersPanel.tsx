import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { Folder, Project, ScanReport } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function summary(r: ScanReport): string {
  const parts = [`${r.added} added`, `${r.updated} updated`, `${r.removed} removed`, `${r.unchanged} unchanged`];
  const skipped: string[] = [];
  if (r.skipped_secret) skipped.push(`${r.skipped_secret} secret-looking`);
  if (r.skipped_large) skipped.push(`${r.skipped_large} too large`);
  if (r.skipped_binary) skipped.push(`${r.skipped_binary} binary`);
  if (r.skipped_links) skipped.push(`${r.skipped_links} links`);
  let text = parts.join(", ");
  if (skipped.length) text += `; skipped ${skipped.join(", ")}`;
  if (r.truncated) text += ". Scan stopped early (limit reached); index kept as is.";
  if (r.errors.length) text += `. ${r.errors.length} file(s) could not be read.`;
  return text;
}

export function FoldersPanel({ projects }: { projects: Project[] }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [confirmGrant, setConfirmGrant] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<Folder | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [reports, setReports] = useState<Record<number, ScanReport>>({});

  // Refreshing the list must not clear an error from the action that triggered
  // it (e.g. a failed scan); errors are cleared when the user acts again.
  const load = useCallback(async () => {
    try {
      setFolders(await api.listFolders());
    } catch (e) {
      setError(message(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setBusyFor = (id: number, on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const scan = async (id: number) => {
    setBusyFor(id, true);
    setError(null);
    try {
      const report = await api.scanFolder(id);
      setReports((r) => ({ ...r, [id]: report }));
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusyFor(id, false);
      await load();
    }
  };

  const grant = async (folderPath: string) => {
    setError(null);
    try {
      const folder = await api.grantFolder(folderPath);
      setPath("");
      await load();
      await scan(folder.id); // the user just confirmed reading it
    } catch (e) {
      setError(message(e));
    } finally {
      setConfirmGrant(null);
    }
  };

  return (
    <main className="detail">
      <h2 className="page-title">Folders BB4 may read</h2>
      <p className="muted">
        BB4 only reads the folders you share here, and only plain-text files. Your files are
        never changed, moved or deleted.
      </p>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) setConfirmGrant(path.trim());
        }}
      >
        <input
          aria-label="Folder path"
          placeholder="Full folder path, e.g. E:\Documents\Rocket"
          value={path}
          maxLength={1000}
          onChange={(e) => setPath(e.target.value)}
        />
        <button type="submit" disabled={!path.trim()}>
          Grant access…
        </button>
      </form>

      {loaded && folders.length === 0 && (
        <p className="empty">You haven&apos;t shared any folders yet.</p>
      )}
      <ul className="folders">
        {folders.map((f) => (
          <li key={f.id}>
            <div className="folder-path">{f.path}</div>
            <div className="muted">
              {f.file_count} file(s) indexed ·{" "}
              {f.last_scanned_at
                ? `scanned ${new Date(f.last_scanned_at).toLocaleString()}`
                : "not scanned yet"}
            </div>
            {reports[f.id] && (
              <div className="muted" role="status">
                {summary(reports[f.id])}
              </div>
            )}
            <div className="row">
              <label>
                Project{" "}
                <select
                  aria-label={`Project for ${f.path}`}
                  value={f.project_id ?? ""}
                  onChange={(e) =>
                    void api
                      .linkFolder(f.id, e.target.value === "" ? null : Number(e.target.value))
                      .then(load)
                      .catch((err: unknown) => setError(message(err)))
                  }
                >
                  <option value="">none</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="spacer" />
              <button disabled={busy.has(f.id)} onClick={() => void scan(f.id)}>
                {busy.has(f.id) ? "Scanning…" : "Scan now"}
              </button>
              <button className="danger" onClick={() => setConfirmRevoke(f)}>
                Stop access…
              </button>
            </div>
          </li>
        ))}
      </ul>

      {confirmGrant && (
        <ConfirmDialog
          title="Grant access to this folder?"
          message={`BB4 will read the plain-text files in ${confirmGrant} and its subfolders and keep their contents in its local search index. Anything that looks like a secret (.env files, keys, credentials) and any links are skipped, and your files are never changed. You can stop access whenever you like.`}
          confirmLabel="Grant and scan"
          onCancel={() => setConfirmGrant(null)}
          onConfirm={() => void grant(confirmGrant)}
        />
      )}
      {confirmRevoke && (
        <ConfirmDialog
          title="Stop access to this folder?"
          message={`BB4 will forget the ${confirmRevoke.file_count} indexed file(s) from ${confirmRevoke.path}. Nothing on disk is changed. One thing to know: older backup copies of BB4's database in data/backups may still contain the indexed text.`}
          confirmLabel="Stop access"
          onCancel={() => setConfirmRevoke(null)}
          onConfirm={async () => {
            const id = confirmRevoke.id;
            setConfirmRevoke(null);
            try {
              await api.revokeFolder(id);
              setReports(({ [id]: _gone, ...rest }) => rest);
            } catch (e) {
              setError(message(e));
            }
            await load();
          }}
        />
      )}
    </main>
  );
}
