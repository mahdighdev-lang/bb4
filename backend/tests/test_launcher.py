"""The Windows launcher (scripts/start-bb4.ps1) starts a working, loopback-only app."""

import os
import shutil
import socket
import subprocess
import time
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "start-bb4.ps1"

pytestmark = pytest.mark.skipif(
    os.name != "nt" or shutil.which("powershell") is None
    or not (ROOT / "frontend" / "dist" / "index.html").exists(),
    reason="needs Windows PowerShell and a built UI (npm run build)",
)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _get(url: str, timeout: float = 2.0) -> tuple[int, str]:
    with urllib.request.urlopen(url, timeout=timeout) as r:  # noqa: S310 (loopback only)
        return r.status, r.read().decode("utf-8", "replace")


def _launch(port: int, tmp_path: Path) -> subprocess.Popen:
    env = {
        **os.environ,
        "BB4_DB_PATH": str(tmp_path / "bb4.db"),
        "BB4_SKIP_OLLAMA": "1",  # never start Ollama as a test side effect
        "BB4_ISLAND": "off",     # nor the island on the screen
    }
    return subprocess.Popen(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(SCRIPT),
         "-NoBrowser", "-Port", str(port)],
        env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )


def _stop(proc: subprocess.Popen) -> None:
    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    proc.wait(timeout=15)


def _wait_healthy(port: int, proc: subprocess.Popen, seconds: int = 60) -> None:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if proc.poll() is not None:
            raise AssertionError(f"launcher exited early:\n{proc.stdout.read()}")
        try:
            if _get(f"http://127.0.0.1:{port}/api/health", 1)[0] == 200:
                return
        except OSError:
            time.sleep(0.5)
    raise AssertionError("launcher did not become healthy in time")


def test_launcher_serves_ui_and_api_on_loopback_only(tmp_path):
    port = _free_port()
    proc = _launch(port, tmp_path)
    try:
        _wait_healthy(port, proc)
        status, html = _get(f"http://127.0.0.1:{port}/")
        assert status == 200 and 'id="root"' in html
        assert _get(f"http://127.0.0.1:{port}/api/projects")[1].strip() == "[]"
        # Not reachable via a non-loopback address of this machine.
        lan_ip = socket.gethostbyname(socket.gethostname())
        if not lan_ip.startswith("127."):
            with pytest.raises(OSError):
                _get(f"http://{lan_ip}:{port}/api/health", 1)
    finally:
        _stop(proc)


def test_second_launch_reuses_the_running_instance(tmp_path):
    port = _free_port()
    first = _launch(port, tmp_path)
    try:
        _wait_healthy(port, first)
        second = _launch(port, tmp_path)
        out, _ = second.communicate(timeout=60)
        assert second.returncode == 0
        assert "already running" in out
    finally:
        _stop(first)


def test_launcher_refuses_a_port_used_by_something_else(tmp_path):
    with socket.socket() as blocker:
        blocker.bind(("127.0.0.1", 0))
        blocker.listen()
        port = blocker.getsockname()[1]
        proc = _launch(port, tmp_path)
        out, _ = proc.communicate(timeout=60)
    assert proc.returncode != 0
    assert "used by another program" in out
