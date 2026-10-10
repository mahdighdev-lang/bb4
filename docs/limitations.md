# Known limitations

Status as of Milestone 1, step 3. Items marked **mitigated** have been addressed
in code; the rest are accepted for now or scheduled.

## Data layer
| Limitation | Status |
|---|---|
| Forward-only migrations; a bad one can't be undone | **Mitigated**: snapshot to `data/backups/` on app startup before upgrading an existing DB; each migration atomic |
| "Database is locked" under concurrent requests | **Mitigated**: `busy_timeout` 5 s, WAL |
| Unbounded text sizes | **Mitigated**: name 200, title 500, description 5 000, note 20 000 chars |
| Project delete is a hard, cascading delete | **Mitigated**: API requires `?confirm=true` and first writes a JSON snapshot to `data/deleted/` (delete aborts if that fails); restore with `python -m bb4 restore FILE`. Snapshots are never pruned (they are user data). `archived` status is the non-destructive alternative |
| One SQLite connection must not be shared across threads | **Mitigated**: API opens a connection per request |
| API has no authentication | Accepted: localhost-only bind, Host allow-list, no CORS. Any local process or user on this machine can call it |
| No pagination on lists | Accepted: single user, hundreds of projects at most |
| Backups grow without bound | **Mitigated**: newest 10 snapshots kept in `data/backups/` |
| Single user, no auth, localhost only | By design; revisit before any network exposure or packaging |

## Frontend
| Limitation | Status |
|---|---|
| Needed two processes to run | **Mitigated**: `python -m bb4` serves the built UI (`npm run build` first); dev server still available for hot reload |
| Unsaved edits lost when switching projects | **Mitigated**: discard-confirmation dialog, and browser prompt on tab close/reload. Browser Back/Forward (hash change) is not intercepted |
| Deleting a note/action was immediate and unrecoverable | **Mitigated**: 8-second Undo (re-creates the item; new id and timestamp, completed state kept) |
| Deleted-project snapshots had to be re-imported by hand | **Mitigated**: `python -m bb4 restore FILE` (creates a new project, never overwrites) |
| Accessibility untested | **Partly mitigated**: automated axe-core checks (no violations) on the project view, search results and dialog. Colour contrast and screen-reader behaviour are *not* covered (jsdom has no layout); manual audit still advised |
| Edits are last-write-wins across tabs | Accepted: single user, one machine; conflict detection would add API surface for a rare case. Revisit if multi-device sync is ever added |
| No live updates | Accepted: lists refresh after your own actions or on reload |
| Undo applies only to the last deletion, and is lost on reload | Accepted |
| No automated real-browser end-to-end tests | Open: a Playwright suite needs a browser download (~150 MB); manual browser pass done for each release so far |
| Deleted-project snapshots in `data/deleted/` are never pruned | Accepted deliberately: they are user data, tiny, and only a person should discard them |
| No desktop packaging | Out of scope for this milestone |

## Search
- FTS5 is keyword/prefix matching only: no typo tolerance, synonyms or meaning
  ("semantic search" is explicitly out of scope).
- Every word is prefix-matched, so short words ("an") match broadly.
- Multi-word queries are ANDed across a whole project, not within one record,
  and exact-phrase search is not supported. At most 8 distinct words are used.
- Each query reads all hits for each word (no SQL-level limit) so AND is exact;
  fine for personal-scale data, revisit if a database reaches ~100k records.
- Index maintenance deletes by an unindexed column (a scan per write); also
  fine at this scale.

## What this assistant cannot do (by design, for now)
- No LLM, voice, autonomous agents, or OS automation yet. When an LLM is added:
  it can be wrong or invent facts, so answers must cite the records they came
  from; model output must never be executed as shell commands; provider calls
  send data off-device, so they need explicit opt-in and a visible indicator.
- File indexing will only touch folders the user has explicitly granted.
- Local only: no sync, no multi-device, no cloud backup. If the disk dies, the
  data goes with it unless `data/` is copied elsewhere.
