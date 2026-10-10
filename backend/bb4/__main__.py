"""Command line entry point.

    python -m bb4                  run the API (and built UI) on 127.0.0.1:8000
    python -m bb4 restore FILE     re-create a project from a data/deleted/ snapshot
    python -m bb4 seed-demo        add labelled "Demo:" projects (insert-only)
"""

import argparse
import json
import sys
from pathlib import Path

from bb4.config import get_db_path


def _restore(file: Path) -> int:
    from bb4.db import connect, migrate
    from bb4.repositories import ValidationError, export

    try:
        data = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"Cannot read snapshot: {exc}", file=sys.stderr)
        return 1
    db_path = get_db_path()
    conn = connect(db_path)
    try:
        migrate(conn, backup_dir=db_path.parent / "backups")
        project = export.import_project(conn, data)
    except ValidationError as exc:
        print(f"Invalid snapshot: {exc}", file=sys.stderr)
        return 1
    finally:
        conn.close()
    print(f"Restored as project {project['id']}: {project['name']}")
    return 0


def _seed_demo() -> int:
    from bb4.db import connect, migrate
    from bb4.demo import seed_demo

    db_path = get_db_path()
    conn = connect(db_path)
    try:
        migrate(conn, backup_dir=db_path.parent / "backups")
        created, skipped = seed_demo(conn)
    finally:
        conn.close()
    for name in created:
        print(f"Created: {name}")
    for name in skipped:
        print(f"Already present, left untouched: {name}")
    print(f"Database: {db_path}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="bb4")
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("serve", help="run the web app (default)")
    sub.add_parser("seed-demo", help="add clearly labelled demo projects to try the assistant")
    restore = sub.add_parser("restore", help="restore a deleted project from its snapshot")
    restore.add_argument("file", type=Path)
    args = parser.parse_args(argv)

    if args.command == "restore":
        return _restore(args.file)
    if args.command == "seed-demo":
        return _seed_demo()

    import os

    import uvicorn

    # Always loopback only; the port can be changed (launcher: BB4.bat -Port N).
    port = int(os.environ.get("BB4_PORT", "8000"))
    uvicorn.run("bb4.main:create_app", factory=True, host="127.0.0.1", port=port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
