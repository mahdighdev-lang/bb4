# BB4

Local-first personal AI desktop assistant for Windows. Runs as a local web app
(FastAPI + SQLite backend, React + TypeScript frontend). The backend listens on
`127.0.0.1` only.

**Status: Milestone 1 in progress** — database, repositories and full-text
search and HTTP API done; UI to follow. See `docs/decisions/` and `docs/limitations.md`.

## Setup (backend)

Requires Python 3.11+.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest
```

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
| GET/PATCH/DELETE | `/api/projects/{id}` | read / edit / delete (cascades) |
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
frontend/                React + TypeScript (not started)
docs/decisions/          architecture decision records
data/                    local database (git-ignored)
```

## Adding a migration

Add `backend/bb4/db/migrations/NNNN_description.sql` with the next number.
Migrations are forward-only and applied automatically; never edit one that has
shipped — add a new one.
