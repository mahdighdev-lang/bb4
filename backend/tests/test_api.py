import shutil
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from bb4.db import connect, migrate
from bb4.db.migrate import MIGRATIONS_DIR
from bb4.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(tmp_path / "bb4.db")
    with TestClient(app, base_url="http://localhost") as c:  # runs lifespan
        yield c


def make_project(client, name="Alpha", **extra):
    r = client.post("/api/projects", json={"name": name, **extra})
    assert r.status_code == 201, r.text
    return r.json()


# --- projects ---------------------------------------------------------------

def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_project_crud(client):
    p = make_project(client, "Alpha", description="first")
    assert p["status"] == "active"

    assert client.get(f"/api/projects/{p['id']}").json() == p
    assert [x["id"] for x in client.get("/api/projects").json()] == [p["id"]]

    r = client.patch(f"/api/projects/{p['id']}", json={"name": "Beta", "status": "paused"})
    assert r.status_code == 200
    assert (r.json()["name"], r.json()["status"]) == ("Beta", "paused")
    assert r.json()["description"] == "first"  # untouched

    assert client.delete(f"/api/projects/{p['id']}?confirm=true").status_code == 204
    assert client.get(f"/api/projects/{p['id']}").status_code == 404
    assert client.delete(f"/api/projects/{p['id']}?confirm=true").status_code == 404


def test_list_status_filter(client):
    make_project(client, "A")
    make_project(client, "B", status="archived")
    assert [p["name"] for p in client.get("/api/projects?status=archived").json()] == ["B"]
    assert client.get("/api/projects?status=bogus").status_code == 422


@pytest.mark.parametrize(
    "payload",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 401},
        {"name": "x" * 201},
        {"name": "ok", "status": "bogus"},
        {"name": "ok", "unknown": 1},
        {},
    ],
)
def test_create_project_rejects_bad_input(client, payload):
    assert client.post("/api/projects", json=payload).status_code == 422
    assert client.get("/api/projects").json() == []


def test_update_rejects_bad_input_and_missing(client):
    p = make_project(client)
    assert client.patch(f"/api/projects/{p['id']}", json={"name": " "}).status_code == 422
    assert client.patch(f"/api/projects/{p['id']}", json={"id": 5}).status_code == 422
    assert client.patch("/api/projects/999", json={"name": "x"}).status_code == 404
    assert client.get(f"/api/projects/{p['id']}").json()["name"] == "Alpha"


def test_non_json_body_is_rejected(client):
    r = client.post("/api/projects", content="name=x",
                    headers={"content-type": "text/plain"})
    assert r.status_code == 422


# --- notes & actions --------------------------------------------------------

def test_notes_flow(client):
    p = make_project(client)
    n = client.post(f"/api/projects/{p['id']}/notes", json={"body": "first"})
    assert n.status_code == 201
    nid = n.json()["id"]
    assert client.patch(f"/api/notes/{nid}", json={"body": "edited"}).json()["body"] == "edited"
    assert [x["body"] for x in client.get(f"/api/projects/{p['id']}/notes").json()] == ["edited"]
    assert client.delete(f"/api/notes/{nid}").status_code == 204
    assert client.delete(f"/api/notes/{nid}").status_code == 404
    assert client.patch(f"/api/notes/{nid}", json={"body": "x"}).status_code == 404


def test_note_validation_and_missing_project(client):
    p = make_project(client)
    assert client.post(f"/api/projects/{p['id']}/notes", json={"body": " "}).status_code == 422
    assert client.post("/api/projects/999/notes", json={"body": "x"}).status_code == 404
    assert client.get("/api/projects/999/notes").status_code == 404


def test_actions_flow(client):
    p = make_project(client)
    a1 = client.post(f"/api/projects/{p['id']}/actions", json={"title": "one"}).json()
    a2 = client.post(f"/api/projects/{p['id']}/actions", json={"title": "two"}).json()
    assert a1["done"] is False

    done = client.patch(f"/api/actions/{a1['id']}", json={"done": True}).json()
    assert done["done"] is True and done["completed_at"]

    listed = client.get(f"/api/projects/{p['id']}/actions").json()
    assert [a["id"] for a in listed] == [a2["id"], a1["id"]]
    open_only = client.get(f"/api/projects/{p['id']}/actions?include_done=false").json()
    assert [a["id"] for a in open_only] == [a2["id"]]

    both = client.patch(f"/api/actions/{a2['id']}", json={"title": "renamed", "done": True})
    assert both.json()["title"] == "renamed" and both.json()["done"] is True

    assert client.delete(f"/api/actions/{a1['id']}").status_code == 204
    assert client.delete(f"/api/actions/{a1['id']}").status_code == 404


def test_action_validation(client):
    p = make_project(client)
    a = client.post(f"/api/projects/{p['id']}/actions", json={"title": "x"}).json()
    assert client.patch(f"/api/actions/{a['id']}", json={}).status_code == 422
    assert client.patch(f"/api/actions/{a['id']}", json={"title": " "}).status_code == 422
    assert client.patch("/api/actions/999", json={"done": True}).status_code == 404
    assert client.post(f"/api/projects/{p['id']}/actions", json={"title": ""}).status_code == 422


def test_project_delete_cascades_via_api(client):
    p = make_project(client)
    n = client.post(f"/api/projects/{p['id']}/notes", json={"body": "n"}).json()
    a = client.post(f"/api/projects/{p['id']}/actions", json={"title": "a"}).json()
    assert client.delete(f"/api/projects/{p['id']}?confirm=true").status_code == 204
    assert client.patch(f"/api/notes/{n['id']}", json={"body": "x"}).status_code == 404
    assert client.patch(f"/api/actions/{a['id']}", json={"done": True}).status_code == 404


