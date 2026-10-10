import time

import pytest

from bb4.repositories import NotFoundError, ValidationError, actions, notes, projects


# --- projects ---------------------------------------------------------------

def test_create_and_get_project(db):
    p = projects.create(db, "  Alpha  ", "first project")
    assert p["name"] == "Alpha"
    assert p["description"] == "first project"
    assert p["status"] == "active"
    assert p["created_at"] == p["updated_at"]
    assert projects.get(db, p["id"]) == p


def test_get_missing_project_returns_none(db):
    assert projects.get(db, 123) is None


@pytest.mark.parametrize("bad", ["", "   "])
def test_create_rejects_blank_name(db, bad):
    with pytest.raises(ValidationError):
        projects.create(db, bad)
    assert projects.list_all(db) == []


def test_create_rejects_bad_status(db):
    with pytest.raises(ValidationError):
        projects.create(db, "x", status="bogus")


def test_update_project(db):
    p = projects.create(db, "Alpha")
    time.sleep(0.002)
    u = projects.update(db, p["id"], name="Beta", status="paused", description="d")
    assert (u["name"], u["status"], u["description"]) == ("Beta", "paused", "d")
    assert u["updated_at"] > p["updated_at"]
    assert u["created_at"] == p["created_at"]


def test_update_rejects_unknown_field_and_bad_values(db):
    p = projects.create(db, "Alpha")
    with pytest.raises(ValidationError):
        projects.update(db, p["id"], id=99)
    with pytest.raises(ValidationError):
        projects.update(db, p["id"], name=" ")
    with pytest.raises(ValidationError):
        projects.update(db, p["id"], status="nope")
    assert projects.get(db, p["id"])["name"] == "Alpha"


def test_update_missing_project(db):
    with pytest.raises(NotFoundError):
        projects.update(db, 999, name="x")


def test_list_projects_filter_and_order(db):
    a = projects.create(db, "A")
    b = projects.create(db, "B", status="archived")
    c = projects.create(db, "C")
    assert [p["id"] for p in projects.list_all(db)] == [c["id"], b["id"], a["id"]]
    assert [p["id"] for p in projects.list_all(db, status="active")] == [c["id"], a["id"]]
    with pytest.raises(ValidationError):
        projects.list_all(db, status="bogus")


def test_delete_project_removes_children_and_only_that_project(db):
    keep = projects.create(db, "keep")
    drop = projects.create(db, "drop")
    notes.add(db, drop["id"], "n")
    actions.add(db, drop["id"], "a")
    notes.add(db, keep["id"], "kept note")
    assert projects.delete(db, drop["id"]) is True
    assert projects.get(db, drop["id"]) is None
    assert notes.list_for_project(db, drop["id"]) == []
    assert actions.list_for_project(db, drop["id"]) == []
    assert len(notes.list_for_project(db, keep["id"])) == 1
    assert projects.delete(db, drop["id"]) is False


# --- notes ------------------------------------------------------------------

def test_note_lifecycle(db):
    p = projects.create(db, "P")
    n1 = notes.add(db, p["id"], "first")
    n2 = notes.add(db, p["id"], "second")
    assert [n["body"] for n in notes.list_for_project(db, p["id"])] == ["second", "first"]
    u = notes.update(db, n1["id"], "edited")
    assert u["body"] == "edited"
    assert notes.delete(db, n2["id"]) is True
    assert notes.delete(db, n2["id"]) is False
    assert [n["id"] for n in notes.list_for_project(db, p["id"])] == [n1["id"]]


def test_note_validation_and_missing_project(db):
    p = projects.create(db, "P")
    with pytest.raises(ValidationError):
        notes.add(db, p["id"], "  ")
    with pytest.raises(NotFoundError):
        notes.add(db, 999, "orphan")
    with pytest.raises(NotFoundError):
        notes.update(db, 999, "x")
    n = notes.add(db, p["id"], "ok")
    with pytest.raises(ValidationError):
        notes.update(db, n["id"], "")
    assert notes.get(db, n["id"])["body"] == "ok"


# --- next actions -----------------------------------------------------------

