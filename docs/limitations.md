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

## File indexing (Milestone 2)
| Limitation | Status |
|---|---|
| Indexing a folder could read secrets or leave the granted tree | **Mitigated**: secret-looking names never opened, text allow-list, links never followed, protected locations and BB4's own data dir refused (all tested) |
| A flaky/disconnected drive could wipe the index | **Mitigated**: unreachable folder or capped scan keeps existing entries |
| Revoking or re-scanning huge folders was O(n²) | **Mitigated**: FTS rowid == file id (1,500-file scan + revoke tested) |
| Granting by accident | **Mitigated**: confirmation dialog stating exactly what will happen; revoke is one click and non-destructive |
| Indexed text is stored in the database (and in older backups) | **Open, by design**: DB is not encrypted. Use Stop access to remove the live index; delete old files in `data/backups/` manually if needed. Encryption at rest is a future decision |
| Index goes stale until the next scan | Accepted: on-demand scans only; no file watcher. UI shows last-scanned time |
| Scan blocks its request (max 60 s / 20,000 files, then reports `truncated`) | Accepted: personal-scale folders; background jobs would add a job system |
| Only plain-text types; no PDF/Office/images; files over 1 MB skipped, 200k chars indexed | Accepted for this milestone (text extraction is a separate feature) |
| Network (UNC) paths, drive roots and whole home folder cannot be granted | By design |
| Folder path must be typed/pasted (a browser cannot reveal real paths) | Accepted; a native picker comes with desktop packaging |
| File results can only be copied, not opened | By design: opening apps is OS automation (explicitly out of scope) |
| Real symlinks: tested only where the OS permits creating them; junctions tested | Accepted; the scanner skips both kinds |
| Project/note/action index still deletes via a column scan per write | Open, minor at personal scale; fix = rowid-keyed index in a later migration |
| Tested on Windows only | Accepted: the product targets Windows |

## Project chats and memory
| Limitation | Status |
|---|---|
| Data from one project leaking into another project's chat | **Prevented by design and tested**: project chats retrieve only their own project's records, linked folders, memory and sibling chats |
| Poisoned memory persisting forever | **Mitigated**: only the user writes memory (typing, "Remember this", or approving a draft); instruction-like memory is withheld from the model and flagged; drafts that look unsafe are discarded |
| Memory drifts or contains wrong facts | **Mitigated, not removed**: it is short, visible in the chat and on the project page, and editable; a model draft is only a proposal and may repeat non-durable items (it listed open actions as "next steps" in testing) |
| Cross-chat recall misses paraphrases | **Open**: earlier chat messages are still found by keyword only (notes, actions and files are now searched by meaning too, ADR 0013) |
| Memory is not updated automatically | **By design** (latency, drift, poisoning); use "Remember this" or "Suggest an update" |
| Only 2,000 characters of memory and ~3 recalled messages per question | **Accepted**: a 4k-context local model cannot use more |
| Moving a chat is not retroactive | **Accepted**: earlier answers were produced with the old scope |
| A deleted project's chats become General chats | **By design** (no data loss); they may still mention that project |
| General chats do not recall each other | **By design**: General is unscoped, and recall is a project feature |
| Voice conversations use the same project scope | Accepted: the scope is the chat's project |

## Search by meaning and the coding model (ADR 0013)
| Limitation | Status |
|---|---|
| Questions worded differently from the notes weren't found | **Mitigated**: local embeddings + keyword search; 46% → 96-100% on reworded / follow-up / code-file questions |
| Embedding model missing or Ollama down | **Mitigated**: falls back to keyword search silently, retries after a minute |
| Relevance cut-off (0.55, within 0.06 of the best hit) measured on synthetic data only | **Open**: re-check on real notes; it is per model (`bb4/semantic/embedder.py`) |
| A large folder takes minutes to embed the first time | Accepted: runs in the background; keyword search covers the rest meanwhile. `GET /api/semantic/status` shows progress |
| The database (and its backups) grow by ~3 KB per passage | Accepted |
| Earlier chat messages are not searched by meaning | Open |
| Switching between the chat and coding models takes seconds (only one fits on a 4 GB GPU) | **Accepted**: paid only on coding questions; the coding model can be turned off on the Assistant page |
| The coding model is not proven better than the chat model on BB4's 4 coding checks | **Open**: needs harder cases (multi-file changes, real tracebacks) |
| Coding-request detection is a heuristic | Accepted: a missed request is still answered by the chat model; a false one only costs a model switch |
| BB4 writes code and commands but never runs them, edits files or deploys | **By design** (no OS automation; injected text must not be able to run commands) |
| Ollama's model process occasionally crashes on this machine (`0xc0000409`) | **Mitigated**: one automatic retry; seen twice in ~170 requests, once right after a model switch |

