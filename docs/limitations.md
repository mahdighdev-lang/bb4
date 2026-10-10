# Known limitations

Status as of Milestone 1, step 3. Items marked **mitigated** have been addressed
in code; the rest are accepted for now or scheduled.

## Data layer
| Limitation | Status |
|---|---|
| Forward-only migrations; a bad one can't be undone | **Mitigated**: snapshot to `data/backups/` on app startup before upgrading an existing DB; each migration atomic |
| "Database is locked" under concurrent requests | **Mitigated**: `busy_timeout` 5 s, WAL |
| Unbounded text sizes | **Mitigated**: name 200, title 500, description 5 000, note 20 000 chars |
| Project delete is a hard, cascading delete | **Mitigated**: API requires `?confirm=true` and first writes a JSON snapshot to `data/deleted/` (delete aborts if that fails). Snapshots are not auto-restored (re-import is manual) and not pruned. `archived` status is the non-destructive alternative |
| One SQLite connection must not be shared across threads | **Mitigated**: API opens a connection per request |
| API has no authentication | Accepted: localhost-only bind, Host allow-list, no CORS. Any local process or user on this machine can call it |
| No pagination on lists | Accepted: single user, hundreds of projects at most |
| Backups grow without bound | **Mitigated**: newest 10 snapshots kept in `data/backups/` |
| Single user, no auth, localhost only | By design; revisit before any network exposure or packaging |

## Frontend
- Development setup only: the backend does not yet serve the built UI, so two
  processes are needed. No desktop packaging yet.
- Edits are last-write-wins: if the same project is open in two tabs, the later
  save overwrites the earlier one (no conflict detection).
- Lists are fetched on demand with no live updates; changes made elsewhere
  appear after the next action or reload.
- Unsaved edits to a project's fields are lost if you switch projects.
- Deleting a note or next action is immediate (no confirmation, no snapshot).
- Basic accessibility only (labelled controls, keyboard-operable command bar
  and dialog, visible focus); not audited with a screen reader.
- Tested with jsdom and one manual pass in a browser; no automated browser
  end-to-end tests.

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
