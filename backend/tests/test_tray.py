"""The island's Tray (bb4.tray): the phone listener runs for real here, but only on 127.0.0.1 and
into a temporary folder; nothing listens on the network."""

import time

import httpx
from fastapi.testclient import TestClient
from starlette.testclient import TestClient as PhoneClient

from bb4.main import create_app
from bb4.tray import TrayService
from bb4.tray import lan
from bb4.tray.lan import phone_app, pick_address, safe_name, unique


def tray(tmp_path, clock=None):
    t = TrayService(tmp_path / "BB4", host="127.0.0.1", wanted_port=0, now=clock or time.monotonic)
    t.token = "tok-" + "a" * 20  # as if started, for the in-process phone client
    t.address, t.port = "127.0.0.1", 1
    t._server = object()
    return t


def test_safe_names():
    assert safe_name("IMG_001.jpg") == "IMG_001.jpg"
    assert safe_name("..\\..\\Windows\\evil.exe") == "evil.exe"
    assert safe_name("a/b/c:d?.txt") == "c_d_.txt"
    assert safe_name("CON.txt").startswith("file ")
    assert safe_name("").startswith("file ")
    assert len(safe_name("x" * 400 + ".jpeg")) <= 150 and safe_name("x" * 400 + ".jpeg").endswith(".jpeg")


def test_unique_names(tmp_path):
    (tmp_path / "a.jpg").write_bytes(b"1")
    (tmp_path / "a (2).jpg").write_bytes(b"2")
    assert unique(tmp_path, "a.jpg").name == "a (3).jpg"
    assert unique(tmp_path, "b.jpg").name == "b.jpg"


def test_phone_page_upload_and_download(tmp_path):
    t = tray(tmp_path)
    got = []
    t.on_received = got.append
    phone = PhoneClient(phone_app(t))
    base = f"/{t.token}/"

    page = phone.get(base)
    assert page.status_code == 200 and "Send files to the PC" in page.text
    assert "no-store" in page.headers["cache-control"]

    r = phone.put(base + "upload?name=holiday.jpg", content=b"\xff\xd8 picture")
    assert r.json() == {"name": "holiday.jpg", "size": 10}
    assert (tmp_path / "BB4" / "holiday.jpg").read_bytes() == b"\xff\xd8 picture"
    assert phone.put(base + "upload?name=holiday.jpg", content=b"again").json()["name"] == "holiday (2).jpg"
    assert got == ["holiday.jpg", "holiday (2).jpg"]
    assert [f["name"] for f in t.received()][0] in ("holiday.jpg", "holiday (2).jpg")

    pc_file = tmp_path / "report.pdf"
    pc_file.write_bytes(b"%PDF-1.7")
    offer = t.offer(str(pc_file))
    assert phone.get(base + "list").json() == {"files": [{"id": offer["id"], "name": "report.pdf", "size": 8}]}
    d = phone.get(base + f"files/{offer['id']}")
    assert d.content == b"%PDF-1.7" and "report.pdf" in d.headers["content-disposition"]
    t.withdraw(offer["id"])
    assert phone.get(base + f"files/{offer['id']}").status_code == 404


def test_wrong_token_or_path_says_nothing(tmp_path):
    t = tray(tmp_path)
    phone = PhoneClient(phone_app(t))
    for path in ("/", "/nope/", "/nope/list", f"/{t.token}x/", "/api/projects", f"/{t.token}/files/zzz"):
        r = phone.get(path)
        assert r.status_code == 404 and r.text == "Not found", path
    assert phone.put("/nope/upload?name=x.txt", content=b"x").status_code == 404
    assert not (tmp_path / "BB4").exists()


def test_too_big_is_refused_and_leaves_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(lan, "MAX_BYTES", 10)
    t = tray(tmp_path)
    phone = PhoneClient(phone_app(t))
    r = phone.put(f"/{t.token}/upload?name=big.bin", content=b"x" * 50)
    assert r.status_code == 413
    assert list((tmp_path / "BB4").iterdir()) == []


