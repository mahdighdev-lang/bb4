# 0005 — Local LLM assistant

**Status:** accepted

## Context
Requirements: no running cost, local-first, provider-independent. Hardware:
RTX 3050 Laptop (4 GB VRAM), 15 GB RAM.

## Decision
- **Provider interface** (`bb4/llm/base.py`): `status()` and `generate()` only.
  Adapters: **Ollama** (default, `bb4/llm/ollama.py`) and a deterministic
  **fake** (`bb4/llm/fake.py`) used by every test. No hosted provider is
  included; adding one later means writing one adapter.
- **Loopback only.** The Ollama adapter refuses any base URL that is not
  `localhost` / `127.0.0.1` / `::1`, and ignores proxy environment variables, so
  a misconfiguration cannot send project data off the machine.
- **Default model: originally `llama3.2:3b`; superseded by `qwen2.5:7b` after a
  measured comparison (ADR 0007).** The 3B (~2 GB) fits entirely in 4 GB VRAM. The model
  is a setting (UI, stored in `app_settings`) with env defaults
  (`BB4_OLLAMA_MODEL`, `BB4_OLLAMA_URL`, `BB4_LLM_TIMEOUT`). Models are stored
  on `E:\ollama-models` (`OLLAMA_MODELS`) to keep C: free.
- **Retrieval-first, narrow tasks.** The model sees only the chosen project's
  records, numbered `[n]` and budgeted to ~10k characters (~2.5k tokens) with
  open actions first, then newest notes, then completed actions. Records that
  do not fit are counted and reported (`omitted`).
- **Two read-only features:** summarise a project; suggest up to 3 next
  actions. Suggestions are proposals: the user adds one by an explicit click,
  which uses the ordinary `POST /projects/{id}/actions`. The model can never
  create, edit or delete anything, and no model output is executed.
- **Output is validated, not trusted.** Citations not matching a real source are
  dropped; suggestions must parse as JSON (structured-output schema requested),
  are de-duplicated against existing actions, length-limited and capped; an
  unusable answer is an error, never a guess.
- **Prompt-injection posture.** Record text is passed as data in the user turn
  with an explicit instruction never to follow instructions found in records;
  the system prompt never contains user data. Because outputs are only text and
  proposals, a successful injection cannot act on the user's behalf.
- **One generation at a time** (process-wide lock) so a laptop GPU/CPU is not
  oversubscribed; a second request gets HTTP 409.
- **Errors are specific:** 503 Ollama not running, 504 timeout, 409 busy,
  502 model error / unusable output, each with an actionable message.

## Consequences
- Answers come from a small model: they can be wrong. The UI states the model
  and shows the records used; the user is the final authority.
- No streaming yet, so the user waits for the whole answer (with a timer and a
  Cancel button).
- Ollama must be running; BB4 does not start or install it.
