import json

import pytest
from fastapi.testclient import TestClient

from bb4.llm import (
    BadModelOutput, ProviderBusy, ProviderError, ProviderTimeout, ProviderUnavailable,
)
from bb4.llm.fake import FakeProvider
from bb4.main import create_app


def make_client(tmp_path, provider):
    app = create_app(tmp_path / "bb4.db", provider_factory=lambda conn: provider)
    return TestClient(app, base_url="http://localhost")


@pytest.fixture
def setup(tmp_path):
    fake = FakeProvider("Summary text [1].")
    with make_client(tmp_path, fake) as c:
        p = c.post("/api/projects", json={"name": "Aurora", "description": "telescope"}).json()
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "mirror grinding"})
        c.post(f"/api/projects/{p['id']}/actions", json={"title": "Order compound"})
        yield c, fake, p


def test_status(setup):
    c, fake, _ = setup
    s = c.get("/api/llm/status").json()
    assert s["reachable"] is True and s["model"] == "fake-model" and s["error"] is None


def test_status_when_model_server_is_down(tmp_path):
    with make_client(tmp_path, FakeProvider(reachable=False)) as c:
        r = c.get("/api/llm/status")
        assert r.status_code == 200  # status itself never errors
        assert r.json()["reachable"] is False and r.json()["error"]


def test_summary_endpoint(setup):
    c, fake, p = setup
    r = c.post(f"/api/projects/{p['id']}/ai/summary")
    assert r.status_code == 200
    body = r.json()
    assert body["summary"] == "Summary text [1]." and body["cited"] == [1]
    assert body["model"] == "fake-model" and body["omitted"] == 0
    kinds = [s["kind"] for s in body["sources"]]
    assert kinds[0] == "project" and set(kinds) == {"project", "note", "action"}
    assert "Aurora" in fake.calls[0]["messages"][1].content


def test_suggestions_endpoint_does_not_create_actions(setup):
    c, fake, p = setup
    fake._reply = json.dumps({"suggestions": [{"title": "Test the mirror", "why": "w", "sources": [2]}]})
    r = c.post(f"/api/projects/{p['id']}/ai/suggestions")
    assert r.status_code == 200
    [s] = r.json()["suggestions"]
    assert s == {"title": "Test the mirror", "why": "w", "sources": [2]}
    titles = [a["title"] for a in c.get(f"/api/projects/{p['id']}/actions").json()]
    assert titles == ["Order compound"]  # nothing was created

    # Accepting is an explicit, ordinary API call by the user.
    assert c.post(f"/api/projects/{p['id']}/actions", json={"title": s["title"]}).status_code == 201


def test_unknown_project_is_404_and_model_untouched(setup):
    c, fake, _ = setup
    assert c.post("/api/projects/999/ai/summary").status_code == 404
    assert c.post("/api/projects/999/ai/suggestions").status_code == 404
    assert fake.calls == []


@pytest.mark.parametrize(
    "error,status",
    [
        (ProviderUnavailable("Ollama is not running"), 503),
        (ProviderTimeout("too slow"), 504),
        (ProviderBusy("busy"), 409),
        (BadModelOutput("garbled"), 502),
        (ProviderError("model missing"), 502),
    ],
)
def test_provider_failures_map_to_clear_http_errors(tmp_path, error, status):
    with make_client(tmp_path, FakeProvider(error=error)) as c:
        p = c.post("/api/projects", json={"name": "P"}).json()
        # An empty project is answered without the model, so give it content.
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "something to work with"})
        for path in ("ai/summary", "ai/suggestions"):
            r = c.post(f"/api/projects/{p['id']}/{path}")
            assert r.status_code == status
            assert r.json()["detail"] == str(error)


def test_choose_model_validates_and_persists(tmp_path, monkeypatch):
    # Use the real factory (with the default Ollama adapter) but no network:
    # status() of an unreachable server must still answer 200.
    monkeypatch.setenv("BB4_OLLAMA_URL", "http://127.0.0.1:9")  # nothing listens here
    app = create_app(tmp_path / "bb4.db")
    with TestClient(app, base_url="http://localhost") as c:
        r = c.put("/api/llm/model", json={"model": "qwen2.5:3b"})
        assert r.status_code == 200 and r.json()["model"] == "qwen2.5:3b"
        assert r.json()["reachable"] is False
        assert c.get("/api/llm/status").json()["model"] == "qwen2.5:3b"
        for bad in ("", "has space", "a;b", "x" * 101):
            assert c.put("/api/llm/model", json={"model": bad}).status_code == 422
        assert c.put("/api/llm/model", json={"model": "m", "extra": 1}).status_code == 422
        assert c.get("/api/llm/status").json()["model"] == "qwen2.5:3b"  # unchanged


def test_remote_model_url_is_refused_by_the_api(tmp_path, monkeypatch):
    monkeypatch.setenv("BB4_OLLAMA_URL", "https://api.example.com")
    app = create_app(tmp_path / "bb4.db")
    with TestClient(app, base_url="http://localhost") as c:
        r = c.get("/api/llm/status")
        assert r.status_code == 422 and "this machine" in r.json()["detail"]
        p = c.post("/api/projects", json={"name": "P"}).json()
        assert c.post(f"/api/projects/{p['id']}/ai/summary").status_code == 422


def test_empty_project_is_answered_without_the_model(tmp_path):
    fake = FakeProvider("padded model text")
    with make_client(tmp_path, fake) as c:
        p = c.post("/api/projects", json={"name": "Empty"}).json()
        s = c.post(f"/api/projects/{p['id']}/ai/summary").json()
        g = c.post(f"/api/projects/{p['id']}/ai/suggestions").json()
        assert s["generated"] is False and "nothing in this project yet" in s["summary"]
        assert g["generated"] is False and g["suggestions"] == []
        assert fake.calls == []  # the model was never asked
        # ...and it still works once there is something to work with
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "first note"})
        s2 = c.post(f"/api/projects/{p['id']}/ai/summary").json()
        assert s2["generated"] is True and s2["summary"] == "padded model text"
