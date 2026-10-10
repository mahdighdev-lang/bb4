"""FastAPI application factory."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from bb4.api import items, projects, search
from bb4.config import get_db_path
from bb4.db import connect, migrate
from bb4.repositories import NotFoundError, ValidationError

# Only answer requests addressed to the local machine (blocks DNS rebinding).
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"]


def create_app(db_path: str | Path | None = None) -> FastAPI:
    path = Path(db_path) if db_path else get_db_path()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        conn = connect(path)
        try:
            # Snapshots an existing database before any schema upgrade.
            migrate(conn, backup_dir=path.parent / "backups")
        finally:
            conn.close()
        yield

    app = FastAPI(title="BB4", version="0.1.0", lifespan=lifespan)
    app.state.db_path = path
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)

    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ValidationError)
    async def _invalid(_: Request, exc: ValidationError):
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.get("/api/health", tags=["meta"])
    def health():
        return {"status": "ok"}

    for module in (projects, items, search):
        app.include_router(module.router, prefix="/api")
    return app