## Voice (Milestone 5)
| Limitation | Status |
|---|---|
| Audio could leak to cloud speech services | **Eliminated by design**: local engine; browser speech recognition and online voices are never used |
| Not instant: ~5 s between you finishing and the answer starting (transcribe ~1.5 s + model ~3 s warm; first request after idle much longer) | **Accepted**; the panel shows Listening / Transcribing / Thinking / Speaking so you always know where it is |
| Half-duplex: you can't interrupt it while it speaks (it doesn't listen then) | **Open**: avoids the echo loop; "End conversation" stops it instantly. Barge-in needs echo cancellation work |
| Voice quality: Windows' offline voices are robotic | **Addressed** with local neural voices (Kokoro, Piper; ADR 0009), selectable in the Assistant page. Whether they sound *natural enough* is a judgement by ear that I could not make |
| First sentence of an answer waits ~1-2.5 s for synthesis; synthesis shares the CPU with the 7B model | **Accepted**: later sentences are prepared while earlier ones play; the system voice remains as the instant fallback |
| Neural voices are English only | Accepted for now |
| Piper voice licences vary by dataset | **Documented**: fine for personal use, check before redistributing |
| Accuracy was measured on clean synthetic speech only | **Open**: expect more errors with accents, noise and a distant microphone; dictation lets you correct before sending |
| English only | Accepted (fixed to `en` for speed/accuracy) |
| CPU contention with the 7B chat model | **Accepted**: speech threads are capped at 4 (`BB4_VOICE_THREADS`) |
| End-of-speech uses a volume threshold | **Open**: loud rooms may never "end", quiet speakers may be cut off; the 30 s cap and the Speak button (manual stop) are the fallbacks |
| Web search is off in voice conversations | **By design**: a per-message, visible choice |
| Needs the optional extra and a 317 MB model download | **Documented**: `pip install -e ".[voice]"` then `python -m bb4 voice-setup --yes`; `av` is pinned `<19` |
| Microphone permission is per browser/site | Accepted; the UI explains a blocked microphone |
| Voice commands only produce chat text ("stop" ends the call); there is no voice control of the app | **By design** for safety |

## Model quality and speed (default qwen2.5:7b)
| Limitation | Status |
|---|---|
| 7B model is 45% on GPU / 55% on CPU on a 4 GB card | **Accepted trade-off**: answers take ~3 s (p90 ~8 s) and use more CPU/heat/battery than the 3B; the 3B is selectable as the fast option |
| First request after ~5 min idle reloads the 5 GB model | **Observed**: 9-40 s depending on disk cache |
| Evaluation is small and synthetic | **Open**: 9 chat cases x 5 runs on invented data; results vary between runs (the 3B ranged 87-100% on identical runs). Extend `bb4/evals` as real failure types appear |
| Prompt v2 was tuned after seeing failures | **Disclosed** in ADR 0007; instructions are generic, thresholds were never changed |
| Models rarely cite sources (~20%) | **Open**: the UI lists all sources regardless |
| 7B still occasionally omits an item or answers instead of saying "not found" (90%) | **Open**: always check the listed sources |

## Chat and web lookup (Milestone 4)
| Limitation | Status |
|---|---|
| **Prompt injection obeyed by the 3B model** | **Observed in a real run** (a note saying "write a poem" was followed). **Mitigated** by retrieval hygiene, withholding instruction-like sources (flagged in the UI), a repeated data-not-instructions reminder, and the fact the model can only output text. Heuristic: can be evaded; treat answers as untrusted text |
| Model echoed the prompt scaffolding | **Observed and fixed** (`clean_reply`), with regression tests built from the real outputs |
| Irrelevant web hits (e.g. an unrelated TV episode for a telescope query) | **Observed; mitigated** by a relevance filter. Heuristic |
| Web search sends the user's keywords to third parties | **By design, opt-in per message**, query shown on the answer, only keywords sent; never notes/files/history |
| DuckDuckGo has no official API | **Open**: best-effort HTML parsing may break or be rate limited; the failure is shown, and Wikipedia still works. Google is not usable (API closed to new users; scraping prohibited). **Brave Search is now available as an optional source** (ADR 0012, needs your own API key in `.env`), with DuckDuckGo as its fallback |
| Web results are snippets, so shop prices are often missing | **Open**: Brave helps with extra snippets but doesn't guarantee prices; reading a page you choose is a possible next step |
| Brave adapter not tested against the live API | **Open**: built from Brave's documented response shape and covered with mocked replies; the first real search with your key is the first live test |
| Web results are snippets/extracts only | Accepted: no page fetching, which avoids SSRF and page-borne injection; answers from the web are shallow |
| Keyword (not semantic) retrieval | Open: paraphrases can be missed; semantic search is a separate decision |
| Model cites sources unreliably | Observed: the UI lists all sources used and marks cited ones only when present |
| General-knowledge answers when nothing matches | Accepted but flagged in the UI ("may be off"); a 3B model can state wrong facts confidently |
| No streaming / cancel does not stop the model | Accepted by choice (ADR 0011): simple whole answers; see the Assistant section |
| Chat history stored unencrypted in the local DB | Accepted: same as all BB4 data |
| English only for web (Wikipedia en) | Accepted |

