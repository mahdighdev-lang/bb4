"""Keyword + semantic retrieval in chat, and the fallback when embeddings are off."""

import pytest
from fastapi.testclient import TestClient
from test_semantic import SYN, add_file

from bb4.chat import service
from bb4.chat.retrieval import retrieve
from bb4.llm.errors import ProviderUnavailable
from bb4.llm.fake import FakeProvider
from bb4.main import create_app
from bb4.repositories import chats, notes, projects
from bb4.semantic import index
from bb4.semantic.embedder import FakeEmbedder
from bb4.semantic.service import SemanticSearch


@pytest.fixture
def world(db):
    scope = projects.create(db, "Telescope", "Building an 8-inch dobsonian")
    note = notes.add(db, scope["id"], "The tube budget is 250 EUR; plywood was decided.")
    garden = projects.create(db, "Garden")
    notes.add(db, garden["id"], "Plant tomatoes in May.")
    return {"scope": scope, "garden": garden, "note": note}


def hits_for(db, query, **kw):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    return index.search(db, e, query, min_score=0.1, **kw)


def test_paraphrase_found_only_with_semantic_hits(db, world):
    kws = ["much", "cost"]  # the note says "budget", never "cost"
    assert not any(ev.kind == "note" for ev in retrieve(db, kws))
    ev = retrieve(db, kws, semantic=hits_for(db, "how much does the scope cost"))
    assert any(e.kind == "note" and "250 EUR" in e.text for e in ev)
    assert ev[0].kind == "project" and ev[0].ref_id == world["scope"]["id"]


def test_project_chat_drops_other_projects_semantic_hits(db, world):
    hits = hits_for(db, "plant tomatoes in may")
    assert any(h.project_id == world["garden"]["id"] for h in hits)
    ev = retrieve(db, ["tomatoes"], project_id=world["scope"]["id"], semantic=hits)
    assert ev and all(e.project_id == world["scope"]["id"] for e in ev)


def test_found_by_both_ranks_first(db, world):
    hits = hits_for(db, "tube budget")
    ev = retrieve(db, ["tube", "budget"], semantic=hits)
    assert ev[0].ref_id == world["scope"]["id"]


def test_semantic_file_hit_gives_the_matching_passage(db, world):
    text = "\n\n".join(
        ["Intro " + "filler " * 150, "Section two " + "filler " * 150,
         "The dobsonian mirror costs 180 EUR from the supplier."])
    add_file(db, "docs/shopping.md", text, world["scope"]["id"])
    hits = hits_for(db, "what is the price of the scope mirror")
    ev = retrieve(db, ["price", "mirror"], semantic=hits)
    files = [e for e in ev if e.kind == "file"]
    assert files and "180 EUR" in files[0].text
    assert files[0].path and files[0].path.endswith("shopping.md")


def test_long_note_is_represented_by_the_matching_passage(db, world):
    body = "Background " + " ".join(f"word{i}" for i in range(250)) + "\n\nFinal answer: the eyepiece costs 90 EUR."
    notes.add(db, world["scope"]["id"], body)
    ev = retrieve(db, ["eyepiece", "price"], semantic=hits_for(db, "eyepiece price"))
    assert any(e.kind == "note" and "90 EUR" in e.text for e in ev)


def test_chat_turn_uses_semantic_search(db, world):
    semantic = SemanticSearch(FakeEmbedder(SYN), min_score=0.1)
    fake = FakeProvider("It is 250 EUR [2].")
    chat = chats.create(db)
    msg = service.answer(db, fake, [], chat["id"], "How much will the scope cost?",
                         semantic=semantic)
    assert any(s["kind"] == "note" for s in msg["meta"]["sources"])
    assert "250 EUR" in fake.calls[0]["messages"][-1].content


