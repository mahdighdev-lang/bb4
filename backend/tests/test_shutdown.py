"""Quit BB4 (the island's power sheet, the Windows tray): POST /api/app/quit stops the server
and python -m bb4 ends with QUIT_EXIT_CODE, which the start scripts and the launcher know."""

import threading

from fastapi.testclient import TestClient

from bb4.api.shutdown import QUIT_EXIT_CODE
from bb4.main import create_app

HEADER = {"X-BB4-Quit": "yes"}
LOCAL = "http://localhost"  # BB4 answers only requests addressed to this machine


def client(tmp_path, on_quit=None) -> TestClient:
    return TestClient(create_app(db_path=tmp_path / "bb4.db", media_source=None, on_quit=on_quit), base_url=LOCAL)


def test_quit_stops_bb4(tmp_path):
    asked = []
    r = client(tmp_path, on_quit=lambda: asked.append(1)).post("/api/app/quit", headers=HEADER)
    assert r.status_code == 202
    assert r.json() == {"quitting": True}
    assert asked == [1]


def test_a_web_page_cannot_quit_bb4(tmp_path):
    """A page in a browser can't add the header (BB4 allows no CORS), so it is refused."""
    asked = []
    c = client(tmp_path, on_quit=lambda: asked.append(1))
    assert c.post("/api/app/quit").status_code == 403
    assert c.post("/api/app/quit", headers={"X-BB4-Quit": "no"}).status_code == 403
    assert c.get("/api/app/quit").status_code == 405
    assert asked == []


def test_without_a_way_to_stop_it_says_so(tmp_path):
    assert client(tmp_path).post("/api/app/quit", headers=HEADER).status_code == 409


def test_python_m_bb4_ends_with_the_quit_code(monkeypatch, tmp_path):
    import uvicorn

    from bb4.__main__ import main

    monkeypatch.setenv("BB4_DB_PATH", str(tmp_path / "bb4.db"))

    class FakeServer:
        """Answers one quit like the real server would, then stops once told to."""

        def __init__(self, config):
            self.config = config
            self.should_exit = False

        def run(self):
            assert TestClient(self.config.app, base_url=LOCAL).post("/api/app/quit", headers=HEADER).status_code == 202
            stopped = threading.Event()
            for _ in range(50):
                if self.should_exit:
                    stopped.set()
                    break
                stopped.wait(0.05)
            assert stopped.is_set(), "the server was never told to stop"

    monkeypatch.setattr(uvicorn, "Server", FakeServer)
    monkeypatch.setattr(uvicorn, "Config", lambda app, **kw: type("C", (), {"app": app, **kw})())
    assert main([]) == QUIT_EXIT_CODE
