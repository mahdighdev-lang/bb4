import sqlite3

import pytest

from bb4.db import connect, migrate
from bb4.db.migrate import MIGRATIONS_DIR, MigrationError, current_version, discover

NOW = "2026-01-01T00:00:00Z"


@pytest.fixture
def conn():
    c = connect(":memory:")
    yield c
    c.close()


def tables(c):
    rows = c.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {r["name"] for r in rows}


def add_project(c, name="P"):
    return c.execute(
        "INSERT INTO projects (name, created_at, updated_at) VALUES (?, ?, ?)",
        (name, NOW, NOW),
    ).lastrowid


def test_fresh_database_gets_schema(conn):
    version = migrate(conn)
    assert version == len(discover(MIGRATIONS_DIR)) >= 1
    assert {"projects", "notes", "next_actions"} <= tables(conn)


def test_migrate_is_idempotent_and_preserves_data(conn):
    migrate(conn)
    pid = add_project(conn)
    conn.commit()
    assert migrate(conn) == current_version(conn)
    assert conn.execute("SELECT name FROM projects WHERE id=?", (pid,)).fetchone()


def test_foreign_keys_enforced(conn):
    migrate(conn)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO notes (project_id, body, created_at, updated_at) "
            "VALUES (999, 'x', ?, ?)",
            (NOW, NOW),
        )


def test_delete_project_cascades(conn):
    migrate(conn)
    pid = add_project(conn)
    conn.execute(
        "INSERT INTO notes (project_id, body, created_at, updated_at) VALUES (?, 'n', ?, ?)",
        (pid, NOW, NOW),
    )
    conn.execute(
        "INSERT INTO next_actions (project_id, title, created_at, updated_at) "
        "VALUES (?, 'a', ?, ?)",
        (pid, NOW, NOW),
    )
    conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    assert conn.execute("SELECT count(*) FROM notes").fetchone()[0] == 0
    assert conn.execute("SELECT count(*) FROM next_actions").fetchone()[0] == 0


def test_check_constraints(conn):
    migrate(conn)
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO projects (name, status, created_at, updated_at) "
            "VALUES ('x', 'bogus', ?, ?)",
            (NOW, NOW),
        )
    with pytest.raises(sqlite3.IntegrityError):
        add_project(conn, name="   ")


def test_failed_migration_rolls_back(conn, tmp_path):
    (tmp_path / "0001_ok.sql").write_text("CREATE TABLE a (id INTEGER);")
    (tmp_path / "0002_bad.sql").write_text(
        "CREATE TABLE b (id INTEGER); CREATE TABLE a (id INTEGER);"
    )
    with pytest.raises(MigrationError, match="0002_bad.sql"):
        migrate(conn, tmp_path)
    assert current_version(conn) == 1
    assert "a" in tables(conn)
    assert "b" not in tables(conn)


def test_refuses_database_newer_than_code(conn, tmp_path):
    (tmp_path / "0001_ok.sql").write_text("CREATE TABLE a (id INTEGER);")
    conn.execute("PRAGMA user_version = 5")
    with pytest.raises(MigrationError, match="newer"):
        migrate(conn, tmp_path)


def test_rejects_gaps_and_bad_names(tmp_path):
    (tmp_path / "0001_ok.sql").write_text("SELECT 1;")
    (tmp_path / "0003_gap.sql").write_text("SELECT 1;")
    with pytest.raises(MigrationError, match="contiguous"):
        discover(tmp_path)
    (tmp_path / "0003_gap.sql").unlink()
    (tmp_path / "bad name.sql").write_text("SELECT 1;")
    with pytest.raises(MigrationError, match="Invalid"):
        discover(tmp_path)


def test_file_database_persists(tmp_path):
    path = tmp_path / "sub" / "bb4.db"
    c1 = connect(path)
    migrate(c1)
    add_project(c1, "persisted")
    c1.commit()
    c1.close()
    c2 = connect(path)
    assert c2.execute("SELECT name FROM projects").fetchone()["name"] == "persisted"
    c2.close()


def test_backups_are_pruned_to_newest_n(tmp_path):
    from bb4.db import connect, migrate

    migs = tmp_path / "migs"
    migs.mkdir()
    (migs / "0001_a.sql").write_text("CREATE TABLE a (v TEXT);")
    conn = connect(tmp_path / "bb4.db")
    backups = tmp_path / "backups"
    migrate(conn, migs, backup_dir=backups, keep_backups=2)

    for n in range(2, 6):  # four upgrades -> four snapshots, only 2 kept
        (migs / f"{n:04d}_m.sql").write_text(f"CREATE TABLE t{n} (id INTEGER);")
        migrate(conn, migs, backup_dir=backups, keep_backups=2)
        assert len(list(backups.glob("*.db"))) == min(n - 1, 2)

    names = sorted(p.name.split("-")[1] for p in backups.glob("*.db"))
    assert names == ["v3", "v4"]  # the two most recent upgrades
    conn.close()
