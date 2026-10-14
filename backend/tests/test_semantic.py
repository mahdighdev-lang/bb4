"""Semantic index: chunking, embedding adapter, sync and search."""

import json
import time
from pathlib import Path

import httpx
import numpy as np
import pytest

from bb4.llm.errors import ProviderError, ProviderUnavailable
from bb4.repositories import actions, folders, notes, projects
from bb4.repositories._common import now
from bb4.semantic import chunking, index
from bb4.semantic.embedder import FakeEmbedder, OllamaEmbedder, prefixes

SYN = [["budget", "cost", "price", "spend"], ["telescope", "scope", "dobsonian"]]


def add_file(db, rel_path: str, content: str, project_id: int | None = None,
             folder: str = "C:/data/proj") -> int:
    row = db.execute("SELECT id FROM granted_folders WHERE path = ?", (folder,)).fetchone()
    folder_id = row["id"] if row else folders.grant(db, Path(folder), project_id)["id"]
    with db:
        file_id = db.execute(
            "INSERT INTO indexed_files (folder_id, rel_path, size, mtime_ns, indexed_at) "
            "VALUES (?, ?, ?, 0, ?)", (folder_id, rel_path, len(content), now()),
        ).lastrowid
        db.execute("INSERT INTO file_index (rowid, rel_path, content) VALUES (?, ?, ?)",
                   (file_id, rel_path, content))
    return file_id


# --- chunking --------------------------------------------------------------------

def test_short_prose_is_one_chunk():
    assert chunking.chunk_prose("Buy plywood.\n\nCut the tube.") == ["Buy plywood.\n\nCut the tube."]


def test_long_prose_splits_on_paragraphs_with_overlap():
    paras = [f"Paragraph {i} " + "word " * 60 for i in range(10)]
    chunks = chunking.chunk_prose("\n\n".join(paras))
    assert len(chunks) > 1
    assert all(len(c) <= chunking.PROSE_CHARS + 10 for c in chunks)
    # Every paragraph start is somewhere; later chunks carry context over.
    joined = " ".join(chunks)
    assert all(f"Paragraph {i}" in joined for i in range(10))
    assert "…" in chunks[1]


def test_one_huge_line_is_cut_on_words():
    chunks = chunking.chunk_prose("alpha " * 1000)
    assert len(chunks) > 1 and all(len(c) <= chunking.PROSE_CHARS + 10 for c in chunks)
    assert all(not c.startswith("lpha") for c in chunks)


def test_chunk_count_is_capped():
    assert len(chunking.chunk_prose("x " * 400_000)) == chunking.MAX_CHUNKS


def test_code_is_split_at_definitions_and_keeps_decorators():
    funcs = "\n\n".join(
        f"@cached\ndef func_{i}(x):\n" + "    y = x + 1\n" * 40 + "    return y"
        for i in range(4)
    )
    chunks = chunking.chunk_code("import os\n\n" + funcs)
    assert len(chunks) >= 2
    for c in chunks:
        # No function is cut in half across chunks when it fits in one.
        assert c.count("def func_") == c.count("return y")
    assert all("@cached\ndef func_" in c for c in chunks if "def func_" in c)


def test_huge_function_falls_back_to_line_windows():
    body = "def big():\n" + "    total = total + compute_something(1, 2, 3)\n" * 200
    chunks = chunking.chunk_code(body)
    assert len(chunks) > 1 and all(len(c) <= chunking.CODE_CHARS + 50 for c in chunks)


def test_js_boundaries():
    src = (
        "export function a() {\n" + "  doThing();\n" * 100 + "}\n"
        "export const b = async () => {\n" + "  other();\n" * 120 + "}\n"
        "class C {\n  m() {}\n}\n"
    )
    chunks = chunking.chunk_code(src)
    assert any(c.startswith("export function a") for c in chunks)
    assert any(c.startswith("export const b") for c in chunks)


def test_chunk_file_picks_code_or_prose():
    assert chunking.is_code("src/app.tsx") and not chunking.is_code("README.md")


# --- Ollama adapter --------------------------------------------------------------

def embedder_with(handler, **kw):
    return OllamaEmbedder("nomic-embed-text", transport=httpx.MockTransport(handler), **kw)


