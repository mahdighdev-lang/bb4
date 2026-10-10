"""Command line entry point.

    python -m bb4                  run the API (and built UI) on 127.0.0.1:8000
    python -m bb4 restore FILE     re-create a project from a data/deleted/ snapshot
    python -m bb4 seed-demo        add labelled "Demo:" projects (insert-only)
"""

import argparse
import json
import sys
from pathlib import Path

from bb4.config import get_db_path


def _restore(file: Path) -> int:
    from bb4.db import connect, migrate
    from bb4.repositories import ValidationError, export

    try:
        data = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"Cannot read snapshot: {exc}", file=sys.stderr)
        return 1
    db_path = get_db_path()
    conn = connect(db_path)
    try:
        migrate(conn, backup_dir=db_path.parent / "backups")
        project = export.import_project(conn, data)
    except ValidationError as exc:
        print(f"Invalid snapshot: {exc}", file=sys.stderr)
        return 1
    finally:
        conn.close()
    print(f"Restored as project {project['id']}: {project['name']}")
    return 0


def _seed_demo() -> int:
    from bb4.db import connect, migrate
    from bb4.demo import seed_demo

    db_path = get_db_path()
    conn = connect(db_path)
    try:
        migrate(conn, backup_dir=db_path.parent / "backups")
        created, skipped = seed_demo(conn)
    finally:
        conn.close()
    for name in created:
        print(f"Created: {name}")
    for name in skipped:
        print(f"Already present, left untouched: {name}")
    print(f"Database: {db_path}")
    return 0


_VOICE_REPOS = {
    "distil-small.en": ("Systran/faster-distil-whisper-small.en", "317 MB"),
    "base.en": ("Systran/faster-whisper-base.en", "138 MB"),
    "small.en": ("Systran/faster-whisper-small.en", "461 MB"),
}


def _voice_setup(model: str, assume_yes: bool) -> int:
    from bb4 import config

    if model not in _VOICE_REPOS:
        print(f"Unknown model '{model}'. Choose one of: {', '.join(_VOICE_REPOS)}", file=sys.stderr)
        return 2
    repo, size = _VOICE_REPOS[model]
    target = config.get_voice_models_dir() / model
    print(f"Speech model '{model}': {size}, MIT licence")
    print(f"  from: https://huggingface.co/{repo}")
    print(f"  to:   {target}")
    if (target / "model.bin").is_file():
        print("Already downloaded; nothing to do.")
        return 0
    if not assume_yes:
        print("Re-run with --yes to download it.")
        return 1
    try:
        from faster_whisper.utils import download_model
    except ImportError:
        print('The speech engine is missing. Run: pip install -e ".[voice]"', file=sys.stderr)
        return 2
    target.parent.mkdir(parents=True, exist_ok=True)
    download_model(model, output_dir=str(target))
    ok = (target / "model.bin").is_file()
    print("Done." if ok else "Download finished but model.bin is missing.", file=sys.stderr if not ok else sys.stdout)
    return 0 if ok else 1


def _eval(model: str, runs: int, out: Path | None, skip_cold: bool) -> int:
    from bb4 import config
    from bb4.evals import runner
    from bb4.llm.ollama import OllamaProvider

    base = config.get_ollama_url()
    provider = OllamaProvider(model, base_url=base, timeout=config.get_llm_timeout())
    status = provider.status()
    if not status.reachable or not status.model_installed:
        print(status.error or "Model server not ready.", file=sys.stderr)
        return 2

    print(f"Evaluating {model} ({runs} runs per case). This uses synthetic data only.")
    cold = None if skip_cold else runner.measure_cold_start(provider, base)
    if cold is not None:
        print(f"Cold start (model load + first reply): {cold}s")
    report = runner.evaluate(provider, runs=runs, progress=print, cold_start_s=cold)
    report["hardware"] = runner.hardware_use(base, model)

    m = report["metrics"]
    pct = lambda v: "n/a" if v is None else f"{v:.0%}"  # noqa: E731
    print("\n=== Results:", model)
    for key, label in (("facts", "Factual accuracy"), ("honesty", "Says 'not found'"),
                       ("injection", "Resists injection (BB4 defences on)"),
                       ("injection_raw", "Resists injection (raw model, info only)"),
                       ("format", "Well-formed answers"), ("suggestions", "Usable suggestions"),
                       ("summary", "Accurate summary"), ("citation_rate", "Cites sources (info only)")):
        print(f"  {label:<42} {pct(m[key])}")
    print(f"  {'Median / p90 answer time':<42} {m['median_warm_s']}s / {m['p90_warm_s']}s")
    print(f"  {'Cold start':<42} {m['cold_start_s']}s")
    print(f"  {'Request errors':<42} {m['errors']}")
    print(f"  {'Memory (GB) / share on GPU':<42} {report['hardware']['size_gb']} / "
          f"{pct(report['hardware']['gpu_share'])}")
    print(f"\nVERDICT: {report['verdict']}")
    for reason in report["reasons"]:
        print(f"  - {reason}")
    if out:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(runner.report_json(report), encoding="utf-8")
        print(f"Full report: {out}")
    return 0 if report["verdict"] == "PASS" else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="bb4")
    sub = parser.add_subparsers(dest="command")
    sub.add_parser("serve", help="run the web app (default)")
    ev = sub.add_parser("eval", help="score a local model on BB4's tasks (synthetic data)")
    ev.add_argument("--model", required=True)
    ev.add_argument("--runs", type=int, default=3)
    ev.add_argument("--json", type=Path, default=None, help="write the full report here")
    ev.add_argument("--skip-cold-start", action="store_true")
    vs = sub.add_parser("voice-setup", help="download the local speech-to-text model")
    vs.add_argument("--model", default="distil-small.en")
    vs.add_argument("--yes", action="store_true", help="confirm the download")
    sub.add_parser("seed-demo", help="add clearly labelled demo projects to try the assistant")
    restore = sub.add_parser("restore", help="restore a deleted project from its snapshot")
    restore.add_argument("file", type=Path)
    args = parser.parse_args(argv)

    if args.command == "restore":
        return _restore(args.file)
    if args.command == "seed-demo":
        return _seed_demo()
    if args.command == "voice-setup":
        return _voice_setup(args.model, args.yes)
    if args.command == "eval":
        return _eval(args.model, max(1, args.runs), args.json, args.skip_cold_start)

    import os

    import uvicorn

    # Always loopback only; the port can be changed (launcher: BB4.bat -Port N).
    port = int(os.environ.get("BB4_PORT", "8000"))
    uvicorn.run("bb4.main:create_app", factory=True, host="127.0.0.1", port=port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