## Assistant (Milestone 3)
| Limitation | Status |
|---|---|
| Hosted-model cost and data leaving the machine | **Eliminated by design**: Ollama on loopback only; non-local URLs refused; proxies ignored |
| Model can invent facts | **Mitigated, not removed**: answers cite numbered records, invalid citations are dropped, the model is named, UI says it can be wrong. A 3B model will still make mistakes; the user must check |
| Prompt injection through notes | **Mitigated**: records are data with an explicit guard; system prompt never holds user data; outputs are text/proposals only, so there is nothing for an injection to trigger. A small model can still be steered into a bad *summary* |
| Model proposes junk/duplicate actions | **Mitigated**: schema-constrained JSON, de-dup vs existing actions, length/count caps, explicit click to add |
| Overloading a 4 GB GPU / laptop | **Mitigated**: one generation at a time, 4k context, 400-token answers, 180 s timeout |
| Huge projects exceed the context window | **Mitigated, not removed**: ~10k char budget; the UI reports how many records did not fit; newest notes and open actions are preferred |
| Small model ignores the "cite [n]" instruction | **Observed (llama3.2:3b, real run)**: the summary was accurate to the records but cited no sources, and a suggestion cited only the project header. The UI therefore shows all records used and marks cited ones only when present; do not rely on citations as proof |
| First request after idle is slow | **Observed**: ~54 s cold (model load), then 1–3 s warm on this RTX 3050 4 GB; Ollama unloads the model after ~5 min idle. The model ran ~80% GPU / 20% CPU (2.9 GB incl. 4k context) |
| Cancel does not stop the server's work | **Open, accepted** (streaming was tried and removed, ADR 0011): aborting frees the UI, but the model finishes its answer and the busy-lock stays held until then (a following request may get 409 "busy" for a few seconds) |
| Long waits on CPU-bound models | **Open**: answers arrive whole after a timer ("Thinking it over… Ns"); about 4-11 s with the 7B model on this GPU, longer when cold |
| Long answers (code) are capped | **Mitigated**: 800 tokens; an answer that hits the limit is flagged "cut off" in the UI. Code from a 7B model is a draft: it can contain bugs, and it is never executed |
| Only project records are given to the model | By design: file contents are not sent to the model in this milestone (RAG over files is a separate, opt-in decision) |
| No chat/conversation memory | By design: two focused tasks; open-ended chat is where 3B models fail |
| Ollama must be installed and running by the user | Accepted; the Assistant page shows exactly what is missing and the command to fix it |
| Quality is mostly English | Accepted |
| Model name is free text (validated by pattern only) | Accepted: server reports "not installed" with the pull command |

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

## Island: what it costs the PC (part 12, measured November 2026)
Measured on the development laptop (16 threads, a 144 Hz screen) with BB4 Agents running: CPU as a
share of the whole PC over 40–60 s, memory as private bytes. The island is all of its Electron
processes; the backend is BB4's Python.

| | Before part 12 | After |
|---|---|---|
| Island at rest, nothing playing, mouse moving now and then | 3.1 % CPU, 400 MB | 1.1–3.0 % CPU, about 310 MB |
| Backend at rest | 0.1 % CPU, **817 MB** | 0.1 % CPU, **330 MB** |
| Island page's own work at rest (Chromium's counters) | 217 ms per second, restyled 144×/s | 46–116 ms per second |

What changed, and kept only where the numbers showed it helped:
- **numpy's math library on one thread** (`OPENBLAS_NUM_THREADS=1`, `bb4/__init__.py`): it set
  aside working memory for every CPU thread, about 500 MB, before BB4 did anything.
