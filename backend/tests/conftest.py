import pytest

from bb4.db import connect, migrate


@pytest.fixture
def db():
    """Fresh, fully migrated in-memory database."""
    conn = connect(":memory:")
    migrate(conn)
    yield conn
    conn.close()