def test_ollama_embed_request_shape_uses_cpu_and_prefixes():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        n = len(seen["body"]["input"])
        return httpx.Response(200, json={"embeddings": [[0.1, 0.2]] * n})

    e = embedder_with(handler)
    assert e.embed_documents(["a", "b"]) == [[0.1, 0.2], [0.1, 0.2]]
    assert seen["url"].endswith("/api/embed")
    assert seen["body"]["input"] == ["search_document: a", "search_document: b"]
    assert seen["body"]["options"]["num_gpu"] == 0
    e.embed_query("q")
    assert seen["body"]["input"] == ["search_query: q"]


def test_ollama_embed_errors():
    with pytest.raises(ProviderError, match="ollama pull"):
        embedder_with(lambda r: httpx.Response(404, json={})).embed_query("q")
    with pytest.raises(ProviderError):
        embedder_with(lambda r: httpx.Response(200, json={"nope": 1})).embed_query("q")
    with pytest.raises(ProviderError, match="wrong number"):
        embedder_with(lambda r: httpx.Response(200, json={"embeddings": []})).embed_query("q")

    def down(request):
        raise httpx.ConnectError("refused")

    with pytest.raises(ProviderUnavailable):
        embedder_with(down).embed_query("q")


def test_embedder_refuses_remote_servers():
    from bb4.errors import ValidationError

    with pytest.raises(ValidationError):
        OllamaEmbedder("nomic-embed-text", base_url="http://example.com:11434")


def test_unknown_models_get_no_prefix():
    assert prefixes("all-minilm") == ("", "")


# --- sync ------------------------------------------------------------------------

@pytest.fixture
def world(db):
    scope = projects.create(db, "Telescope", "Building an 8-inch dobsonian")
    notes.add(db, scope["id"], "The tube budget is 250 EUR; plywood was decided.")
    actions.add(db, scope["id"], "Order the primary mirror")
    garden = projects.create(db, "Garden")
    notes.add(db, garden["id"], "Plant tomatoes in May.")
    return {"scope": scope, "garden": garden}


def count(db):
    return db.execute("SELECT count(*) FROM semantic_chunks").fetchone()[0]


def test_sync_embeds_everything_then_nothing(db, world):
    e = FakeEmbedder(SYN)
    r = index.sync(db, e)
    assert r["embedded"] == 5 and r["remaining"] == 0
    assert count(db) == 5
    before = e.embedded
    assert index.sync(db, e)["embedded"] == 0
    assert e.embedded == before
    assert index.status(db, e.model) == {"model": e.model, "sources": 5, "embedded": 5,
                                         "pending": 0}


