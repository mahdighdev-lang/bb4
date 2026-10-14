"""Programming requests go to the coding model; everything else stays put."""

import pytest
from fastapi.testclient import TestClient

from bb4.chat import service
from bb4.chat.coding import is_coding_request
from bb4.errors import ValidationError
from bb4.llm import service as llm_service
from bb4.llm.base import ProviderStatus
from bb4.llm.fake import FakeProvider
from bb4.main import create_app
from bb4.repositories import chats, settings


@pytest.mark.parametrize("text", [
    "Write a python script that renames my photos by date",
    "Why does this function return None?",
    "fix this:\n```py\nprint(x\n```",
    'Traceback (most recent call last):\n  File "app.py", line 3, in <module>\nKeyError: \'id\'',
    "TypeError: Cannot read properties of undefined (reading 'map')",
    "How do I deploy my react app to firebase hosting?",
    "Refactor the login endpoint to use async",
    "def add(a, b):\n    return a + b\nimport os",
    "create a FastAPI endpoint that returns the user list",
    "can you write unit tests for the parser?",
])
def test_coding_requests(text):
    assert is_coding_request(text)


@pytest.mark.parametrize("text", [
    "What is the budget of the python project?",
    "What's still open on the telescope?",
    "and the budget?",
    "Summarise my website prototype",
    "When was the shed foundation poured?",
    "How do I get to the hardware store?",
    "Tell me about the react workshop I went to",
])
def test_not_coding_requests(text):
    assert not is_coding_request(text)


def test_coding_question_goes_to_the_coding_model(db):
    chat_model, coder = FakeProvider("chat answer"), FakeProvider("```py\nx = 1\n```",
                                                                  model="coder")
    chat = chats.create(db)
    msg = service.answer(db, chat_model, [], chat["id"], "Write a python function to add",
                         code_provider=coder)
    assert msg["meta"]["mode"] == "code" and msg["meta"]["model"] == "coder"
    assert not chat_model.calls and coder.calls[0]["max_tokens"] == service.MAX_CODE_TOKENS
    assert "software engineer" in coder.calls[0]["messages"][0].content


def test_other_questions_stay_with_the_chat_model(db):
    chat_model, coder = FakeProvider("chat answer"), FakeProvider("x", model="coder")
    chat = chats.create(db)
    msg = service.answer(db, chat_model, [], chat["id"], "What's still open?",
                         code_provider=coder)
    assert msg["meta"]["mode"] == "chat" and not coder.calls
    assert "software engineer" not in chat_model.calls[0]["messages"][0].content


def test_without_a_coding_model_the_chat_model_answers_code(db):
    chat_model = FakeProvider("```py\nx = 1\n```")
    chat = chats.create(db)
    msg = service.answer(db, chat_model, [], chat["id"], "Write a python function to add")
    assert msg["meta"]["mode"] == "chat" and chat_model.calls


def test_code_mode_keeps_line_breaks_in_history(db):
    coder = FakeProvider("```py\ndef f():\n    return 1\n```", model="coder")
    chat = chats.create(db)
    service.answer(db, FakeProvider(), [], chat["id"], "Write a python function f",
                   code_provider=coder)
    service.answer(db, FakeProvider(), [], chat["id"], "Now fix this function to return 2",
                   code_provider=coder)
    history = [m.content for m in coder.calls[1]["messages"] if m.role == "assistant"]
    assert "def f():\n    return 1" in history[0]


def test_code_model_setting(db, monkeypatch):
    monkeypatch.setenv("BB4_CODE_MODEL", "qwen2.5-coder:7b")
    assert llm_service.code_model(db) == "qwen2.5-coder:7b"
    settings.set_value(db, "code_model", "off")
    assert llm_service.code_model(db) is None
    settings.set_value(db, "code_model", "deepseek-coder:6.7b")
    assert llm_service.code_model(db) == "deepseek-coder:6.7b"
    with pytest.raises(ValidationError):
        settings.set_value(db, "code_model", "bad model name!")


def test_code_provider_only_when_installed(db, monkeypatch):
    monkeypatch.setenv("BB4_CODE_MODEL", "qwen2.5-coder:7b")
    monkeypatch.setattr(llm_service, "_installed", None)

    def status(self):
        return ProviderStatus("ollama", "x", True, self.model, False, ["qwen2.5:7b"])

    monkeypatch.setattr(llm_service.OllamaProvider, "status", status)
    assert llm_service.default_code_provider_factory(db) is None

    monkeypatch.setattr(llm_service, "_installed", None)
    monkeypatch.setattr(
        llm_service.OllamaProvider, "status",
        lambda self: ProviderStatus("ollama", "x", True, self.model, True,
                                    ["qwen2.5:7b", "qwen2.5-coder:7b"]))
    p = llm_service.default_code_provider_factory(db)
    assert p.model == "qwen2.5-coder:7b" and p.num_ctx == llm_service.CODE_NUM_CTX


def test_api_routes_and_settings(tmp_path):
    chat_model, coder = FakeProvider("chat"), FakeProvider("```py\nx=1\n```", model="coder")

    def code_factory(conn):
        return coder if llm_service.code_model(conn) else None

    app = create_app(tmp_path / "bb4.db", provider_factory=lambda conn: chat_model,
                     web_provider_factory=lambda: [], embedder=None,
                     code_provider_factory=code_factory)
    with TestClient(app, base_url="http://localhost") as c:
        r = c.put("/api/llm/code-model", json={"model": "coder"}).json()
        assert r == {"model": "coder", "enabled": True, "installed": True}
        chat = c.post("/api/chats", json={}).json()
        msg = c.post(f"/api/chats/{chat['id']}/messages",
                     json={"content": "Write a python script that prints hello"}).json()
        assert msg["meta"]["mode"] == "code" and msg["meta"]["model"] == "coder"

        assert c.put("/api/llm/code-model", json={"model": "off"}).json() == {
            "model": None, "enabled": False, "installed": False}
        msg = c.post(f"/api/chats/{chat['id']}/messages",
                     json={"content": "Write a python script that prints bye"}).json()
        assert msg["meta"]["mode"] == "chat" and msg["meta"]["model"] == chat_model.model
