"""The semantic index as the chat sees it: optional, fast, never in the way.

If the embedding model is missing or Ollama is down, `hits` returns nothing and
chat falls back to keyword search; the failure is remembered for a minute so
an unavailable model never adds latency to every turn.
"""

import logging
import threading
import time
from pathlib import Path

from bb4.db import connect
from bb4.llm.errors import LLMError
from bb4.semantic import index
from bb4.semantic.embedder import Embedder

log = logging.getLogger(__name__)

TURN_SYNC_SECONDS = 1.0   # catch up on just-written notes before a turn, at most this long
RETRY_AFTER_SECONDS = 60.0


class SemanticSearch:
    def __init__(self, embedder: Embedder, min_score: float | None = None,
                 retry_after: float = RETRY_AFTER_SECONDS):
        self.embedder = embedder
        self.min_score = (
            min_score if min_score is not None else getattr(embedder, "min_score", 0.3)
        )
        self.margin = getattr(embedder, "margin", None)
        self.retry_after = retry_after
        self._failed_at: float | None = None
        self.last_error: str | None = None
        self._bg: threading.Thread | None = None

    @property
    def model(self) -> str:
        return self.embedder.model

    def available(self) -> bool:
        return self._failed_at is None or time.monotonic() - self._failed_at > self.retry_after

    def _failed(self, exc: Exception) -> None:
        self._failed_at = time.monotonic()
        self.last_error = str(exc)
        log.info("semantic search unavailable: %s", exc)

    def hits(self, conn, query: str, project_id: int | None = None, k: int = 12) -> list:
        if not self.available() or not query.strip():
            return []
        try:
            index.sync(conn, self.embedder, max_seconds=TURN_SYNC_SECONDS, blocking=False)
            found = index.search(conn, self.embedder, query, project_id=project_id, k=k,
                                 min_score=self.min_score, margin=self.margin)
        except LLMError as exc:
            self._failed(exc)
            return []
        self._failed_at = None
        self.last_error = None
        return found

    def sync_in_background(self, db_path: str | Path) -> threading.Thread | None:
        """Embed everything that is pending, on a thread with its own connection.
        At most one runs at a time; a second request while it runs is a no-op
        (the running pass re-reads the sources, and the next turn catches up)."""
        if self._bg is not None and self._bg.is_alive():
            return self._bg

        def run() -> None:
            conn = connect(db_path, check_same_thread=False)
            try:
                index.sync(conn, self.embedder)
                self._failed_at = None
            except LLMError as exc:
                self._failed(exc)
            except Exception:  # never let a background pass take the app down
                log.exception("background semantic sync failed")
            finally:
                conn.close()

        self._bg = threading.Thread(target=run, name="bb4-semantic-sync", daemon=True)
        self._bg.start()
        return self._bg

    def status(self, conn) -> dict:
        out = index.status(conn, self.model)
        out["available"] = self.available()
        out["error"] = self.last_error
        out["syncing"] = self._bg is not None and self._bg.is_alive()
        return out
