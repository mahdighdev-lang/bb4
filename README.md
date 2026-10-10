# BB4

Local-first personal AI desktop assistant for Windows. Runs as a local web app
(FastAPI + SQLite backend, React + TypeScript frontend). The backend listens on
`127.0.0.1` only.

**Status: Milestone 1 feature-complete, awaiting review** — database,
repositories, full-text search, HTTP API and web UI. See `docs/decisions/` and `docs/limitations.md`.

## Setup (backend)

Requires Python 3.11+.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest
```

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

Errors: 404 not found, 422 invalid input (`{"detail": "..."}`).

## Configuration

Copy `.env.example` to `.env` (git-ignored). The database defaults to
`data/bb4.db`; override with `BB4_DB_PATH`. The `data/` directory is git-ignored
and holds user data — never commit it.

## Layout

```
backend/bb4/db/          connection + SQL migrations
backend/bb4/repositories/ data access (projects, notes, actions, search)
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
