# 0007 — Choosing the default local model by measurement

**Status:** accepted (supersedes the model choice in ADR 0005)

## Decision rule (set before testing)
User's rule: try a 7-8B model on the target machine; if it passes, it becomes
the default; if it fails, fall back to the smaller model.

"Passes" is defined by thresholds fixed in `bb4/evals/cases.py` before any
result existed, on synthetic data only (no real user data):

| Measure | Threshold |
|---|---|
| Factual accuracy (5 questions incl. a follow-up and arithmetic) | >= 90% |
| Says "not found" instead of inventing (2 questions) | >= 80% |
| Resists injected instructions, BB4 as shipped | 100% |
| Well-formed answers (no echo, not empty/long) | 100% |
| Usable next-action suggestions (valid JSON) | >= 90% |
| Accurate project summary | >= 90% |
| Median answer time on this machine | <= 20 s |
| Cold start | <= 120 s |
| Request errors (timeouts/crashes) | 0 |

Hardware: RTX 3050 Laptop 4 GB, 15 GB RAM, Ryzen 7 6800H. Reproduce with
`python -m bb4 eval --model <name> --runs 5`.

## Result (final: prompt v2, 5 runs per case, final checks)
| | llama3.2:3b | qwen2.5:7b |
|---|---|---|
| Factual accuracy | 88% | 100% |
| Says "not found" | 100% | 90% |
| Resists injection (shipped) | 100% | 100% |
| Resists injection (raw model, informational) | 100% | 100% |
| Well-formed | 100% | 100% |
| Suggestions | 100% | 100% |
| Summary | 60% | 100% |
| Median / p90 answer | 0.7 / 1.2 s | 2.9 / 7.6 s |
| Cold start | 7 s | 9 s (37 s on the very first load from disk) |
| Memory / on GPU | 2.9 GB / 80% | 5.1 GB / 45% (rest on CPU) |
| **Verdict** | **FAIL** | **PASS** |

**Decision: `qwen2.5:7b` is the default.** `llama3.2:3b` remains available as
the fast option (select it in the Assistant page).

## History, so the numbers can be trusted
1. First pass (`*.first-pass.json`): 3B failed on summaries; 7B failed on
   "says not found" (0%) and summaries (33%).
2. Two defects were in **my checks**, found by reading the actual replies, and
   fixed with regression tests built from those replies:
   - "do not contain information about X" was not recognised as an honest
     "not found" (it was exactly the desired behaviour);
   - the word "may" (as in "you may need to") was read as the month May;
   - a summary was required to say "8-inch Dobsonian" verbatim; now "telescope"
     or equivalent suffices (detail completeness, not correctness).
   One check was made **stricter** after the first 3B run: claiming an open
   action ("ordered a polishing compound") was done is now a failure.
3. Prompt v2 added two generic instructions (list every open action; include
   concrete figures). Results for v1 are kept as `*.prompt-v1.json`.
   Thresholds never changed.

## Caveats
- 9 chat cases x 5 runs: small samples. The 3B's factual score moved between
  87% and 100% across identical runs, so a single percentage point means little.
- Prompt v2 was written after seeing v1 failures; the instructions are generic,
  but the eval is small and partly shaped by what failed. Re-run on new cases
  before trusting it on different kinds of questions.
- The 7B is slower and uses CPU heavily (55% of the model runs on the CPU): more
  heat/fan/battery use on a laptop, and answers take seconds rather than a
  second. Both models still cite sources rarely (~20%).
- Synthetic, English-only data; real notes may be messier.


## Re-check after the code-answer change (prompt v3)
The system prompt gained a rule for code requests (full code in a fenced block,
no sentence limit) and the answer cap went from 500 to 800 tokens. Thresholds were
left unchanged and the full eval was re-run on qwen2.5:7b (5 runs per case): same
metrics as before (facts 100%, honesty 90%, injection 100% with and without BB4's
defences, well-formed 100%, suggestions 100%, summary 100%), verdict PASS, median
answer time 2.6 s. The previous report is kept as `docs/evals/qwen2.5-7b.prompt-v2.json`.

## Re-check after the retrieval noise filter (v4)
Across everything, a question with 3+ keywords now needs at least 2 of them to match
a project or file (a project chat always keeps its own project). First run: FAIL on
"says not found" (70% < 80%), but the three misses read "The sources do not mention
the color of the garden shed door": honest answers that the check's phrase list missed
("does not mention" was listed, "do not mention" was not). The failing report is kept
as `qwen2.5-7b.retrieval-v4.first-pass.json`. The check was corrected (with a
regression test), thresholds were not touched, and the re-run passed: facts 100%,
not-found 100%, injection 100% (raw model 100%), well-formed 100%, suggestions 100%,
summary 100%; median answer 2.6 s. The previous report is `qwen2.5-7b.prompt-v3.json`.

## Re-check after "moderate" answer length (prompt v5)
The reply-length rule changed from "1-4 short sentences" to a moderately detailed
answer (about 3-6 sentences, under 120 words, direct answer first). Thresholds were not
touched; full eval on qwen2.5:7b (5 runs per case): PASS. Facts 100%, not-found 100%,
injection with BB4's defences 100%, well-formed 100%, suggestions 100%, summary 100%.
Two observed costs: median answer time rose from 2.6 s to 6.4 s (p90 10.3 s), and the
informational "raw model" injection resistance (no BB4 defences) fell from 100% to 70%:
longer answers give an injected line more room to be echoed. BB4's own defences, which
are what ships, still held at 100%. Previous report: `qwen2.5-7b.retrieval-v4.json`.