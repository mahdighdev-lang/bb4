# 0001 — Stack and persistence

**Status:** accepted

## Decision
- Python + FastAPI backend, React + TypeScript frontend, SQLite storage.
- Local web app first; desktop packaging later.
- Backend binds to `127.0.0.1` only; single user, no authentication.
- Plain `sqlite3` with numbered SQL migrations tracked in `PRAGMA user_version`.
  No ORM, no Alembic.
- SQL is confined to a repository layer so it can be tested without HTTP.
- Full-text search via SQLite FTS5 (added in a later migration).
- Database lives in `data/` (git-ignored); path overridable via `BB4_DB_PATH`.

## Rationale
The schema is small and the migrations should be readable and reviewable as
plain SQL. SQLite is a single file, easy to back up, and fits local-first.

## Consequences
- We maintain a small migration runner (`bb4/db/migrate.py`), covered by tests.
- Migrations are forward-only; recovery from a bad migration means restoring a
  backup. The runner applies each migration atomically and refuses to open a
  database newer than the code.
- Deleting a project cascades to its notes and actions; callers (UI) must
  confirm before deleting.
