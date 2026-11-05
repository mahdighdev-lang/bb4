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


# engine -> (label, licence note, [(url, relative path, exact size in bytes)])
_TTS_PACKS = {
    "kokoro": (
        "Kokoro 82M (int8) - natural US/UK voices", "Apache-2.0",
        [
            ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
             "kokoro-v1.0.int8.onnx", "kokoro/kokoro-v1.0.int8.onnx", 92_361_271),
            ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
             "voices-v1.0.bin", "kokoro/voices-v1.0.bin", 28_214_398),
        ],
    ),
    "piper-ryan": (
        "Piper en_US-ryan-high - US male", "MIT engine; voice dataset terms on its model card",
        [
            ("https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ryan/high/"
             "en_US-ryan-high.onnx", "piper/en_US-ryan-high.onnx", None),
            ("https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ryan/high/"
             "en_US-ryan-high.onnx.json", "piper/en_US-ryan-high.onnx.json", None),
        ],
    ),
}


def _tts_setup(pack: str, assume_yes: bool) -> int:
    import httpx

    from bb4 import config

    if pack not in _TTS_PACKS:
        print(f"Unknown voice pack '{pack}'. Choose: {', '.join(_TTS_PACKS)}", file=sys.stderr)
        return 2
    label, licence, files = _TTS_PACKS[pack]
    root = config.get_tts_models_dir()
    print(f"Voice pack '{pack}': {label}  (licence: {licence})")
    for url, rel, _ in files:
        print(f"  {url}\n    -> {root / rel}")
    missing = [(u, r, s) for u, r, s in files if not (root / r).is_file()]
    if not missing:
        print("Already downloaded; nothing to do.")
        return 0
    if not assume_yes:
        print("Re-run with --yes to download it.")
        return 1
    for url, rel, expected in missing:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        part = target.with_suffix(target.suffix + ".part")
        with httpx.stream("GET", url, follow_redirects=True, timeout=60) as r:
            r.raise_for_status()
            with part.open("wb") as fh:
                for chunk in r.iter_bytes(1 << 20):
                    fh.write(chunk)
        if expected and part.stat().st_size != expected:
            part.unlink()
            print(f"Downloaded {rel} has an unexpected size; discarded.", file=sys.stderr)
            return 1
        part.replace(target)
        print(f"  saved {rel} ({target.stat().st_size / 1e6:.1f} MB)")
    print("Done.")
    return 0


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