def test_sync_reembeds_only_what_changed_and_drops_deleted(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    note = notes.list_for_project(db, world["garden"]["id"])[0]
    time.sleep(0.002)
    notes.update(db, note["id"], "Plant tomatoes and basil in May.")
    r = index.sync(db, e)
    assert 1 <= r["embedded"] <= 2  # the note (and its project, if it was touched)
    assert "basil" in db.execute(
        "SELECT text FROM semantic_chunks WHERE kind='note' AND ref_id=?", (note["id"],)
    ).fetchone()[0]

    projects.delete(db, world["garden"]["id"])
    r = index.sync(db, e)
    assert r["removed"] == 2  # the project and its note
    assert count(db) == 3


def test_changing_the_model_reembeds(db, world):
    index.sync(db, FakeEmbedder(SYN))
    r = index.sync(db, FakeEmbedder(SYN, model="other-model"))
    assert r["embedded"] == 5


def test_sync_respects_the_time_budget(db, world):
    e = FakeEmbedder(SYN, delay=0.05)
    r = index.sync(db, e, max_seconds=0.01)
    assert 1 <= r["embedded"] < 5 and r["remaining"] > 0
    assert index.sync(db, e)["embedded"] == 5 - r["embedded"]


def test_sync_failure_keeps_what_was_done(db, world):
    with pytest.raises(ProviderUnavailable):
        index.sync(db, FakeEmbedder(error=ProviderUnavailable("down")))
    assert count(db) == 0
    assert index.sync(db, FakeEmbedder(SYN))["embedded"] == 5


def test_non_blocking_sync_skips_when_busy(db, world):
    index._sync_lock.acquire()
    try:
        assert index.sync(db, FakeEmbedder(SYN), blocking=False)["busy"] is True
    finally:
        index._sync_lock.release()


def test_files_are_chunked_and_embedded(db, world):
    add_file(db, "src/mirror.py", "def grind_mirror():\n    return 'grit'\n",
             world["scope"]["id"])
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    row = db.execute("SELECT text FROM semantic_chunks WHERE kind='file'").fetchone()
    assert "def grind_mirror" in row[0]


def test_vectors_are_normalised_float32(db, world):
    index.sync(db, FakeEmbedder(SYN))
    blob = db.execute("SELECT vector FROM semantic_chunks LIMIT 1").fetchone()[0]
    v = np.frombuffer(blob, dtype=np.float32)
    assert abs(float(np.linalg.norm(v)) - 1.0) < 1e-5


# --- search ----------------------------------------------------------------------

def test_search_finds_paraphrases_keyword_search_would_miss(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    hits = index.search(db, e, "how much will the scope cost?", min_score=0.1)
    assert hits and hits[0].kind == "note" and "250 EUR" in hits[0].text
    assert hits[0].project_id == world["scope"]["id"]


def test_search_is_scoped_to_a_project(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    hits = index.search(db, e, "plant tomatoes", project_id=world["scope"]["id"], min_score=0.0)
    assert hits and all(h.project_id == world["scope"]["id"] for h in hits)


def test_scoped_search_includes_linked_folders_only(db, world):
    add_file(db, "notes.md", "telescope mirror grinding log", world["scope"]["id"])
    add_file(db, "other.md", "telescope mirror shopping", None, folder="C:/data/loose")
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    scoped = index.search(db, e, "telescope mirror", project_id=world["scope"]["id"],
                          min_score=0.1)
    files = {h.text for h in scoped if h.kind == "file"}
    assert files == {"telescope mirror grinding log"}
    general = index.search(db, e, "telescope mirror", min_score=0.1)
    assert {h.text for h in general if h.kind == "file"} == {
        "telescope mirror grinding log", "telescope mirror shopping"}


def test_search_ignores_deleted_sources_before_the_next_sync(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    projects.delete(db, world["garden"]["id"])
    hits = index.search(db, e, "plant tomatoes May", min_score=0.0)
    assert all(h.project_id != world["garden"]["id"] for h in hits)


def test_search_sees_updates_after_sync(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    assert not index.search(db, e, "kayak paddles", min_score=0.5)
    notes.add(db, world["garden"]["id"], "Kayak paddles are in the shed")
    index.sync(db, e)
    assert index.search(db, e, "kayak paddles", min_score=0.5)


def test_one_long_file_cannot_take_every_slot(db, world):
    text = "\n\n".join(f"telescope mirror section {i} " + "filler " * 150 for i in range(8))
    add_file(db, "long.md", text, world["scope"]["id"])
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    hits = index.search(db, e, "telescope mirror section", min_score=0.0, k=10)
    assert sum(1 for h in hits if h.kind == "file") <= index.PER_SOURCE_HITS


def test_empty_index_or_query(db):
    e = FakeEmbedder(SYN)
    assert index.search(db, e, "anything") == []
    projects.create(db, "P")
    index.sync(db, e)
    assert index.search(db, e, "   ") == []


def test_margin_drops_passages_far_below_the_best(db, world):
    e = FakeEmbedder(SYN)
    index.sync(db, e)
    loose = index.search(db, e, "tube budget plywood", min_score=0.0)
    assert len(loose) > 1
    tight = index.search(db, e, "tube budget plywood", min_score=0.0, margin=0.01)
    assert [h.text for h in tight] == [loose[0].text]


def test_real_embedders_use_a_margin_fakes_do_not():
    assert OllamaEmbedder("nomic-embed-text").margin == 0.06
    assert FakeEmbedder().margin is None


def test_eval_world_indexes_the_website_code():
    from bb4.evals.world import build_world

    conn = build_world()
    rows = conn.execute(
        "SELECT f.rel_path, g.project_id FROM indexed_files f "
        "JOIN granted_folders g ON g.id = f.folder_id").fetchall()
    web = conn.execute("SELECT id FROM projects WHERE name = 'Website prototype'").fetchone()
    assert {r["rel_path"] for r in rows} == {"src/auth.py", "src/config.js"}
    assert all(r["project_id"] == web["id"] for r in rows)
    e = FakeEmbedder()
    index.sync(conn, e)
    assert index.status(conn, e.model)["pending"] == 0
    conn.close()
