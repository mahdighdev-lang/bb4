# BB4

Local-first personal AI desktop assistant for Windows. Runs as a local web app
(FastAPI + SQLite backend, React + TypeScript frontend). The backend listens on
`127.0.0.1` only.

**Status:** Milestone 1 (projects, notes, actions, search, API, UI) complete.
Milestone 2 (local file indexing with explicit folder permissions) complete,
awaiting review. See `docs/decisions/` and `docs/limitations.md`.

## Setup (backend)

Requires Python 3.11+.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest
```

## Searching your files

Open **Folders** in the header, paste a folder path and confirm. BB4 then
indexes plain-text files there (read-only) and they show up in the command bar
(Ctrl+K) under your projects. Selecting a file result copies its path.
Secret-looking files (`.env`, keys, credentials), links, binaries and
dependency folders are skipped. **Stop access** removes the index; your files
are never modified. See `docs/decisions/0004-file-indexing.md` for the rules and
`docs/limitations.md` for caveats (notably: indexed text is stored in the local
database and its backups).

## Run the whole app (one process)

```powershell
cd frontend
npm install
npm run build                         # once, and after UI changes
cd ..\backend
.\.venv\Scripts\python -m bb4         # UI + API at http://127.0.0.1:8000
```

### Restoring a deleted project

Deleting a project saves a JSON snapshot in `data/deleted/`. To bring one back
(as a new project; nothing existing is overwritten):

```powershell
cd backend
.\.venv\Scripts\python -m bb4 restore ..\data\deleted\project-3-20261010T072008435977.json
```

## Development setup (frontend with hot reload)

Requires Node 20+. In two terminals:

```powershell
# 1. API (http://127.0.0.1:8000)
cd backend
.\.venv\Scripts\python -m bb4

# 2. UI (http://127.0.0.1:5173, proxies /api to the backend)
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Press **Ctrl+K** to search. Frontend checks:
`npm test`, `npm run typecheck`, `npm run build`.

## Run the API

```powershell
cd backend
.\.venv\Scripts\python -m bb4        # http://127.0.0.1:8000 (localhost only)
```

Interactive API docs are at `http://127.0.0.1:8000/docs`. On startup the
database is created/migrated; an existing database is snapshotted to
`data/backups/` before any schema upgrade.

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/projects` | list (`?status=`) / create |
| GET/PATCH/DELETE | `/api/projects/{id}` | read / edit / delete (needs `?confirm=true`; cascades; snapshot saved to `data/deleted/`) |
| GET/POST | `/api/projects/{id}/notes` | list / add notes |
| GET/POST | `/api/projects/{id}/actions` | list (`?include_done=`) / add next actions |
| PATCH/DELETE | `/api/notes/{id}` | edit / delete a note |
| PATCH/DELETE | `/api/actions/{id}` | edit title, mark done / delete |
| GET | `/api/search?q=` | command-bar search (`limit`, `status`) |
| GET/POST | `/api/folders` | list / grant a folder (`{path, project_id?}`) |
| PATCH/DELETE | `/api/folders/{id}` | link to a project / stop access (index only) |
| POST | `/api/folders/{id}/scan` | scan now; returns a report |
| GET | `/api/files/search?q=` | search indexed files (`limit`, `folder_id`) |

Errors: 404 not found, 409 conflict, 422 invalid input (`{"detail": "..."}`).

## Configuration

Copy `.env.example` to `.env` (git-ignored). The database defaults to
`data/bb4.db`; override with `BB4_DB_PATH`. The `data/` directory is git-ignored
and holds user data — never commit it.

## Layout

```
backend/bb4/db/          connection + SQL migrations
backend/bb4/repositories/ data access (projects, notes, actions, search)
backend/bb4/files/       folder-grant policy and the read-only scanner
backend/bb4/api/         FastAPI routers and schemas; bb4/main.py app factory
backend/tests/           pytest suite
frontend/                React + TypeScript (Vite, Vitest)
docs/decisions/          architecture decision records
data/                    local database (git-ignored)
```

## Adding a migration

Add `backend/bb4/db/migrations/NNNN_description.sql` with the next number.
Migrations are forward-only and applied automatically; never edit one that has
shipped — add a new one.
