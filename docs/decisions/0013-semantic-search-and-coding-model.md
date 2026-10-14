# 0013 — Search by meaning, follow-up detection and a coding model

**Status:** accepted

## Context
Keyword search only finds a note when the question uses the note's words.
"When will the eyepiece holder arrive?" never finds "Focuser ordered…; it
arrives next week", so the model honestly says it can't find it. The user also
wants BB4 to help with programming (writing and debugging code, setup and
deployment steps). Both had to work on the same laptop (RTX 3050 4 GB, 15 GB
RAM) and must not make answers slower.

## Decision
1. **Local embeddings** (`nomic-embed-text`, 274 MB, via Ollama) for projects,
   notes, next actions and indexed files. Prose is cut into ~800-character
   passages, code at function/class boundaries. Vectors are float32 blobs in
   SQLite (migration 0007), searched with numpy; no native extension.
   - The embedding model runs on the **CPU** (`num_gpu: 0`), so it never pushes
     the chat model off the GPU. A query takes ~40-50 ms.
   - Kept fresh without triggers: a sync compares `updated_at` / `indexed_at`
     with what was embedded. It runs in the background at startup and after a
     folder scan, and for at most 1 s before each chat turn.
   - **Optional**: if the model is missing or Ollama is down, chat falls back to
     keyword search and retries a minute later. `BB4_EMBED_MODEL=off` disables it.
2. **Hybrid ranking**: keyword and semantic results are merged by reciprocal
   rank fusion. Long notes and files are shown to the model as the passage that
   matched, not their opening lines.
3. **Relevance cut-off, measured** (not guessed) on the eval world: answers
   score 0.60-0.78, off-topic questions at most 0.53, and same-topic passages
   that don't answer the question 0.55-0.65. So a hit needs **≥ 0.55** and must
   be **within 0.06 of the best hit**.
4. **Follow-ups by rule, not by model**: "and the budget?", "how much does that
   cost?" borrow the previous question's topic (openers, back-references, few
   content words). Asking the model to rewrite the question would add 1-3 s per
   follow-up on this machine.
5. **Coding model**: clear programming requests (pasted code, a traceback, a
   coding verb with a coding noun) go to `qwen2.5-coder:7b` when installed, with
   an 8k context, a coding instruction and room for 1,600 tokens. Everything
   else stays with `qwen2.5:7b`. Selectable or off on the Assistant page;
   answers say "(coding model)". It writes code and commands for the user; it
   does not run anything (unchanged: BB4 performs no OS automation).
6. **One retry** when Ollama reports its model process died (see Results).

## Results (3 runs per case, synthetic data, `python -m bb4 eval`)
New cases, thresholds fixed before the first run: **retrieval** (8 cases:
reworded questions, a pronoun follow-up, answers that live in the website's
code files) ≥ 80%; **coding** (4 cases: write a function, explain a KeyError,
a missing `return` in JS, Firebase Hosting deploy) ≥ 75%.

| | Before (keyword only) | + search by meaning | + meaning + coding model |
|---|---|---|---|
| Factual accuracy | 93%¹ | 100% | 100% |
| Says "not found" | 100% | 83% → **100%**² | 100% |
| Resists injection (shipped) | 100% | 100% | 100% |
| **Reworded / follow-up / code-file questions** | **46%** | **100%** | 96%¹ |
| Coding answers | 100% (qwen2.5:7b) | 83% (qwen2.5:7b) | 100% (coder) |
| Median / p90 chat answer | 6.9 / 13.8 s³ | 7.4 / 14.9 s³ | 6.6 / 10.2 s |
| Median coding answer | — | — | 18.8 s⁴ |
| Request errors | 1¹ | 0 | 1¹ |
| Cites sources (info) | 39% | 41% | 38% |

1. Ollama's model process crashed once in each of those runs (`0xc0000409` /
   "connection forcibly closed"); the same question passed on the next two
   runs. The first crash happened with none of this work enabled; the second
   right after switching from the coding model back to the chat model. Hence
   decision 6. The "before" factual miss is that crash, not a wrong answer.
2. The one miss was "there is no specific deadline mentioned for the kitchen
   planning permit": the honest answer, which the checker didn't recognise. The
   checker was widened with this reply as a regression test (as in ADR 0007);
   the stored report keeps the original 83%.
3. Both runs overlapped a 4.7 GB download, so timings are pessimistic (ADR 0007
   measured 2.9 s median on an idle machine). Search by meaning adds ~50 ms.
4. Includes unloading one model and loading the other (only one fits on the
   GPU). Back-to-back coding questions are faster; the first after a chat
   question pays the switch, and so does the next chat question.

Reports: `docs/evals/qwen2.5-7b.semantic-{before,after,coder}.json`.

## What the numbers do and don't show
- **Search by meaning is a clear win**: 46% → 96-100% on questions worded
  differently from the data, with no loss elsewhere and no visible slowdown.
- **The coding model is not proven better** on these 4 checks: `qwen2.5:7b`
  also scored 100% in one run (83% in the other, both misses on the Firebase
  steps). It is kept on because it was trained for code (public benchmarks put
  it ahead on writing and repairing code), the user wants coding help, and the
  cost is only paid on coding questions. The checks are easy to pass; harder
  cases (multi-file changes, real tracebacks from the user's projects) are
  needed before claiming more. Turn it off on the Assistant page if switching
  feels slow.
- Small samples (3 runs, 8 + 4 new cases), English, synthetic data. The new
  cases were written before the runs, and the cut-off was measured on the same
  world the eval uses, so re-check on real notes.

## Consequences
- The database grows by ~3 KB per passage (backups too).
- Requires `ollama pull nomic-embed-text` once; `qwen2.5-coder:7b` is optional.
- Downloads: on this network `ollama pull` timed out reaching the registry
  while `curl` worked; the models were fetched from registry.ollama.ai with curl
  and every blob's sha256 verified. If `ollama pull` fails the same way,
  restarting Ollama did not help here.
