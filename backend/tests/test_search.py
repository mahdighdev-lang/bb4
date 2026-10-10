import shutil

import pytest

from bb4.db import connect, migrate
from bb4.db.migrate import MIGRATIONS_DIR
from bb4.repositories import ValidationError, actions, notes, projects, search


def ids(results):
    return [r["project"]["id"] for r in results]


def index_rows(db):
    return db.execute("SELECT count(*) FROM search_index").fetchone()[0]


@pytest.fixture
def seeded(db):
    alpha = projects.create(db, "Alpha Rocket", "propulsion research")
    beta = projects.create(db, "Beta Garden", "vegetable planning")
    notes.add(db, alpha["id"], "Tested the nozzle design on Monday")
    actions.add(db, beta["id"], "Buy tomato seedlings")
    return db, alpha, beta


# --- what is searchable -----------------------------------------------------

def test_finds_by_name_description_note_and_action(seeded):
    db, alpha, beta = seeded
    assert ids(search.search(db, "rocket")) == [alpha["id"]]
    assert ids(search.search(db, "propulsion")) == [alpha["id"]]
    assert ids(search.search(db, "nozzle")) == [alpha["id"]]
    assert ids(search.search(db, "tomato")) == [beta["id"]]
    assert search.search(db, "nonexistent") == []


def test_match_kinds_and_snippet(seeded):
    db, alpha, _ = seeded
    [res] = search.search(db, "nozzle")
    [m] = res["matches"]
    assert m["kind"] == "note"
    assert f"{search.MARK_START}nozzle{search.MARK_END}" in m["snippet"]


def test_prefix_case_and_diacritics(db):
    p = projects.create(db, "Café Planning")
    assert ids(search.search(db, "caf")) == [p["id"]]
    assert ids(search.search(db, "CAFE")) == [p["id"]]
    assert ids(search.search(db, "plan")) == [p["id"]]


def test_multiple_words_are_anded(seeded):
    db, alpha, beta = seeded
    assert ids(search.search(db, "alpha nozzle")) == [alpha["id"]]
    assert search.search(db, "alpha tomato") == []


def test_project_returned_once_with_all_its_matches(db):
    p = projects.create(db, "Widget")
    notes.add(db, p["id"], "widget spec v1")
    actions.add(db, p["id"], "review widget")
    [res] = search.search(db, "widget")
    assert res["project"]["id"] == p["id"]
    assert {m["kind"] for m in res["matches"]} == {"project", "note", "action"}


def test_name_match_outranks_body_match(db):
    body_only = projects.create(db, "Something else", "mentions kayak in passing")
    named = projects.create(db, "Kayak trip")
    assert ids(search.search(db, "kayak")) == [named["id"], body_only["id"]]


def test_limit_and_status_filter(db):
    a = projects.create(db, "Report one")
    b = projects.create(db, "Report two", status="archived")
    c = projects.create(db, "Report three")
    assert len(search.search(db, "report", limit=2)) == 2
    assert set(ids(search.search(db, "report", status="archived"))) == {b["id"]}
    assert set(ids(search.search(db, "report", status="active"))) == {a["id"], c["id"]}


# --- input safety -----------------------------------------------------------

@pytest.mark.parametrize(
    "hostile",
    ['"', '"unbalanced', "AND", "OR NOT", "NEAR(a b)", "a:b", "*", "(", ")", "-x", "title:x",
     "x' OR 1=1 --", "^start", "a b c d e f g"],
)
def test_hostile_input_never_raises(seeded, hostile):
    db, *_ = seeded
    assert isinstance(search.search(db, hostile), list)


def test_blank_or_symbol_only_query_returns_nothing(seeded):
    db, *_ = seeded
    assert search.search(db, "") == []
    assert search.search(db, "   ") == []
    assert search.search(db, "!!! ???") == []


def test_query_validation(seeded):
    db, *_ = seeded
    with pytest.raises(ValidationError):
        search.search(db, "x" * 201)
    with pytest.raises(ValidationError):
        search.search(db, "x", limit=0)
    with pytest.raises(ValidationError):
        search.search(db, "x", status="bogus")


# --- index stays in sync ----------------------------------------------------

def test_project_update_reindexes(seeded):
    db, alpha, _ = seeded
    projects.update(db, alpha["id"], name="Gamma Capsule", description="reentry")
    assert search.search(db, "rocket") == []
    assert search.search(db, "propulsion") == []
    assert ids(search.search(db, "capsule")) == [alpha["id"]]
    assert ids(search.search(db, "reentry")) == [alpha["id"]]


def test_status_change_does_not_duplicate_index_rows(seeded):
    db, alpha, _ = seeded
    before = index_rows(db)
    projects.update(db, alpha["id"], status="paused")
    assert index_rows(db) == before


def test_note_edit_and_delete_reindex(seeded):
    db, alpha, _ = seeded
    note = notes.list_for_project(db, alpha["id"])[0]
    notes.update(db, note["id"], "Switched to a bell nozzle? no: aerospike")
    assert search.search(db, "monday") == []
    assert ids(search.search(db, "aerospike")) == [alpha["id"]]
    notes.delete(db, note["id"])
    assert search.search(db, "aerospike") == []


def test_action_edit_and_delete_reindex(seeded):
    db, _, beta = seeded
    act = actions.list_for_project(db, beta["id"])[0]
    actions.update_title(db, act["id"], "Buy cucumber seeds")
    assert search.search(db, "tomato") == []
    assert ids(search.search(db, "cucumber")) == [beta["id"]]
    actions.set_done(db, act["id"], True)  # completion must not disturb the index
    assert ids(search.search(db, "cucumber")) == [beta["id"]]
    actions.delete(db, act["id"])
    assert search.search(db, "cucumber") == []


def test_project_delete_cascades_to_index(seeded):
    db, alpha, beta = seeded
    projects.delete(db, alpha["id"])
    assert search.search(db, "rocket") == []
    assert search.search(db, "nozzle") == []
    assert ids(search.search(db, "tomato")) == [beta["id"]]
    # only beta's project + action rows remain
    assert index_rows(db) == 2


def test_index_row_count_matches_source_tables(seeded):
    db, *_ = seeded
    expected = sum(
        db.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
        for t in ("projects", "notes", "next_actions")
    )
    assert index_rows(db) == expected


# --- migration backfill -----------------------------------------------------

def test_migration_backfills_existing_data(tmp_path):
    only_v1 = tmp_path / "v1"
    only_v1.mkdir()
    shutil.copy(MIGRATIONS_DIR / "0001_initial.sql", only_v1)

    conn = connect(tmp_path / "bb4.db")
    migrate(conn, only_v1)
    ts = "2026-01-01T00:00:00Z"
    conn.execute(
        "INSERT INTO projects (id, name, description, created_at, updated_at) "
        "VALUES (1, 'Legacy project', 'old data', ?, ?)", (ts, ts))
    conn.execute(
        "INSERT INTO notes (project_id, body, created_at, updated_at) "
        "VALUES (1, 'pre-existing note', ?, ?)", (ts, ts))
    conn.commit()

    assert migrate(conn) >= 2  # real migrations: adds search
    assert ids(search.search(conn, "legacy")) == [1]
    assert ids(search.search(conn, "pre-existing")) == [1]
    conn.close()
