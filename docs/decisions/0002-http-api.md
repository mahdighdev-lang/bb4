# 0002 — HTTP API

**Status:** accepted

## Decision
- FastAPI app factory (`bb4.main.create_app`); routers in `bb4/api/`, a thin
  layer over `bb4.repositories`. REST under `/api`.
- One SQLite connection per request (FastAPI dependency), closed afterwards.
  `check_same_thread=False` because FastAPI may run a request's dependency and
  endpoint on different pool threads; a connection is never used concurrently.
- Startup runs migrations with a pre-upgrade snapshot to `data/backups/`.
- Server binds to `127.0.0.1`. A Host-header allow-list (localhost, 127.0.0.1,
  [::1]) defends against DNS rebinding. **No CORS** is enabled; the dev frontend
  will use a Vite proxy so everything is same-origin.
- Request schemas reject unknown fields; JSON bodies only.
- `NotFoundError` → 404, `ValidationError` → 422 (global handlers).

## Consequences
- Any other browser origin cannot read or mutate data via the API.
- `DELETE /api/projects/{id}` is immediate and irreversible; the UI must
  confirm first (the API does not require a confirmation token).
- Opening a connection per request is cheap for SQLite at this scale; revisit
  with a pool only if profiling shows a need.
