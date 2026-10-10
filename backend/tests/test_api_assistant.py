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