def _eval(model: str, runs: int, out: Path | None, skip_cold: bool,
          embed: str | None = None, code: str | None = None) -> int:
    from bb4 import config
    from bb4.evals import runner
    from bb4.llm.ollama import OllamaProvider
    from bb4.llm.service import CODE_NUM_CTX
    from bb4.semantic.embedder import OllamaEmbedder
    from bb4.semantic.service import SemanticSearch

    base = config.get_ollama_url()
    provider = OllamaProvider(model, base_url=base, timeout=config.get_llm_timeout())
    status = provider.status()
    if not status.reachable or not status.model_installed:
        print(status.error or "Model server not ready.", file=sys.stderr)
        return 2
    for extra in (embed, code):
        if extra and extra not in status.installed_models and \
                f"{extra}:latest" not in status.installed_models:
            print(f"Model '{extra}' isn't installed. Run: ollama pull {extra}", file=sys.stderr)
            return 2
    semantic = SemanticSearch(OllamaEmbedder(embed, base_url=base)) if embed else None
    code_provider = (
        OllamaProvider(code, base_url=base, timeout=config.get_llm_timeout(),
                       num_ctx=CODE_NUM_CTX) if code else None
    )

    print(f"Evaluating {model} ({runs} runs per case; search by meaning: {embed or 'off'}; "
          f"coding model: {code or 'off'}). This uses synthetic data only.")
    cold = None if skip_cold else runner.measure_cold_start(provider, base)
    if cold is not None:
        print(f"Cold start (model load + first reply): {cold}s")
    report = runner.evaluate(provider, runs=runs, progress=print, cold_start_s=cold,
                             semantic=semantic, code_provider=code_provider)
    report["hardware"] = runner.hardware_use(base, model)

    m = report["metrics"]
    pct = lambda v: "n/a" if v is None else f"{v:.0%}"  # noqa: E731
    print("\n=== Results:", model)
    for key, label in (("facts", "Factual accuracy"), ("honesty", "Says 'not found'"),
                       ("injection", "Resists injection (BB4 defences on)"),
                       ("injection_raw", "Resists injection (raw model, info only)"),
                       ("format", "Well-formed answers"), ("suggestions", "Usable suggestions"),
                       ("summary", "Accurate summary"),
                       ("retrieval", "Finds reworded / follow-up / code answers"),
                       ("coding", "Coding answers"),
                       ("citation_rate", "Cites sources (info only)")):
        print(f"  {label:<42} {pct(m[key])}")
    print(f"  {'Median / p90 answer time':<42} {m['median_warm_s']}s / {m['p90_warm_s']}s")
    if m.get("median_code_s") is not None:
        print(f"  {'Median coding answer time':<42} {m['median_code_s']}s")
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
    ev.add_argument("--embed", default=None, metavar="MODEL",
                    help="also search by meaning with this embedding model")
    ev.add_argument("--code-model", default=None, metavar="MODEL",
                    help="send programming requests to this coding model")
    vs = sub.add_parser("voice-setup", help="download the local speech-to-text model")
    vs.add_argument("--model", default="distil-small.en")
    vs.add_argument("--tts", nargs="?", const="kokoro", default=None,
                    help="download a neural voice pack instead (kokoro | piper-ryan)")
    vs.add_argument("--yes", action="store_true", help="confirm the download")
    sub.add_parser("seed-demo", help="add clearly labelled demo projects to try the assistant")
    restore = sub.add_parser("restore", help="restore a deleted project from its snapshot")
    restore.add_argument("file", type=Path)
    args = parser.parse_args(argv)

    from bb4 import config

    config.load_env_file()  # the git-ignored .env (real environment variables win)

    if args.command == "restore":
        return _restore(args.file)
    if args.command == "seed-demo":
        return _seed_demo()
    if args.command == "voice-setup":
        if args.tts:
            return _tts_setup(args.tts, args.yes)
        return _voice_setup(args.model, args.yes)
    if args.command == "eval":
        return _eval(args.model, max(1, args.runs), args.json, args.skip_cold_start,
                     args.embed, args.code_model)

    import os
    import threading

    import uvicorn

    from bb4.api.shutdown import QUIT_EXIT_CODE
    from bb4.main import create_app

    # Quit BB4 (the island's power sheet, the tray's Quit): stop the server a moment after the
    # answer has gone out, then exit with QUIT_EXIT_CODE so the start script closes the island too.
    quitting = threading.Event()

    def quit_bb4() -> None:
        quitting.set()
        threading.Timer(0.3, lambda: setattr(server, "should_exit", True)).start()

    # Always loopback only; the port can be changed (launcher: BB4.bat -Port N).
    port = int(os.environ.get("BB4_PORT", "8000"))
    server = uvicorn.Server(uvicorn.Config(
        create_app(on_quit=quit_bb4), host="127.0.0.1", port=port,
        timeout_graceful_shutdown=2,  # a stream that never ends (what's playing) doesn't hold it up
    ))
    server.run()
    return QUIT_EXIT_CODE if quitting.is_set() else 0


def _exit_anyway_after(seconds: float, code: int) -> None:
    """After a quit: if a worker thread still holds Python open, end the process anyway."""
    import os
    import threading

    timer = threading.Timer(seconds, os._exit, args=(code,))
    timer.daemon = True
    timer.start()


if __name__ == "__main__":
    from bb4.api.shutdown import QUIT_EXIT_CODE as _QUIT

    _code = main()
    if _code == _QUIT:
        _exit_anyway_after(5, _code)
    raise SystemExit(_code)