def test_chat_catches_up_on_a_note_written_just_before(db, world):
    semantic = SemanticSearch(FakeEmbedder(SYN), min_score=0.1)
    chat = chats.create(db)
    service.answer(db, FakeProvider("ok"), [], chat["id"], "hello there", semantic=semantic)
    notes.add(db, world["garden"]["id"], "The kayak paddles are in the shed.")
    fake = FakeProvider("In the shed [1].")
    service.answer(db, fake, [], chat["id"], "where did I leave the kayak paddles?",
                   semantic=semantic)
    assert "shed" in fake.calls[0]["messages"][-1].content


def test_unavailable_embedder_falls_back_and_backs_off(db, world):
    e = FakeEmbedder(error=ProviderUnavailable("down"))
    semantic = SemanticSearch(e)
    chat = chats.create(db)
    fake = FakeProvider("Budget is 250 EUR [2].")
    msg = service.answer(db, fake, [], chat["id"], "telescope tube budget", semantic=semantic)
    assert any(s["kind"] == "note" for s in msg["meta"]["sources"])  # keywords still work
    assert not semantic.available() and "down" in semantic.last_error
    calls = e.calls
    service.answer(db, fake, [], chat["id"], "telescope tube budget", semantic=semantic)
    assert e.calls == calls  # not retried within the back-off window


def test_follow_up_uses_the_previous_question_for_semantic_search(db, world):
    seen = []

    class Spy(FakeEmbedder):
        def embed_query(self, text):
            seen.append(text)
            return super().embed_query(text)

    semantic = SemanticSearch(Spy(SYN), min_score=0.1)
    chat = chats.create(db)
    service.answer(db, FakeProvider("ok"), [], chat["id"], "what about the telescope?",
                   semantic=semantic)
    service.answer(db, FakeProvider("ok"), [], chat["id"], "and the cost?", semantic=semantic)
    assert "telescope" in seen[-1] and "cost" in seen[-1]


# --- app wiring -------------------------------------------------------------------

def make(tmp_path, embedder):
    fake = FakeProvider("Here [1].")
    app = create_app(tmp_path / "bb4.db", provider_factory=lambda conn: fake,
                     web_provider_factory=lambda: [], embedder=embedder)
    return TestClient(app, base_url="http://localhost"), fake


def test_api_chat_finds_paraphrase_and_reports_status(tmp_path):
    client, fake = make(tmp_path, FakeEmbedder(SYN))
    with client as c:
        semantic = c.app.state.semantic
        semantic.min_score = 0.1
        p = c.post("/api/projects", json={"name": "Telescope"}).json()
        c.post(f"/api/projects/{p['id']}/notes",
               json={"body": "The tube budget is 250 EUR; plywood was decided."})
        if semantic._bg:
            semantic._bg.join(5)
        chat = c.post("/api/chats", json={}).json()
        msg = c.post(f"/api/chats/{chat['id']}/messages",
                     json={"content": "How much will the scope cost?"}).json()
        assert any(s["kind"] == "note" for s in msg["meta"]["sources"])
        status = c.get("/api/semantic/status").json()
        assert status["enabled"] and status["pending"] == 0 and status["available"]
        assert c.post("/api/semantic/sync").status_code == 202


def test_semantic_search_off(tmp_path):
    client, _ = make(tmp_path, None)
    with client as c:
        assert c.get("/api/semantic/status").json() == {"enabled": False}
        assert c.app.state.semantic is None


def test_default_respects_the_off_switch(tmp_path):
    # conftest sets BB4_EMBED_MODEL=off for every test
    client, _ = make(tmp_path, True)
    with client as c:
        assert c.app.state.semantic is None


def test_background_sync_embeds_pending_data(tmp_path):
    from bb4.db import connect, migrate

    path = tmp_path / "bg.db"
    conn = connect(path)
    migrate(conn)
    p = projects.create(conn, "Telescope")
    notes.add(conn, p["id"], "mirror grinding notes")
    e = FakeEmbedder(SYN)
    SemanticSearch(e).sync_in_background(path).join(10)
    assert index.status(conn, e.model)["pending"] == 0
    conn.close()
