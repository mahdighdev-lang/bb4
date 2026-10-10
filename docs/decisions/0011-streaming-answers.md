# 0011 — Streaming chat answers

**Status:** accepted

## Context
Answers appeared only after the whole reply was generated (3–10 s with the 7B
model), and Cancel could not stop the model, leaving the one-at-a-time lock held.

## Decision
- `LLMProvider.stream()` yields text pieces and finally one `Completion`. The
  Ollama adapter uses its native streaming (`stream: true`, NDJSON); the fake
  provider streams word by word; a provider without `stream` still works (one piece).
- `POST /api/chats/{id}/messages` streams only when the client sends
  `Accept: application/x-ndjson`; otherwise it returns one JSON message exactly
  as before. Events: `delta` (text), then `done` (the saved message) or `error`.
- Retrieval, validation and the prompt are done **before** streaming starts, so a
  bad request (404/422) is a normal HTTP error, not a stream event.
- The shown text is the raw stream; on `done` it is **replaced** by the cleaned,
  saved answer (`clean_reply`, citations). Small models sometimes echo prompt
  scaffolding, which `clean_reply` removes; it can briefly be visible while streaming.
- Nothing is saved unless the turn completes. Cancelling saves nothing.
- Cancel/close: the server checks for a disconnect between pieces, closes the
  model stream, and releases the generation slot deterministically.

## Consequences
- The project "Summarise" and "Suggest next actions" buttons (and their
  endpoints) were removed at the user's request: project pages are for managing
  projects; the assistant lives in Chat. The model tasks remain only for the
  `bb4 eval` harness.
- Not streamed: voice conversation (speaks the finished, cleaned answer). Speaking sentence by
  sentence while streaming is a possible next step.
- While the model is loading, a cancel is noticed only at the first piece.
- Screen readers: the streaming text is not live-announced piece by piece; the
  finished answer is.
