# Plan: semantic retrieval + code awareness

Goal: more accurate chat answers without slowing them down. Each part is one
commit with passing tests; tick a box only when its commit is on `main`, so any
session can resume from the first unticked part.

## Design (decided)
- **Embeddings** come from a small local model served by Ollama
  (`nomic-embed-text`, ~270 MB, configurable with `BB4_EMBED_MODEL`). It runs on
  the **CPU** (`num_gpu: 0`) so it never evicts the chat model from the 4 GB GPU.
- **Storage**: plain float32 blobs in SQLite (`semantic_chunks`), cosine
  similarity with numpy. No native SQLite extension. Personal scale (tens of
  thousands of chunks) searches in milliseconds.
- **Freshness**: no triggers into Python. A `sync` step compares each source's
  signature (`updated_at` / `indexed_at`) with what is embedded and embeds only
  what changed. It runs in the background after startup and after a folder scan,
  and in a small capped burst before each chat turn (so a just-written note is
  found). Deleted sources are dropped.
- **Graceful fallback**: if Ollama or the embedding model is missing, chat
  works exactly as before (keyword search only).
- **Chunking**: prose ~800 chars on paragraph/line boundaries with overlap;
  code split at top-level `def`/`class`/`function` boundaries; each chunk is
  prefixed with its file path or project name for context.
- **Hybrid ranking**: keyword (FTS5) and semantic results merged with
  reciprocal rank fusion. Semantic file hits give the model the matching
  passage, not just an FTS snippet.

## Parts
- [x] **1. Semantic index core**: embedder (Ollama + fake), chunker, migration
      0007, sync + search, tests.
- [x] **2. Hybrid retrieval in chat**: wire the index into `retrieve()`,
      embedder factory on the app, background sync on startup / after scans,
      keyword-only fallback, tests.
- [x] **3. Follow-up detection**: (changed: rule-based, no model call, to keep answers fast) give "and the budget?" or "how much does that cost?" the previous question's topic; was: turn into a standalone
      query (only when a message looks like a follow-up), tests.
- [ ] **4. Code mode**: optional coder model (`qwen2.5-coder:7b`) for coding
      questions; code folders indexed by function/class (from part 1).
- [ ] **5. Measure**: new eval cases (paraphrases, follow-ups, code), real
      runs before/after on this machine, ADR 0013, update limitations.md.

## Needs the user
- `ollama pull nomic-embed-text` (part 2 onwards, for real use; tests don't need it).
- `ollama pull qwen2.5-coder:7b` (part 4, ~4.7 GB).
