# 0011 — Streaming chat answers (tried, then removed)

**Status:** superseded: removed again at the user's request

## What happened
Streaming was added (provider `stream()`, an NDJSON mode on the messages
endpoint, a live-updating answer in the UI). It worked and Cancel could stop the
model, but the user found it "off" and preferred a simple, complete answer.
All of it was removed; chat answers arrive whole, as before.

## Decision
- One request, one complete answer: `POST /api/chats/{id}/messages` returns a
  single JSON message.
- Kept from the same work: the turn is split into `prepare()` (retrieval and
  prompt) and `finish()` (clean, cite, save), and an answer that stopped at the
  model's length limit is flagged (`meta.truncated`) and the UI says so.

## Consequences
- The old limitation is back: Cancel frees the UI but the model finishes its
  current answer and the one-at-a-time lock is held until then (a following
  request can get 409 "busy" for a few seconds).
- Waits show a timer ("Thinking it over… Ns").
