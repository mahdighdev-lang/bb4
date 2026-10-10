# 0012 — Brave Search as an optional web source

**Status:** accepted

## Context
Wikipedia + DuckDuckGo's HTML page often returned few or weak results (for
example, shop products without prices). Google can't be used: it has no
permitted keyless API and blocks automated queries. The user asked for Brave.

## Decision
- Add `BraveSearch` using Brave's **official API**. It is **optional**: with no
  key BB4 behaves exactly as before.
- The key is a secret. It comes only from `BB4_BRAVE_API_KEY` (environment or the
  git-ignored `.env`), is sent only in the request header, and never appears in
  responses, errors, logs, the database or git. `.env` is also on the file
  indexer's never-read list. BB4 now loads `.env` at start (real environment
  variables win; nothing is overridden).
- With a key the sources are: Brave Search (primary, with DuckDuckGo as a quiet
  fallback if Brave errors or finds nothing; the answer says when the fallback
  was used) and Wikipedia. Without a key: Wikipedia and DuckDuckGo.
- Unchanged: web is opt-in per message, only the short keyword query is sent,
  nothing from your notes, files or chats is ever sent, and results are data
  (injection filter, relevance filter).
- `GET /api/web/status` lists the source names so the UI states truthfully where
  keywords go.

## Consequences
- Brave sees the keyword query and is tied to your key/account. Quotas and
  terms are Brave's; a 429 is reported plainly.
- Still snippets, not pages: prices on shop pages are often absent from
  snippets. Brave sometimes includes extra snippets, which helps but doesn't
  guarantee it. Reading a chosen page is a separate, possible step.
- Not tested against the live API (no key was available during development);
  the adapter is covered with mocked responses and follows Brave's documented
  `web.results[]` shape.