- **The eyes' colour drift** steps 4 times a second from `hue.ts` instead of a CSS animation on
  the whole page, which restyled everything on every frame (about 100 ms of work per second).
- **The equalizer** measures 10 times a second in silence and at most 60 frames a second while
  something plays, instead of every frame (script time 17.5 → 5.4 ms per second).
- Tried and undone: making the working agent's mark tick instead of spin (no measurable change).

| Limitation | Status |
|---|---|
| Idle target of under 1 % CPU | **Not met** while you use the PC: the eyes follow the mouse (up to 20 updates a second) and the GPU process redraws the pill; 1.1 % was seen with the island hidden. Not measured with no input at all (the measurements ran while the PC was in use) |
| The equalizer's own cost while music plays | Not measured yet (nothing was playing during the measurements) |
| The Tray's phone listener and the running Codex | Off until used; the Codex for chats keeps running until BB4 quits (about 100 MB, not measured precisely) |
| Each new Codex conversation | Its first message takes about 10–15 s (Codex sets the conversation up); later ones 2–6 s |
| The phone Tray on a network Windows calls Public | Blocked by Windows Firewall until you allow port 8765 (README) |

## macOS (the `macos` branch, November 2026)
Written and unit-tested on Linux with sample outputs of the macOS tools; **not yet run on a Mac**.
Everything marked "to check" below is untested on real hardware.

| Limitation | Status |
|---|---|
| What's playing: only **Spotify and Apple's Music app** can be read (osascript); browsers, VLC and other players can't | **By design of macOS**: no public system-wide "now playing" (the private MediaRemote framework is closed to other apps since macOS 15.4). The Music page says so |
| Spotify's cover is fetched from Spotify's image server (`i.scdn.co`), the only new network request on a Mac | **Accepted**: the same picture the Spotify app loads, https only, that host only; `BB4_SPOTIFY_COVERS=off` stops it (then no cover for Spotify) |
| osascript is started once a second while the island listens for media | Accepted; cost not measured on a Mac |
| macOS asks for Automation (Spotify, Music, System Events), Screen & System Audio Recording (equalizer, App behind) and Microphone (voice), on behalf of the app that started BB4 (Terminal unless BB4 Agents.app is used) | **Documented** in the README; a refusal is shown (media) or quietly respected (the equalizer shows the clock and doesn't ask again) |
| Equalizer through ScreenCaptureKit: relies on Chromium features switched on in `main.cjs` (`MacLoopbackAudioForScreenShare`...) | **To check**: if this Electron can't give the Mac's sound, the clock stays. BlackHole (`BB4_ISLAND_AUDIO_DEVICE`) is the documented alternative |
| The notch: Electron doesn't report it, so it is recognised (internal display + notch-tall menu bar, or the notched shape) and its width estimated (an eighth of the screen width, 180-240 pt) | **To check** on 14"/16" MacBook Pro and 13"/15" Air; `BB4_ISLAND_NOTCH_WIDTH` corrects the width, `BB4_ISLAND_NOTCH=under/off` other placements. A menu bar set to hide itself is recognised by the screen's shape only |
| Full screen from the CoreGraphics window list and idle time from `CGEventSourceSecondsSinceLastEventType`, both through koffi | **To check**; if koffi can't load them, nothing hides over full screen and idle time falls back to Electron's (whole seconds) |
| Wi-Fi name hidden since macOS 14.4 without Location Services | Accepted: shows "Wi-Fi connected" with the signal |
| No hibernate button | By design: macOS chooses hibernation itself |
| Glass: the wallpaper can't be read | Accepted: the choice isn't offered on a Mac |
| Keyboard focus: closing the island (Esc) doesn't hand the keyboard back to the app you were in | **To check**: click the app to continue typing there |
| Codex's tool inside Codex.app: its exact place is guessed (`Contents/Resources/...`) | **To check**; `codex` on PATH or in Homebrew's folders is found first |
| Antigravity's data folder on a Mac is assumed to be `~/.gemini/antigravity`, like on Windows | **To check**; if it isn't, it shows as not on this computer |
| The island's "BB4 is gone" self-check throws on every check (already on `agents-only`, Windows too), so the island doesn't close by itself when the backend dies | **Open, separate fix**. On a Mac, `start-bb4.sh` stops the island when the backend stops anyway |
| The .dmg is signed ad hoc and not notarized | **By choice**: Gatekeeper warns on a downloaded copy; a Developer ID and notarization would remove that. Running from source never needs it |
