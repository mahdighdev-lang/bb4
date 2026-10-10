# 0004 — Local file indexing and folder permissions

**Status:** accepted

## Decision
- **Explicit grants only.** BB4 reads files solely from folders the user adds
  through the UI (`granted_folders`). Nothing is read at grant time; a scan is a
  separate, visible action (the UI scans right after the user confirms).
- **Read-only.** The scanner never writes, renames or deletes inside a granted
  folder, never follows symlinks/junctions, and never leaves the granted tree.
  Revoking a grant deletes only BB4's index rows.
- **Guardrails on what can be granted** (`bb4/files/policy.py`): absolute local
  paths only; no drive roots, UNC paths, the user's whole home folder,
  `AppData`, Windows/Program Files/ProgramData, or BB4's own `data/` directory;
  no overlapping or duplicate grants.
- **Guardrails on what is indexed:** text-like extensions only (allow-list),
  max 1 MB per file and 200k indexed characters, binary files skipped, hidden
  and dependency directories skipped, and files whose names look like secrets
  (`.env`, `*.pem`, `*.key`, `*credential*`, `*secret*`, `id_rsa*` ...) are
  never opened.
- **Caps:** 20,000 files and 60 seconds per scan. A scan cut short by a cap or an
  unreachable folder never deletes existing index entries.
- **Incremental:** unchanged files (same size + mtime) are not re-read; removed
  or no-longer-eligible files are dropped.
- **Search:** one FTS5 table (`file_index`) whose rowid equals
  `indexed_files.id`, so deletes are O(log n). All query words must occur in the
  same file; path matches rank above content matches. Same query sanitising as
  project search.
- **Opening a file is out of scope** (OS automation): selecting a file result
  copies its path.
- Domain exceptions moved to `bb4/errors.py` to keep layers free of import
  cycles; `ConflictError` maps to HTTP 409.

## Consequences
- The index holds a **copy of indexed text inside the SQLite database**, and
  therefore inside pre-migration backups in `data/backups/`. The database is not
  encrypted. Revoking a grant removes the live index but not older backup files.
- Scans are synchronous in the request; a very large folder blocks that request
  until a cap is hit (then reports `truncated`).
- Indexing is on demand; changes on disk appear after the next scan.
