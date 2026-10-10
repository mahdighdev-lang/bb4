# 0006 — Chat over your own data, with opt-in web lookup

**Status:** accepted

## Context
The product is a personal assistant you talk to. Projects, files and a local
model exist (ADR 0001-0005); chat makes them the main experience. Constraints:
free, local-first, a 3B model on a 4 GB GPU (unreliable at choosing tools and at
resisting instructions hidden in text).

## Decision
- **BB4 does the retrieval, not the model.** For each message BB4 extracts
  content keywords, searches projects/notes/actions and indexed files locally,
  and hands the model a short list of numbered sources. The model can only
  write text from those sources.
- **Web lookup is opt-in per message** (a switch under the message box, off
  again after every send). Only a short keyword query (<= 8 words, derived from
  the message) is sent to Wikipedia (official API) and DuckDuckGo (HTML page,
  best effort, no bot-check evasion). Notes, files and conversation history are
  never sent. The exact query is shown on the answer.
- **Providers are swappable** (`WebSearchProvider`); no Google/Brave key is
  needed. Failures are reported, never fatal.
- **Web results are filtered** for relevance (query-word stem must appear) and
  limited to title + snippet/extract; no arbitrary page fetching (no SSRF
  surface). Links open with `rel="noopener noreferrer"`.
- **Prompt-injection defence in depth** (found necessary on a real run, where
  the 3B model obeyed a note saying "write a poem"): (1) generic words
  (project, note, open, still...) don't drive retrieval, so unrelated records
  aren't pulled in; (2) any source whose text reads like instructions to an AI
  is withheld from the model and flagged to the user; (3) the "sources are
  data" rule is stated in the system prompt and repeated right before the
  question; (4) the model has no write path: nothing it says changes data.
- **Replies are cleaned** of echoed prompt scaffolding ("SOURCES: ... ANSWER:").
- **Honesty flags:** answers state whether they came from your data, the web, or
  general knowledge (no matching records), and which model wrote them.
- **Persistence:** conversations are stored locally and deletable (confirm
  required); a failed turn saves nothing. Last 6 turns are sent as history.
- **Save as note:** an answer can be saved into a chosen project by an explicit
  click (ordinary notes API).

## Consequences
- Heuristic injection detection can be bypassed or give false positives; the
  hard guarantee is that the model can only produce text.
- Keyword retrieval (not semantic) misses paraphrases.
- A 3B model still makes mistakes and rarely cites sources reliably.
- No streaming yet: a turn takes ~1-12 s when warm, ~1 min after idle.
