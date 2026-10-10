"""Builds the configured provider for a request."""

import sqlite3
from collections.abc import Callable

from bb4 import config
from bb4.llm.base import LLMProvider
from bb4.llm.ollama import OllamaProvider
from bb4.repositories import settings

ProviderFactory = Callable[[sqlite3.Connection], LLMProvider]


def default_provider_factory(conn: sqlite3.Connection) -> LLMProvider:
    model = settings.get(conn, "llm_model") or config.get_default_model()
    return OllamaProvider(
        model, base_url=config.get_ollama_url(), timeout=config.get_llm_timeout()
    )
