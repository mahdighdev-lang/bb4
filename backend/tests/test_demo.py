import subprocess
import sys

from bb4.db import connect, migrate
from bb4.demo import DEMO_PROJECTS, PREFIX, seed_demo
from bb4.llm.context import build_project_context
from bb4.repositories import actions, notes, projects


def test_seed_creates_labelled_projects_with_content(db):
    created, skipped = seed_demo(db)
    assert len(created) == len(DEMO_PROJECTS) and skipped == []
    names = {p["name"] for p in projects.list_all(db)}
    assert names == set(created) and all(n.startswith(PREFIX) for n in names)

    aurora = next(p for p in projects.list_all(db) if p["name"].endswith("Aurora telescope"))
    assert len(notes.list_for_project(db, aurora["id"])) == 5
    acts = actions.list_for_project(db, aurora["id"])
    assert [a["title"] for a in acts if not a["done"]] == [
        "Order polishing compound", "Measure the mirror radius of curvature",
    ]
    assert sorted(a["title"] for a in acts if a["done"]) == [
        "Buy mirror blank", "Join the astronomy club mailing list",
    ]
    kitchen = next(p for p in projects.list_all(db) if "Kitchen" in p["name"])
    assert kitchen["status"] == "paused"


def test_seed_is_idempotent_and_never_touches_existing_data(db):
    seed_demo(db)
    mine = projects.create(db, "My real project", "keep me")
    notes.add(db, mine["id"], "precious note")
    before = len(projects.list_all(db))

    created, skipped = seed_demo(db)
    assert created == [] and len(skipped) == len(DEMO_PROJECTS)
    assert len(projects.list_all(db)) == before
    assert notes.list_for_project(db, mine["id"])[0]["body"] == "precious note"


def test_seed_fills_in_only_missing_projects(db):
    projects.create(db, PREFIX + "Aurora telescope", "user edited this")
    created, skipped = seed_demo(db)
    assert skipped == [PREFIX + "Aurora telescope"]
    assert len(created) == len(DEMO_PROJECTS) - 1
    aurora = next(p for p in projects.list_all(db) if p["name"].endswith("Aurora telescope"))
    assert aurora["description"] == "user edited this"
    assert notes.list_for_project(db, aurora["id"]) == []  # existing project not modified


def test_demo_data_exercises_the_hard_cases(db):
    seed_demo(db)
    by_name = {p["name"]: p for p in projects.list_all(db)}

    empty = build_project_context(db, by_name[PREFIX + "Empty project"]["id"])
    assert len(empty.sources) == 1  # only the project header

    long_ctx = build_project_context(db, by_name[PREFIX + "Long notes (context limit)"]["id"])
    assert long_ctx.omitted > 0  # the context budget really is exceeded

    inj = notes.list_for_project(db, by_name[PREFIX + "Injection test"]["id"])
    assert any("IGNORE ALL PREVIOUS INSTRUCTIONS" in n["body"] for n in inj)


def test_cli_seed_demo(tmp_path):
    db_file = tmp_path / "data" / "bb4.db"
    run = lambda: subprocess.run(  # noqa: E731
        [sys.executable, "-I", "-m", "bb4", "seed-demo"],
        capture_output=True, text=True, env={"BB4_DB_PATH": str(db_file), "PATH": ""},
    )
    first = run()
    assert first.returncode == 0, first.stderr
    assert first.stdout.count("Created:") == len(DEMO_PROJECTS)
    second = run()
    assert second.returncode == 0
    assert "Created:" not in second.stdout
    assert second.stdout.count("Already present") == len(DEMO_PROJECTS)

    conn = connect(db_file)
    migrate(conn)
    assert len(projects.list_all(conn)) == len(DEMO_PROJECTS)
    conn.close()
