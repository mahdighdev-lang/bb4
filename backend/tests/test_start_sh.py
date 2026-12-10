"""The macOS/Linux start script (scripts/start-bb4.sh): the backend comes up on 127.0.0.1 only, and
Ctrl+C (SIGTERM) or quitting the island stops everything. A stand-in replaces the island
(BB4_ELECTRON), so no window opens. Runs where bash and the backend's .venv exist (not on Windows,
which has its own launcher test); it never sets anything up as a side effect."""

import os
import shutil
import signal
import socket
import subprocess
import time
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "start-bb4.sh"
VENV_PY = ROOT / "backend" / ".venv" / "bin" / "python"

pytestmark = pytest.mark.skipif(
    os.name == "nt" or shutil.which("bash") is None or not VENV_PY.exists(),
    reason="needs bash and backend/.venv (scripts/start-bb4.sh creates it on a first run)",
)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _up(port: int) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"http://127.0.0.1:{port}/api/health", timeout=1) as r:
            return r.status == 200
    except OSError:
        return False


def _env(tmp_path: Path, **extra) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith("BB4_")}
    return {**env, "BB4_DB_PATH": str(tmp_path / "bb4.db"), **extra}


def _wait(check, seconds: float) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        if check():
            return True
        time.sleep(0.25)
    return False


def test_script_is_valid_bash():
    assert subprocess.run(["bash", "-n", str(SCRIPT)]).returncode == 0
    assert os.access(SCRIPT, os.X_OK), "start-bb4.sh must be executable (git update-index --chmod=+x)"


def test_starts_on_loopback_and_stops_on_ctrl_c(tmp_path):
    port = _free_port()
    proc = subprocess.Popen([str(SCRIPT), "--no-island", "--port", str(port)], env=_env(tmp_path),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    out = []
    try:
        for line in proc.stdout:  # the script says Ready once its own check saw BB4 answer
            out.append(line)
            if "Ready: http://127.0.0.1:" in line:
                break
        assert _up(port), "BB4 didn't come up:\n" + "".join(out)
        # loopback only: not reachable on another address of this machine
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.connect(("192.0.2.1", 9))
                other = s.getsockname()[0]
            except OSError:
                other = None
        if other and not other.startswith("127."):
            with pytest.raises(OSError):
                socket.create_connection((other, port), timeout=1).close()
        proc.send_signal(signal.SIGTERM)
        proc.wait(timeout=20)
        assert _wait(lambda: not _up(port), 10), "BB4 kept running after the script stopped"
    finally:
        if proc.poll() is None:
            proc.kill()
    assert any("Ready: http://127.0.0.1:" in line for line in out)


def test_quit_bb4_ends_the_script_quietly(tmp_path):
    """Quit BB4 (the island's power options): BB4 stops and the script ends with it, without an error."""
    port = _free_port()
    proc = subprocess.Popen([str(SCRIPT), "--no-island", "--port", str(port)], env=_env(tmp_path),
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        assert _wait(lambda: _up(port), 60)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        quit_request = urllib.request.Request(f"http://127.0.0.1:{port}/api/app/quit", method="POST",
                                              headers={"X-BB4-Quit": "yes"})
        with opener.open(quit_request, timeout=5) as r:
            assert r.status == 202
        proc.wait(timeout=20)
    finally:
        if proc.poll() is None:
            proc.kill()
    out = proc.stdout.read()
    assert proc.returncode == 0 and "BB4 Agents was closed." in out, out
    assert not _up(port)


def test_a_taken_port_is_refused(tmp_path):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        out = subprocess.run([str(SCRIPT), "--no-island", "--port", str(port)], env=_env(tmp_path),
                             capture_output=True, text=True, timeout=60)
    assert out.returncode == 1 and "used by another program" in out.stderr


def test_bad_options_are_refused(tmp_path):
    out = subprocess.run([str(SCRIPT), "--port", "abc"], env=_env(tmp_path), capture_output=True, text=True, timeout=30)
    assert out.returncode == 2


island_ready = pytest.mark.skipif(
    not (ROOT / "island" / "dist" / "index.html").exists()
    or subprocess.run([str(VENV_PY), "-c", "import recurring_ical_events"], capture_output=True).returncode != 0,
    reason="needs a built island (npm run build) and the [media] extra, so nothing gets set up",
)


@island_ready
def test_quitting_the_island_stops_the_backend(tmp_path):
    port = _free_port()
    seen = tmp_path / "island-args.txt"
    island = tmp_path / "island"
    # a stand-in island: notes how it was started, waits for BB4, then quits (like "Quit BB4 Agents")
    island.write_text(f'#!/bin/bash\nprintf "%s\\n" "$@" > "{seen}"\nsleep 3\nexit 0\n')
    island.chmod(0o755)
    env = _env(tmp_path, BB4_ELECTRON=str(island), BB4_ISLAND_NOTCH="under", BB4_ISLAND_AUDIO_DEVICE="BlackHole 2ch")
    proc = subprocess.Popen([str(SCRIPT), "--port", str(port)], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        assert _wait(lambda: _up(port), 60)
        proc.wait(timeout=30)
    finally:
        if proc.poll() is None:
            proc.kill()
    out = proc.stdout.read()
    assert proc.returncode == 0 and "The island was closed: stopping BB4." in out
    assert _wait(lambda: not _up(port), 10)
    args = seen.read_text().splitlines()
    assert args[:2] == [str(ROOT / "island"), f"--bb4-url=http://127.0.0.1:{port}"]
    assert "--notch=under" in args and "--audio-device=BlackHole 2ch" in args