def test_really_listens_and_stops(tmp_path):
    t = TrayService(tmp_path / "BB4", host="127.0.0.1", wanted_port=0)
    state = t.start()
    try:
        assert state["phone"]["on"] and state["phone"]["qr"].startswith("data:image/svg+xml")
        url = state["phone"]["url"]
        assert url.startswith("http://127.0.0.1:") and len(t.token) >= 22
        for _ in range(50):
            try:
                if httpx.get(url, timeout=1).status_code == 200:
                    break
            except httpx.HTTPError:
                time.sleep(0.1)
        assert "BB4 Tray" in httpx.get(url, timeout=2).text
        assert t.start()["phone"]["url"] == url  # starting again keeps the same one
    finally:
        assert t.stop()["phone"] == {**t.state()["phone"], "on": False}
    try:
        httpx.get(url, timeout=1)
        reached = True
    except httpx.HTTPError:
        reached = False
    assert not reached


def test_stops_after_idle(tmp_path, monkeypatch):
    clock = [0.0]
    t = TrayService(tmp_path / "BB4", host="127.0.0.1", wanted_port=0, now=lambda: clock[0])
    t.start()
    assert t.state()["phone"]["stops_in"] == lan.IDLE_S
    clock[0] = lan.IDLE_S + 1
    for _ in range(40):
        if not t.on:
            break
        time.sleep(0.1)
    assert not t.on


def test_api(tmp_path, monkeypatch):
    monkeypatch.setenv("BB4_TRAY_DIR", str(tmp_path / "in"))
    app = create_app(tmp_path / "bb4.db", media_source=None)
    app.state.tray = TrayService(tmp_path / "in", host="127.0.0.1", wanted_port=0)
    with TestClient(app, base_url="http://localhost") as c:
        assert c.get("/api/tray").json()["phone"]["on"] is False
        on = c.post("/api/tray/phone").json()["phone"]
        assert on["on"] and on["url"] and on["qr"]
        f = tmp_path / "song.mp3"
        f.write_bytes(b"ID3")
        offered = c.post("/api/tray/offer", json={"path": str(f)}).json()["offered"]
        assert [o["name"] for o in offered] == ["song.mp3"]
        assert c.post("/api/tray/offer", json={"path": str(tmp_path / "nope.txt")}).status_code == 404
        assert c.delete(f"/api/tray/offer/{offered[0]['id']}").json()["offered"] == []
        assert c.delete("/api/tray/phone").json()["phone"]["on"] is False


def test_picks_the_home_network_not_a_vpn_tunnel():
    assert pick_address(["172.19.0.1", "192.168.1.101"]) == "192.168.1.101"  # Happ's tunnel and the Wi-Fi
    assert pick_address(["10.0.0.7", "172.20.1.2"]) == "10.0.0.7"
    assert pick_address(["169.254.3.4", "127.0.0.1"]) is None
    assert pick_address([]) is None


def test_finds_this_pcs_address():
    ip = lan.lan_address()
    assert ip is None or (not ip.startswith(("127.", "169.254.")) and ip.count(".") == 3)


def test_uses_the_fixed_port_or_any_free_one(tmp_path):
    import socket as s
    taken = s.socket()
    taken.bind(("127.0.0.1", 0))
    port = taken.getsockname()[1]
    t = TrayService(tmp_path / "BB4", host="127.0.0.1", wanted_port=port + 1)
    try:
        assert t.start()["phone"]["url"].startswith(f"http://127.0.0.1:{port + 1}/")
    finally:
        t.stop()
    taken.listen()
    t = TrayService(tmp_path / "BB4", host="127.0.0.1", wanted_port=port)  # in use: another port
    try:
        url = t.start()["phone"]["url"]
        assert url and f":{port}/" not in url
    finally:
        t.stop()
        taken.close()
