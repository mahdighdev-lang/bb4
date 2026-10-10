"""Runtime configuration, read from environment variables."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def get_db_path() -> Path:
    """Database file location: BB4_DB_PATH, else <repo>/data/bb4.db."""
    override = os.environ.get("BB4_DB_PATH")
    return Path(override) if override else REPO_ROOT / "data" / "bb4.db"
