import hashlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from bb4.main import create_app


@pytest.fixture(autouse=True)
def fake_home(tmp_path, monkeypatch):
    home = tmp_path / "home" / "user"
    (home / "AppData").mkdir(parents=True)
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))


@pytest.fixture
def env(tmp_path):
    docs = tmp_path / "docs"
    (docs / "sub").mkdir(parents=True)
    (docs / "plan.md").write_text("Launch checklist and nozzle plan", encoding="utf-8")
    (docs / "sub" / "log.txt").write_text("fuel pump inspected", encoding="utf-8")
    (docs / ".env").write_text("TOKEN=abc123secret", encoding="utf-8")
    app = create_app(tmp_path / "data" / "bb4.db")
    with TestClient(app, base_url="http://localhost") as c:
        yield c, docs, tmp_path


def grant(c, path, **extra):
    return c.post("/api/folders", json={"path": str(path), **extra})


def test_folder_lifecycle(env):
    c, docs, _ = env
    assert c.get("/api/folders").json() == []
    r = grant(c, docs)
    assert r.status_code == 201
    f = r.json()
    assert f["file_count"] == 0 and f["last_scanned_at"] is None  # nothing read yet

    report = c.post(f"/api/folders/{f['id']}/scan").json()
    assert report["added"] == 2 and report["files_indexed"] == 2
    assert report["skipped_secret"] == 1

    listed = c.get("/api/folders").json()
    assert listed[0]["file_count"] == 2 and listed[0]["last_scanned_at"]

    assert c.delete(f"/api/folders/{f['id']}").status_code == 204
    assert c.get("/api/folders").json() == []
    assert c.delete(f"/api/folders/{f['id']}").status_code == 404
    assert (docs / "plan.md").exists()  # files untouched


def test_file_search_endpoint(env):
    c, docs, _ = env
    p = c.post("/api/projects", json={"name": "Rocket"}).json()
    f = grant(c, docs, project_id=p["id"]).json()
    c.post(f"/api/folders/{f['id']}/scan")

    hits = c.get("/api/files/search", params={"q": "nozzle"}).json()
    assert [h["rel_path"] for h in hits] == ["plan.md"]
    assert hits[0]["project_id"] == p["id"]
    assert hits[0]["path"].endswith("plan.md")
    assert c.get("/api/files/search", params={"q": "abc123secret"}).json() == []
    assert c.get("/api/files/search").json() == []
    assert c.get("/api/files/search", params={"q": "x" * 201}).status_code == 422
    assert c.get("/api/files/search", params={"q": "a", "limit": 0}).status_code == 422
    assert c.get("/api/files/search", params={"q": 'a" OR ('}).status_code == 200


def test_grant_validation_errors(env):
    c, docs, tmp = env
    assert grant(c, tmp / "missing").status_code == 422
    assert grant(c, docs / "plan.md").status_code == 422  # a file
    assert grant(c, "relative/path").status_code == 422
    assert grant(c, "").status_code == 422
    assert grant(c, tmp / "data").status_code == 422  # BB4's own data dir
    assert grant(c, docs, project_id=999).status_code == 404
    assert c.post("/api/folders", json={"path": str(docs), "extra": 1}).status_code == 422
    assert c.get("/api/folders").json() == []  # nothing was granted


def test_overlap_is_conflict(env):
    c, docs, _ = env
    assert grant(c, docs).status_code == 201
    assert grant(c, docs).status_code == 409
    assert grant(c, docs / "sub").status_code == 409
    assert grant(c, docs.parent).status_code == 409


def test_scan_unknown_folder_and_unreachable(env):
    c, docs, _ = env
    assert c.post("/api/folders/999/scan").status_code == 404
    f = grant(c, docs).json()
    c.post(f"/api/folders/{f['id']}/scan")
    docs.rename(docs.parent / "renamed")
    r = c.post(f"/api/folders/{f['id']}/scan")
    assert r.status_code == 409 and "unchanged" in r.json()["detail"]
    assert c.get("/api/folders").json()[0]["file_count"] == 2  # index kept


def test_link_and_unlink_project(env):
    c, docs, _ = env
    p = c.post("/api/projects", json={"name": "P"}).json()
    f = grant(c, docs).json()
    r = c.patch(f"/api/folders/{f['id']}", json={"project_id": p["id"]})
    assert r.json()["project_id"] == p["id"]
    assert c.patch(f"/api/folders/{f['id']}", json={"project_id": None}).json()["project_id"] is None
    assert c.patch(f"/api/folders/{f['id']}", json={"project_id": 999}).status_code == 404
    assert c.patch("/api/folders/999", json={"project_id": None}).status_code == 404
    assert c.patch(f"/api/folders/{f['id']}", json={}).status_code == 422


def test_scanning_leaves_granted_folder_byte_identical(env):
    c, docs, _ = env

    def snapshot():
        return {
            str(p.relative_to(docs)): (p.stat().st_mtime_ns, hashlib.sha256(p.read_bytes()).hexdigest())
            for p in docs.rglob("*") if p.is_file()
        }

    before = snapshot()
    f = grant(c, docs).json()
    c.post(f"/api/folders/{f['id']}/scan")
    c.post(f"/api/folders/{f['id']}/scan")
    c.delete(f"/api/folders/{f['id']}")
    assert snapshot() == before
    assert {p.name for p in docs.iterdir()} == {"plan.md", "sub", ".env"}  # nothing added


def test_data_dir_inside_granted_folder_is_never_indexed(tmp_path):
    root = tmp_path / "work"
    root.mkdir()
    (root / "note.md").write_text("project note", encoding="utf-8")
    app = create_app(root / "data" / "bb4.db")  # DB lives inside the granted tree
    with TestClient(app, base_url="http://localhost") as c:
        (root / "data" / "deleted").mkdir(parents=True, exist_ok=True)
        (root / "data" / "deleted" / "p.json").write_text('{"x": "snapshot secret"}')
        f = grant(c, root).json()
        r = c.post(f"/api/folders/{f['id']}/scan").json()
        assert r["files_indexed"] == 1
        assert c.get("/api/files/search", params={"q": "snapshot"}).json() == []
