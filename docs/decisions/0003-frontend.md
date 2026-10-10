# 0003 — Frontend

**Status:** accepted

## Decision
- React + TypeScript (strict) built with Vite; Vitest + Testing Library for
  tests. No router, state-management or UI libraries: the app is small, and
  fewer dependencies means a smaller supply-chain surface.
- All requests go to `/api` on the same origin. In development the Vite server
  proxies `/api` to `127.0.0.1:8000`, so the backend needs no CORS.
- The selected project lives in the URL hash (`#/projects/3`), so reload and
  back/forward work without a router.
- The command bar debounces input and aborts superseded requests so stale
  results cannot overwrite newer ones. Snippets are rendered as React nodes
  (never `innerHTML`), so stored text cannot inject markup.
- Destructive actions go through a modal confirmation whose initial focus is
  "Cancel". The client passes `?confirm=true` only after the user confirms;
  the server also writes a snapshot before deleting (ADR 0002).
- Errors from the API are shown to the user rather than swallowed.

- In production the backend serves the built `frontend/dist` itself (a
  catch-all registered after all API routes, confined to that directory, with
  `index.html` as the client-side-route fallback), so one process suffices.
- Unsaved input is tracked per open project; leaving it (other project, tab
  close) asks for confirmation. Deleting a note/action offers a short Undo.

## Consequences
- Dependencies are resolved by npm at install time; `package-lock.json` pins
  the exact versions that were tested.
