import pytest

from bb4.db import connect, migrate


@pytest.fixture
def db():
    """Fresh, fully migrated in-memory database."""
    conn = connect(":memory:")
    migrate(conn)
    yield conn
    conn.close()


@pytest.fixture(autouse=True)
def _no_real_embedding_model(monkeypatch):
    """Tests never talk to a real Ollama embedding model unless they pass one."""
    monkeypatch.setenv("BB4_EMBED_MODEL", "off")
    monkeypatch.setenv("BB4_CODE_MODEL", "off")