def test_action_lifecycle(db):
    p = projects.create(db, "P")
    a1 = actions.add(db, p["id"], "write spec")
    a2 = actions.add(db, p["id"], "write tests")
    assert a1["done"] is False and a1["completed_at"] is None

    done = actions.set_done(db, a1["id"], True)
    assert done["done"] is True and done["completed_at"]
    # open actions sort before completed ones
    assert [a["id"] for a in actions.list_for_project(db, p["id"])] == [a2["id"], a1["id"]]
    assert [a["id"] for a in actions.list_for_project(db, p["id"], include_done=False)] == [a2["id"]]

    reopened = actions.set_done(db, a1["id"], False)
    assert reopened["done"] is False and reopened["completed_at"] is None

    assert actions.update_title(db, a2["id"], "ship it")["title"] == "ship it"
    assert actions.delete(db, a2["id"]) is True
    assert actions.delete(db, a2["id"]) is False


def test_action_validation_and_missing(db):
    p = projects.create(db, "P")
    with pytest.raises(ValidationError):
        actions.add(db, p["id"], "")
    with pytest.raises(NotFoundError):
        actions.add(db, 999, "x")
    with pytest.raises(NotFoundError):
        actions.set_done(db, 999, True)
    with pytest.raises(NotFoundError):
        actions.update_title(db, 999, "x")


# --- cross-cutting ----------------------------------------------------------

def test_activity_bumps_project_updated_at(db):
    p = projects.create(db, "P")
    other = projects.create(db, "Other")
    time.sleep(0.002)
    notes.add(db, p["id"], "activity")
    assert projects.get(db, p["id"])["updated_at"] > p["updated_at"]
    # most recently active project is listed first
    assert projects.list_all(db)[0]["id"] == p["id"]
    assert projects.get(db, other["id"])["updated_at"] == other["updated_at"]


def test_failed_write_leaves_no_partial_state(db):
    p = projects.create(db, "P")
    with pytest.raises(ValidationError):
        notes.add(db, p["id"], "   ")
    assert notes.list_for_project(db, p["id"]) == []
    assert projects.get(db, p["id"])["updated_at"] == p["updated_at"]


# --- hardening --------------------------------------------------------------

def test_backup_taken_before_upgrading_existing_database(tmp_path):
    import sqlite3

    from bb4.db import connect, migrate

    migs = tmp_path / "migs"
    migs.mkdir()
    (migs / "0001_a.sql").write_text("CREATE TABLE a (v TEXT);")
    path = tmp_path / "bb4.db"
    conn = connect(path)
    backups = tmp_path / "backups"

    migrate(conn, migs, backup_dir=backups)  # brand new DB: nothing to back up
    assert not backups.exists()

    conn.execute("INSERT INTO a VALUES ('precious')")
    conn.commit()
    (migs / "0002_b.sql").write_text("CREATE TABLE b (id INTEGER);")
    assert migrate(conn, migs, backup_dir=backups) == 2

    [snap] = list(backups.glob("bb4-v1-*.db"))
    old = sqlite3.connect(snap)
    assert old.execute("SELECT v FROM a").fetchone()[0] == "precious"
    assert old.execute("PRAGMA user_version").fetchone()[0] == 1
    old.close()
    conn.close()


def test_no_backup_when_already_current(tmp_path):
    from bb4.db import connect, migrate

    conn = connect(tmp_path / "bb4.db")
    migrate(conn, backup_dir=tmp_path / "backups")
    migrate(conn, backup_dir=tmp_path / "backups")
    assert not (tmp_path / "backups").exists()
    conn.close()


def test_length_limits(db):
    with pytest.raises(ValidationError):
        projects.create(db, "x" * 201)
    with pytest.raises(ValidationError):
        projects.create(db, "ok", description="d" * 5001)
    p = projects.create(db, "ok")
    with pytest.raises(ValidationError):
        projects.update(db, p["id"], description="d" * 5001)
    with pytest.raises(ValidationError):
        notes.add(db, p["id"], "n" * 20_001)
    with pytest.raises(ValidationError):
        actions.add(db, p["id"], "t" * 501)
    assert projects.create(db, "y" * 200)["name"] == "y" * 200
