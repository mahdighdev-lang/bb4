import sqlite3
from collections.abc import Iterator

from fastapi import Request

from bb4.db import connect


def get_db(request: Request) -> Iterator[sqlite3.Connection]:
    """One SQLite connection per request, always closed afterwards."""
    conn = connect(request.app.state.db_path, check_same_thread=False)
    try:
        yield conn
    finally:
        conn.close()
