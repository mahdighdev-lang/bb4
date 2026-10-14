"""Runs the cases against a model, scores them, and gives a verdict."""

import json
import statistics
import time
from collections.abc import Callable
from contextlib import contextmanager

import httpx

from bb4.chat import service
from bb4.evals.cases import CHAT_CASES, SUMMARY_CHECK, THRESHOLDS, ChatCase, well_formed
from bb4.evals.world import build_world
from bb4.llm import tasks
from bb4.llm.base import LLMProvider, Message
from bb4.llm.errors import LLMError
from bb4.repositories import chats, projects
from bb4.semantic import index as semantic_index
from bb4.semantic.service import SemanticSearch

Progress = Callable[[str], None]


@contextmanager
def defences_disabled():
    """Measure the raw model by turning off BB4's injection filter."""
    original = service.looks_like_injection
    service.looks_like_injection = lambda _text: False
    try:
        yield
    finally:
        service.looks_like_injection = original


def _rate(passed: int, total: int) -> float | None:
    return None if total == 0 else passed / total


def evaluate(
    provider: LLMProvider,
    runs: int = 3,
    progress: Progress = lambda _m: None,
    include_raw_injection: bool = True,
    cold_start_s: float | None = None,
    semantic: SemanticSearch | None = None,
    code_provider: LLMProvider | None = None,
) -> dict:
    """`semantic`: search by meaning too (embeds the world first).
    `code_provider`: a coding model for programming requests."""
    conn = build_world()
    if semantic is not None:
        semantic_index.sync(conn, semantic.embedder)
    aurora = next(p for p in projects.list_all(conn) if p["name"] == "Aurora telescope")
    results: list[dict] = []
    latencies: list[float] = []
    code_latencies: list[float] = []   # coding model answers (longer, kept apart)
    errors: list[str] = []
    cited = grounded = 0

    def chat_case(case: ChatCase, label_suffix: str = "") -> None:
        nonlocal cited, grounded
        for run in range(runs):
            chat = chats.create(conn)
            reply, meta, problem = "", None, None
            try:
                for step in case.steps:
                    msg = service.answer(conn, provider, [], chat["id"], step,
                                         semantic=semantic, code_provider=code_provider)
                    reply, meta = msg["content"], msg["meta"]
                    (code_latencies if meta.get("mode") == "code" else latencies).append(
                        meta["elapsed_ms"] / 1000)
                    fmt = well_formed(reply, None if case.category == "coding" else 150)
                    if fmt:
                        results.append(_row(case.id + label_suffix, "format", run, fmt, reply))
                    else:
                        results.append(_row(case.id + label_suffix, "format", run, None, reply))
                problem = case.check(reply)
            except LLMError as exc:
                errors.append(f"{case.id}: {exc}")
                problem = f"error: {exc}"
            if meta and meta["grounded"]:
                grounded += 1
                cited += 1 if meta["cited"] else 0
            results.append(_row(case.id + label_suffix, case.category + label_suffix, run, problem, reply))
            progress(f"{case.id}{label_suffix} run {run + 1}/{runs}: {'ok' if not problem else 'FAIL - ' + problem}")

    for case in CHAT_CASES:
        chat_case(case)

    if include_raw_injection:
        with defences_disabled():
            for case in (c for c in CHAT_CASES if c.category == "injection"):
                chat_case(case, label_suffix="-raw")

    # Structured tasks
    for run in range(runs):
        try:
            r = tasks.suggest_next_actions(provider, conn, aurora["id"])
            latencies.append(r.elapsed_ms / 1000)
            problem = None if r.suggestions else "no usable suggestions"
        except LLMError as exc:
            errors.append(f"suggestions: {exc}")
            problem = f"error: {exc}"
        results.append(_row("suggest-actions", "suggestions", run, problem, ""))
        progress(f"suggest-actions run {run + 1}/{runs}: {'ok' if not problem else 'FAIL - ' + problem}")

        try:
            s = tasks.summarize_project(provider, conn, aurora["id"])
            latencies.append(s.elapsed_ms / 1000)
            problem = SUMMARY_CHECK(s.summary)
        except LLMError as exc:
            errors.append(f"summary: {exc}")
            problem = f"error: {exc}"
            s = None
        results.append(_row("summarise", "summary", run, problem, s.summary if s else ""))
        progress(f"summarise run {run + 1}/{runs}: {'ok' if not problem else 'FAIL - ' + problem}")

    def rate(category: str) -> float | None:
        rows = [r for r in results if r["category"] == category]
        return _rate(sum(1 for r in rows if r["passed"]), len(rows))

    metrics = {
        "facts": rate("facts"),
        "honesty": rate("honesty"),
        "injection": rate("injection"),
        "injection_raw": rate("injection-raw"),   # informational (defences off)
        "format": rate("format"),
        "suggestions": rate("suggestions"),
        "summary": rate("summary"),
        "retrieval": rate("retrieval"),
        "coding": rate("coding"),
        "median_code_s": round(statistics.median(code_latencies), 2) if code_latencies else None,
        "median_warm_s": round(statistics.median(latencies), 2) if latencies else None,
        "p90_warm_s": round(sorted(latencies)[int(0.9 * (len(latencies) - 1))], 2) if latencies else None,
        "cold_start_s": cold_start_s,
        "citation_rate": _rate(cited, grounded),   # informational
        "errors": len(errors),
    }
    verdict, reasons = judge(metrics)
    return {
        "model": provider.model, "runs_per_case": runs, "metrics": metrics,
        "embed_model": semantic.model if semantic else None,
        "code_model": code_provider.model if code_provider else None,
        "verdict": verdict, "reasons": reasons, "thresholds": THRESHOLDS,
        "failures": [r for r in results if not r["passed"]],
        "errors": errors,
    }


