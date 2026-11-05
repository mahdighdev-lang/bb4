"""FastAPI application factory."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from bb4.api import (
    agents, assistant, chat, folders, home, items, lyrics, media, projects, search, shutdown, tray, voice, web,
)
from bb4.config import REPO_ROOT, get_db_path
from bb4.db import connect, migrate
from bb4.llm import (
    BadModelOutput, LLMError, ProviderBusy, ProviderError, ProviderTimeout, ProviderUnavailable,
)
from bb4.llm.service import (
    CodeProviderFactory, ProviderFactory, default_code_provider_factory, default_provider_factory,
)
from bb4.repositories import ConflictError, NotFoundError, ValidationError
from bb4.semantic.embedder import Embedder
from bb4.semantic.service import SemanticSearch
from bb4.voice import AudioRejected, Transcriber, VoiceBusy, VoiceError, VoiceUnavailable
from bb4.web.service import WebSearchFactory, default_web_providers

_LLM_STATUS = {
    ProviderUnavailable: 503, ProviderTimeout: 504, ProviderBusy: 409,
    BadModelOutput: 502, ProviderError: 502,
}

# Only answer requests addressed to the local machine (blocks DNS rebinding).
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"]


DEFAULT_FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"


def _default_embedder() -> Embedder | None:
    from bb4 import config
    from bb4.semantic.embedder import OllamaEmbedder

    model = config.get_embed_model()
    if model is None:
        return None
    return OllamaEmbedder(model, base_url=config.get_ollama_url(),
                          use_gpu=config.get_embed_gpu())


def create_app(
    db_path: str | Path | None = None,
    frontend_dist: str | Path | None = None,
    provider_factory: ProviderFactory | None = None,
    web_provider_factory: WebSearchFactory | None = None,
    transcriber: Transcriber | None = None,
    synthesizer=None,
    embedder: Embedder | None | bool = True,
    code_provider_factory: CodeProviderFactory | None = None,
    media_source=True,
    media_poll_seconds: float = 1.0,
    lyrics_client=None,
    weather_client=None,
    calendar_client=None,
    on_quit=None,
) -> FastAPI:
    """`embedder`: True builds the configured local embedding model (if any),
    None/False turns semantic search off, or pass an Embedder (tests).
    `media_source`: True reads Windows' media controls when available, None/False
    turns that off, or pass a MediaSource (tests).
    `on_quit`: stops the server (python -m bb4 passes it); without it BB4 can't be quit from
    the island (POST /api/app/quit answers 409)."""
    path = Path(db_path) if db_path else get_db_path()
    dist = Path(frontend_dist) if frontend_dist else DEFAULT_FRONTEND_DIST

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        conn = connect(path)
        try:
            # Snapshots an existing database before any schema upgrade.
            migrate(conn, backup_dir=path.parent / "backups")
        finally:
            conn.close()
        if app.state.semantic is not None:
            app.state.semantic.sync_in_background(path)  # embed anything pending
        yield
        tray = getattr(app.state, "tray", None)  # the phone listener (bb4.tray) stops with BB4
        if tray is not None:
            tray.stop()
        codex = getattr(app.state, "codex_server", None)  # and the Codex kept for chats
        if codex is not None:
            codex.close()

    app = FastAPI(title="BB4", version="0.1.0", lifespan=lifespan)
    app.state.db_path = path
    app.state.provider_factory = provider_factory or default_provider_factory
    app.state.code_provider_factory = code_provider_factory or default_code_provider_factory
    app.state.web_provider_factory = web_provider_factory or default_web_providers
    if embedder is True:
        embedder = _default_embedder()
    app.state.semantic = SemanticSearch(embedder) if embedder else None
    # One shared transcriber: loading the speech model is expensive, so it is
    # created lazily on first use and then reused.
    app.state._transcriber = transcriber

    def _transcriber_factory() -> Transcriber:
        if app.state._transcriber is None:
            from bb4 import config
            from bb4.voice.whisper import FasterWhisperTranscriber

            app.state._transcriber = FasterWhisperTranscriber(
                config.get_voice_model(), config.get_voice_models_dir(),
                config.get_voice_threads(),
            )
        return app.state._transcriber

    app.state.transcriber_factory = _transcriber_factory

    app.state._synthesizer = synthesizer

    def _synthesizer_factory():
        if app.state._synthesizer is None:
            from bb4 import config
            from bb4.voice.tts import LocalSynthesizer

            app.state._synthesizer = LocalSynthesizer(config.get_tts_models_dir())
        return app.state._synthesizer

    app.state.synthesizer_factory = _synthesizer_factory

    # What's playing (for the island). Created on first use; None where it can't be read.
    app.state._media_source = media_source if media_source not in (True, False) else None
    app.state._media_pending = media_source is True

    def _media_source_factory():
        if app.state._media_pending:
            from bb4.media import default_media_source

            app.state._media_source = default_media_source()
            app.state._media_pending = False
        return app.state._media_source

    app.state.media_source_factory = _media_source_factory
    app.state.media_poll_seconds = media_poll_seconds
    if lyrics_client is None:
        from bb4.lyrics import LrclibClient

        lyrics_client = LrclibClient()
    app.state.lyrics_client = lyrics_client
    # The island's Home page (weather, calendar), with answers kept 15 minutes.
    if weather_client is None:
        from bb4.home.weather import OpenMeteoClient

        weather_client = OpenMeteoClient()
    if calendar_client is None:
        from bb4.home.calendar import CalendarClient

        calendar_client = CalendarClient()
    app.state.weather_client = weather_client
    app.state.calendar_client = calendar_client
    app.state.on_quit = on_quit
    app.state.home_cache = {}
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)

    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ValidationError)
    async def _invalid(_: Request, exc: ValidationError):
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.exception_handler(ConflictError)
    async def _conflict(_: Request, exc: ConflictError):
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(VoiceError)
    async def _voice_error(_: Request, exc: VoiceError):
        from bb4.voice.tts import AudioTooLong

        if isinstance(exc, VoiceUnavailable):
            status = 503
        elif isinstance(exc, (AudioRejected, AudioTooLong)):
            status = 422
        elif isinstance(exc, VoiceBusy):
            status = 409
        else:
            status = 502
        return JSONResponse(status_code=status, content={"detail": str(exc)})

    @app.exception_handler(LLMError)
    async def _llm_error(_: Request, exc: LLMError):
        return JSONResponse(
            status_code=_LLM_STATUS.get(type(exc), 502), content={"detail": str(exc)}
        )

    @app.get("/api/health", tags=["meta"])
    def health():
        return {"status": "ok"}

    for module in (projects, items, search, folders, assistant, chat, voice, web, media, lyrics, home, agents, tray,
                   shutdown):
        app.include_router(module.router, prefix="/api")

    # Serve the built UI (npm run build) so one process runs everything.
    # Registered last so it can never shadow an API route.
    if (dist / "index.html").is_file():
        root = dist.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        def frontend(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(404, "Not found")
            candidate = (root / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(root) and candidate.name != "index.html":
                return FileResponse(candidate)  # hashed asset names: a new build gets new names
            # client-side routes; asked afresh each time so a new build shows without a hard reload
            return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})

    return app