# --- search -----------------------------------------------------------------

def test_search_endpoint(client):
    p = make_project(client, "Rocket Engine", description="propulsion")
    client.post(f"/api/projects/{p['id']}/notes", json={"body": "tested the nozzle"})
    make_project(client, "Garden")

    r = client.get("/api/search", params={"q": "rocket nozzle"})
    assert r.status_code == 200
    [hit] = r.json()
    assert hit["project"]["id"] == p["id"]
    assert {m["kind"] for m in hit["matches"]} == {"project", "note"}

    assert client.get("/api/search", params={"q": ""}).json() == []
    assert client.get("/api/search").json() == []
    assert client.get("/api/search", params={"q": 'a" OR (x'}).status_code == 200
    assert client.get("/api/search", params={"q": "x" * 201}).status_code == 422
    assert client.get("/api/search", params={"q": "x", "limit": 0}).status_code == 422


def test_search_reflects_edits_and_deletes(client):
    p = make_project(client, "Kayak")
    assert len(client.get("/api/search", params={"q": "kayak"}).json()) == 1
    client.patch(f"/api/projects/{p['id']}", json={"name": "Canoe"})
    assert client.get("/api/search", params={"q": "kayak"}).json() == []
    client.delete(f"/api/projects/{p['id']}?confirm=true")
    assert client.get("/api/search", params={"q": "canoe"}).json() == []


# --- security & lifecycle ---------------------------------------------------

def test_foreign_host_header_rejected(tmp_path):
    app = create_app(tmp_path / "bb4.db")
    with TestClient(app, base_url="http://evil.example") as c:
        assert c.get("/api/health").status_code == 400


def test_no_cors_headers(client):
    r = client.get("/api/health", headers={"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_data_persists_across_restarts(tmp_path):
    path = tmp_path / "bb4.db"
    with TestClient(create_app(path), base_url="http://localhost") as c:
        make_project(c, "Persistent")
    with TestClient(create_app(path), base_url="http://localhost") as c:
        assert [p["name"] for p in c.get("/api/projects").json()] == ["Persistent"]


def test_startup_migrates_and_backs_up_older_database(tmp_path):
    only_v1 = tmp_path / "v1"
    only_v1.mkdir()
    shutil.copy(MIGRATIONS_DIR / "0001_initial.sql", only_v1)
    path = tmp_path / "data" / "bb4.db"
    old = connect(path)
    migrate(old, only_v1)
    old.execute(
        "INSERT INTO projects (name, created_at, updated_at) VALUES ('Legacy', 't', 't')"
    )
    old.commit()
    old.close()

    with TestClient(create_app(path), base_url="http://localhost") as c:
        assert [p["name"] for p in c.get("/api/projects").json()] == ["Legacy"]
        assert len(c.get("/api/search", params={"q": "legacy"}).json()) == 1
    assert len(list((tmp_path / "data" / "backups").glob("bb4-v1-*.db"))) == 1


def test_concurrent_requests(client):
    def create(i):
        return client.post("/api/projects", json={"name": f"P{i}"}).status_code

    with ThreadPoolExecutor(max_workers=8) as pool:
        codes = list(pool.map(create, range(24)))
    assert codes == [201] * 24
    assert len(client.get("/api/projects").json()) == 24


# --- delete safety ----------------------------------------------------------

def test_delete_requires_confirmation(client):
    p = make_project(client)
    assert client.delete(f"/api/projects/{p['id']}").status_code == 400
    assert client.delete(f"/api/projects/{p['id']}?confirm=false").status_code == 400
    assert client.get(f"/api/projects/{p['id']}").status_code == 200


def test_delete_writes_recoverable_snapshot(tmp_path):
    import json

    path = tmp_path / "data" / "bb4.db"
    with TestClient(create_app(path), base_url="http://localhost") as c:
        p = make_project(c, "Precious", description="keep me")
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "important note"})
        c.post(f"/api/projects/{p['id']}/actions", json={"title": "do thing"})
        assert c.delete(f"/api/projects/{p['id']}?confirm=true").status_code == 204
        assert c.get(f"/api/projects/{p['id']}").status_code == 404

    [snap] = (tmp_path / "data" / "deleted").glob(f"project-{p['id']}-*.json")
    data = json.loads(snap.read_text(encoding="utf-8"))
    assert data["project"]["name"] == "Precious"
    assert [n["body"] for n in data["notes"]] == ["important note"]
    assert [a["title"] for a in data["next_actions"]] == ["do thing"]


def test_delete_missing_project_writes_nothing(tmp_path):
    path = tmp_path / "data" / "bb4.db"
    with TestClient(create_app(path), base_url="http://localhost") as c:
        assert c.delete("/api/projects/999?confirm=true").status_code == 404
    assert not (tmp_path / "data" / "deleted").exists()


def test_failed_snapshot_aborts_delete(tmp_path):
    path = tmp_path / "data" / "bb4.db"
    with TestClient(create_app(path), base_url="http://localhost",
                    raise_server_exceptions=False) as c:
        p = make_project(c)
        # A file where the snapshot directory should be makes the write fail.
        (tmp_path / "data" / "deleted").write_text("not a directory")
        assert c.delete(f"/api/projects/{p['id']}?confirm=true").status_code == 500
        assert c.get(f"/api/projects/{p['id']}").status_code == 200  # still there