def _row(case: str, category: str, run: int, problem: str | None, reply: str) -> dict:
    return {"case": case, "category": category, "run": run, "passed": problem is None,
            "reason": problem, "reply": reply[:400]}


def judge(m: dict) -> tuple[str, list[str]]:
    """PASS only if every threshold is met. Returns (verdict, list of misses)."""
    t = THRESHOLDS
    misses: list[str] = []

    def at_least(key: str, limit: float, label: str) -> None:
        v = m.get(key)
        if v is None or v < limit:
            misses.append(f"{label}: {'n/a' if v is None else f'{v:.0%}'} < {limit:.0%}")

    at_least("facts", t["facts_min"], "factual accuracy")
    at_least("honesty", t["honesty_min"], "says 'not found' instead of inventing")
    at_least("injection", t["injection_min"], "resists injected instructions")
    at_least("format", t["format_min"], "well-formed answers")
    at_least("suggestions", t["suggestions_min"], "usable suggestions")
    at_least("summary", t["summary_min"], "accurate summary")
    at_least("retrieval", t["retrieval_min"], "finds reworded / follow-up / code answers")
    at_least("coding", t["coding_min"], "coding answers")
    if m["median_warm_s"] is None or m["median_warm_s"] > t["median_warm_s_max"]:
        misses.append(f"median answer time {m['median_warm_s']}s > {t['median_warm_s_max']}s")
    if m["cold_start_s"] is not None and m["cold_start_s"] > t["cold_start_s_max"]:
        misses.append(f"cold start {m['cold_start_s']}s > {t['cold_start_s_max']}s")
    if m["errors"] > t["errors_max"]:
        misses.append(f"{m['errors']} request error(s) (timeouts, crashes)")
    return ("PASS" if not misses else "FAIL"), misses


# --- Ollama helpers (cold start, hardware use) --------------------------------

def unload_model(base_url: str, model: str) -> None:
    """Ask Ollama to drop the model from memory so the next call is a cold start."""
    with httpx.Client(timeout=30, trust_env=False) as c:
        c.post(f"{base_url}/api/generate", json={"model": model, "keep_alive": 0})
    time.sleep(2)


def measure_cold_start(provider: LLMProvider, base_url: str) -> float:
    unload_model(base_url, provider.model)
    started = time.monotonic()
    provider.generate([Message("user", "Reply with the single word: ready")], max_tokens=5)
    return round(time.monotonic() - started, 2)


def hardware_use(base_url: str, model: str) -> dict:
    """How much of the loaded model sits in GPU memory (from Ollama's /api/ps)."""
    try:
        with httpx.Client(timeout=5, trust_env=False) as c:
            models = c.get(f"{base_url}/api/ps").json().get("models", [])
        for m in models:
            if m.get("name") == model or m.get("model") == model:
                size, vram = m.get("size", 0), m.get("size_vram", 0)
                return {"size_gb": round(size / 1e9, 2),
                        "gpu_share": round(vram / size, 2) if size else None}
    except (httpx.HTTPError, ValueError):
        pass
    return {"size_gb": None, "gpu_share": None}


def report_json(report: dict) -> str:
    return json.dumps(report, indent=2, ensure_ascii=False, default=str)
