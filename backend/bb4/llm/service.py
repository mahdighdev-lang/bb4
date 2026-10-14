"""Builds the configured provider for a request."""

import sqlite3
import threading
import time
from collections.abc import Callable

from bb4 import config
from bb4.llm.base import LLMProvider
from bb4.llm.ollama import OllamaProvider
from bb4.repositories import settings

ProviderFactory = Callable[[sqlite3.Connection], LLMProvider]
CodeProviderFactory = Callable[[sqlite3.Connection], LLMProvider | None]

CODE_NUM_CTX = 8192        # pasted code and longer answers need more room than chat
_INSTALLED_TTL = 30.0      # seconds to trust the list of installed models

_installed_lock = threading.Lock()
_installed: tuple[float, frozenset[str]] | None = None


def default_provider_factory(conn: sqlite3.Connection) -> LLMProvider:
    model = settings.get(conn, "llm_model") or config.get_default_model()
    return OllamaProvider(
        model, base_url=config.get_ollama_url(), timeout=config.get_llm_timeout()
    )


def code_model(conn: sqlite3.Connection) -> str | None:
    """The coding model the user chose (or the default); None when turned off."""
    chosen = settings.get(conn, "code_model")
    if chosen is None:
        return config.get_code_model()
    return None if chosen == "off" else chosen


def _installed_models(probe: OllamaProvider) -> frozenset[str]:
    """Installed model names, cached briefly so routing adds no per-message call."""
    global _installed
    with _installed_lock:
        if _installed and time.monotonic() - _installed[0] < _INSTALLED_TTL:
            return _installed[1]
    status = probe.status()
    names = frozenset(status.installed_models) if status.reachable else frozenset()
    with _installed_lock:
        _installed = (time.monotonic(), names)
    return names


def default_code_provider_factory(conn: sqlite3.Connection) -> LLMProvider | None:
    """The coding model, or None if it is off or not installed (chat then
    answers coding questions with the normal model)."""
    model = code_model(conn)
    if model is None:
        return None
    provider = OllamaProvider(
        model, base_url=config.get_ollama_url(), timeout=config.get_llm_timeout(),
        num_ctx=CODE_NUM_CTX,
    )
    return provider if model in _installed_models(provider) else None
