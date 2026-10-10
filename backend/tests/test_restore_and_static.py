import json
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient

from bb4.db import connect, migrate
from bb4.main import create_app
from bb4.repositories import ValidationError, actions, export, notes, projects, search


# --- import/export ----------------------------------------------------------

def test_export_import_roundtrip_preserves_content(db):
    p = projects.create(db, "Original", "desc", status="paused")
    notes.add(db, p["id"], "a note")
    a = actions.add(db, p["id"], "finished task")
    actions.set_done(db, a["id"], True)
    actions.add(db, p["id"], "open task")
    snapshot = json.loads(json.dumps(export.export_project(db, p["id"])))  # via JSON

    projects.delete(db, p["id"])
    restored = export.import_project(db, snapshot)

    assert restored["name"] == "Original" and restored["status"] == "paused"
    assert restored["created_at"] == p["created_at"]
    assert [n["body"] for n in notes.list_for_project(db, restored["id"])] == ["a note"]
    acts = actions.list_for_project(db, restored["id"])
    assert [(x["title"], x["done"]) for x in acts] == [("open task", False), ("finished task", True)]
    assert acts[1]["completed_at"]
    assert len(search.search(db, "original")) == 1  # re-indexed by triggers


def test_import_never_overwrites_existing_project(db):
    p = projects.create(db, "Same name")
    snapshot = export.export_project(db, p["id"])
    restored = export.import_project(db, snapshot)
    assert restored["id"] != p["id"]
    assert len(projects.list_all(db)) == 2


@pytest.mark.parametrize(
    "bad",
    [
        None,
        [],
        {},
        {"project": {"name": ""}},
        {"project": {"name": "ok", "status": "bogus"}},
        {"project": {"name": "ok"}, "notes": [{"body": " "}]},
        {"project": {"name": "ok"}, "next_actions": [{"title": ""}]},
    ],
)
def test_import_rejects_bad_snapshots_atomically(db, bad):
    with pytest.raises(ValidationError):
        export.import_project(db, bad)
    assert projects.list_all(db) == []


def test_cli_restore_from_deleted_snapshot(tmp_path):
    db_file = tmp_path / "data" / "bb4.db"
    with TestClient(create_app(db_file), base_url="http://localhost") as c:
        pid = c.post("/api/projects", json={"name": "Lost project"}).json()["id"]
        c.post(f"/api/projects/{pid}/notes", json={"body": "remember me"})
        c.delete(f"/api/projects/{pid}?confirm=true")
    [snap] = (tmp_path / "data" / "deleted").glob("*.json")

    env = {"BB4_DB_PATH": str(db_file), "PATH": ""}
    out = subprocess.run(
        [sys.executable, "-I", "-m", "bb4", "restore", str(snap)],
        capture_output=True, text=True, env=env, cwd=str(tmp_path),
    )
    # -I ignores PYTHONPATH/cwd; bb4 is installed in the venv, so this works.
    assert out.returncode == 0, out.stderr
    assert "Restored as project" in out.stdout

    conn = connect(db_file)
    migrate(conn)
    [row] = conn.execute("SELECT id, name FROM projects").fetchall()
    assert row["name"] == "Lost project"
    assert conn.execute("SELECT body FROM notes").fetchone()["body"] == "remember me"
    conn.close()


def test_cli_restore_reports_unreadable_file(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text("not json")
    out = subprocess.run(
        [sys.executable, "-I", "-m", "bb4", "restore", str(bad)],
        capture_output=True, text=True,
        env={"BB4_DB_PATH": str(tmp_path / "bb4.db"), "PATH": ""},
    )
    assert out.returncode == 1
    assert "Cannot read snapshot" in out.stderr


# --- serving the built UI ---------------------------------------------------

@pytest.fixture
def ui_client(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>BB4 UI</html>")
    (dist / "assets" / "app.js").write_text("console.log('hi')")
    (tmp_path / "secret.txt").write_text("TOP SECRET")
    app = create_app(tmp_path / "bb4.db", frontend_dist=dist)
    with TestClient(app, base_url="http://localhost") as c:
        yield c


def test_serves_index_assets_and_spa_routes(ui_client):
    assert "BB4 UI" in ui_client.get("/").text
    assert ui_client.get("/assets/app.js").text == "console.log('hi')"
    assert "BB4 UI" in ui_client.get("/projects/3").text  # client-side route


def test_api_routes_are_not_shadowed(ui_client):
    assert ui_client.get("/api/health").json() == {"status": "ok"}
    r = ui_client.get("/api/does-not-exist")
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/json")
    assert ui_client.get("/openapi.json").status_code == 200


def test_static_serving_cannot_escape_dist(ui_client):
    for path in ("/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/%2e%2e/%2e%2e/secret.txt"):
        r = ui_client.get(path)
        assert "TOP SECRET" not in r.text


def test_no_ui_when_not_built(tmp_path):
    app = create_app(tmp_path / "bb4.db", frontend_dist=tmp_path / "missing")
    with TestClient(app, base_url="http://localhost") as c:
        assert c.get("/").status_code == 404
        assert c.get("/api/health").status_code == 200
