import json

import httpx
import pytest
from fastapi.testclient import TestClient

from bb4.llm.base import Completion, Message
from bb4.llm.errors import ProviderBusy, ProviderError, ProviderTimeout, ProviderUnavailable
from bb4.llm.fake import FakeProvider
from bb4.llm.ollama import OllamaProvider
from bb4.llm.tasks import generation_slot
from bb4.main import create_app

NDJSON = {"Accept": "application/x-ndjson"}


def lines(*objs):
    return "".join(json.dumps(o) + "\n" for o in objs).encode()


def ollama(handler):
    return OllamaProvider("qwen2.5:7b", transport=httpx.MockTransport(handler))


# --- Ollama adapter ----------------------------------------------------------------

def test_ollama_stream_yields_pieces_then_a_completion():
    seen = {}

    def handler(req):
        seen["json"] = json.loads(req.content)
        return httpx.Response(200, content=lines(
            {"message": {"content": "Hel"}, "done": False},
            {"message": {"content": "lo"}, "done": False},
            {"message": {"content": ""}, "done": True, "model": "qwen2.5:7b",
             "prompt_eval_count": 7, "eval_count": 2},
        ))

    out = list(ollama(handler).stream([Message("user", "hi")]))
    assert out[:2] == ["Hel", "lo"]
    final = out[-1]
    assert isinstance(final, Completion)
    assert (final.text, final.prompt_tokens, final.completion_tokens) == ("Hello", 7, 2)
    assert seen["json"]["stream"] is True


def test_ollama_stream_error_mapping():
    with pytest.raises(ProviderError, match="isn't installed"):
        list(ollama(lambda r: httpx.Response(404, json={"error": "nope"})).stream([Message("user", "x")]))
    with pytest.raises(ProviderError, match="exploded"):
        list(ollama(lambda r: httpx.Response(200, content=lines({"error": "exploded"}))).stream([]))
    with pytest.raises(ProviderError, match="stopped before"):
        list(ollama(lambda r: httpx.Response(
            200, content=lines({"message": {"content": "a"}, "done": False}))).stream([]))
    with pytest.raises(ProviderError, match="Unexpected"):
        list(ollama(lambda r: httpx.Response(200, content=b"not json\n")).stream([]))

    def down(req):
        raise httpx.ConnectError("refused")

    with pytest.raises(ProviderUnavailable):
        list(ollama(down).stream([]))

    def slow(req):
        raise httpx.ReadTimeout("slow")

    with pytest.raises(ProviderTimeout):
        list(ollama(slow).stream([]))


# --- HTTP API ----------------------------------------------------------------------

@pytest.fixture
def api(tmp_path):
    fake = FakeProvider("You have 175 euros left [1].")
    app = create_app(tmp_path / "bb4.db", provider_factory=lambda conn: fake)
    with TestClient(app, base_url="http://localhost") as c:
        c.fake = fake  # type: ignore[attr-defined]
        p = c.post("/api/projects", json={"name": "Telescope"}).json()
        c.post(f"/api/projects/{p['id']}/notes", json={"body": "Budget is 175 euros left"})
        c.chat_id = c.post("/api/chats", json={"project_id": p["id"]}).json()["id"]  # type: ignore[attr-defined]
        yield c


def events(resp):
    return [json.loads(line) for line in resp.text.splitlines() if line.strip()]


def test_streamed_turn_sends_deltas_then_the_saved_message(api):
    r = api.post(f"/api/chats/{api.chat_id}/messages",
                 json={"content": "How much budget is left?"}, headers=NDJSON)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/x-ndjson")
    ev = events(r)
    assert [e["type"] for e in ev[:-1]] == ["delta"] * (len(ev) - 1)
    assert "".join(e["text"] for e in ev[:-1]) == "You have 175 euros left [1]."
    done = ev[-1]
    assert done["type"] == "done"
    assert done["message"]["content"] == "You have 175 euros left [1]."
    assert done["message"]["meta"]["cited"] == [1]
    # and it was saved exactly once
    saved = api.get(f"/api/chats/{api.chat_id}").json()["messages"]
    assert [m["role"] for m in saved] == ["user", "assistant"]


def test_plain_json_still_works_without_the_streaming_header(api):
    r = api.post(f"/api/chats/{api.chat_id}/messages", json={"content": "How much budget is left?"})
    assert r.status_code == 200
    assert r.json()["content"] == "You have 175 euros left [1]."


def test_streamed_text_is_cleaned_in_the_final_message(api):
    api.fake._reply = "ANSWER: Plywood, I think."
    ev = events(api.post(f"/api/chats/{api.chat_id}/messages",
                         json={"content": "tube?"}, headers=NDJSON))
    assert ev[-1]["type"] == "done"
    assert ev[-1]["message"]["content"] == "Plywood, I think."


def test_bad_requests_are_normal_http_errors_before_streaming(api):
    assert api.post("/api/chats/999/messages", json={"content": "hi"}, headers=NDJSON).status_code == 404
    assert api.post(f"/api/chats/{api.chat_id}/messages", json={"content": "   "},
                    headers=NDJSON).status_code == 422


def test_model_failure_is_an_error_event_and_saves_nothing(api):
    api.fake._error = ProviderUnavailable("Ollama doesn't seem to be running.")
    r = api.post(f"/api/chats/{api.chat_id}/messages", json={"content": "budget?"}, headers=NDJSON)
    ev = events(r)
    assert ev[-1] == {"type": "error", "detail": "Ollama doesn't seem to be running.",
                      "kind": "ProviderUnavailable"}
    assert api.get(f"/api/chats/{api.chat_id}").json()["messages"] == []


def test_busy_model_is_reported_as_an_error_event(api):
    with generation_slot():
        r = api.post(f"/api/chats/{api.chat_id}/messages", json={"content": "budget?"},
                     headers=NDJSON)
    assert events(r)[-1]["kind"] == ProviderBusy.__name__
    # and the slot is free again afterwards
    ok = api.post(f"/api/chats/{api.chat_id}/messages", json={"content": "budget?"}, headers=NDJSON)
    assert events(ok)[-1]["type"] == "done"


def test_closing_a_stream_early_frees_the_generation_slot(api):
    from bb4.chat import service
    from bb4.db import connect

    conn = connect(api.app.state.db_path, check_same_thread=False)
    try:
        turn = service.prepare(conn, [], api.chat_id, "How much budget is left?")
        it = service.stream_events(conn, api.fake, turn)
        assert next(it)["type"] == "delta"
        it.close()  # what Cancel does
        with generation_slot():  # would raise ProviderBusy if the slot were still held
            pass
        assert api.get(f"/api/chats/{api.chat_id}").json()["messages"] == []
    finally:
        conn.close()