import pytest
from fastapi.testclient import TestClient

from bb4.llm import ProviderTimeout, ProviderUnavailable
from bb4.llm.fake import FakeProvider
from bb4.main import create_app
from bb4.web import WebResult


class SpyWeb:
    name = "SpyWeb"
    calls: list[str]

    def __init__(self):
        self.calls = []

    def search(self, query, limit=5):
        self.calls.append(query)
        return [WebResult("Dobsonian telescope history", "https://example.org/r",
                          "A short history of the Dobsonian telescope.", "SpyWeb")]


def make(tmp_path, provider, web):
    app = create_app(
        tmp_path / "bb4.db",
        provider_factory=lambda conn: provider,
        web_provider_factory=lambda: [web],
    )
    return TestClient(app, base_url="http://localhost")


@pytest.fixture
def env(tmp_path):
    fake, web = FakeProvider("Here you go [1]."), SpyWeb()
    with make(tmp_path, fake, web) as c:
        p = c.post("/api/projects", json={"name": "Aurora telescope"}).json()
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "plywood tube decision pending"})
        yield c, fake, web


def test_chat_flow(env):
    c, fake, web = env
    chat = c.post("/api/chats", json={}).json()
    assert chat["title"] == "New chat"

    r = c.post(f"/api/chats/{chat['id']}/messages", json={"content": "What about the plywood tube?"})
    assert r.status_code == 200
    msg = r.json()
    assert msg["role"] == "assistant" and msg["content"] == "Here you go [1]."
    assert msg["meta"]["grounded"] is True and msg["meta"]["cited"] == [1]
    assert msg["meta"]["model"] == "fake-model"
    assert web.calls == []                       # web off by default

    detail = c.get(f"/api/chats/{chat['id']}").json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert detail["chat"]["title"].startswith("What about the plywood")
    assert [x["id"] for x in c.get("/api/chats").json()] == [chat["id"]]


def test_web_only_when_requested(env):
    c, fake, web = env
    chat = c.post("/api/chats", json={}).json()
    c.post(f"/api/chats/{chat['id']}/messages", json={"content": "dobsonian telescope history"})
    assert web.calls == []
    r = c.post(f"/api/chats/{chat['id']}/messages",
               json={"content": "dobsonian telescope history", "web": True})
    assert web.calls == ["dobsonian telescope history"]
    meta = r.json()["meta"]
    assert meta["web"]["used"] is True
    assert any(s["kind"] == "web" and s["url"] == "https://example.org/r" for s in meta["sources"])


def test_delete_requires_confirmation_and_only_removes_the_chat(env):
    c, *_ = env
    chat = c.post("/api/chats", json={}).json()
    c.post(f"/api/chats/{chat['id']}/messages", json={"content": "plywood tube"})
    assert c.delete(f"/api/chats/{chat['id']}").status_code == 400
    assert c.get(f"/api/chats/{chat['id']}").status_code == 200
    assert c.delete(f"/api/chats/{chat['id']}?confirm=true").status_code == 204
    assert c.get(f"/api/chats/{chat['id']}").status_code == 404
    assert c.delete(f"/api/chats/{chat['id']}?confirm=true").status_code == 404
    assert len(c.get("/api/projects").json()) == 1  # projects untouched


def test_validation_and_unknown_chat(env):
    c, *_ = env
    chat = c.post("/api/chats", json={}).json()
    assert c.post(f"/api/chats/{chat['id']}/messages", json={"content": ""}).status_code == 422
    assert c.post(f"/api/chats/{chat['id']}/messages", json={"content": "x" * 4001}).status_code == 422
    assert c.post(f"/api/chats/{chat['id']}/messages", json={"content": "hi", "bogus": 1}).status_code == 422
    assert c.post("/api/chats/999/messages", json={"content": "hello there"}).status_code == 404
    assert c.get("/api/chats/999").status_code == 404


@pytest.mark.parametrize("error,status", [(ProviderUnavailable("Ollama is down"), 503),
                                          (ProviderTimeout("too slow"), 504)])
def test_model_errors_map_cleanly_and_save_nothing(tmp_path, error, status):
    with make(tmp_path, FakeProvider(error=error), SpyWeb()) as c:
        chat = c.post("/api/chats", json={}).json()
        r = c.post(f"/api/chats/{chat['id']}/messages", json={"content": "hello there"})
        assert r.status_code == status and r.json()["detail"] == str(error)
        assert c.get(f"/api/chats/{chat['id']}").json()["messages"] == []
