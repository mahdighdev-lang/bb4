"""The phone listener (ADR 0015). BB4's API only listens on 127.0.0.1; this is the one deliberate
exception, and it is small:

- It runs only while you have Phone on in the island's Tray, on this PC's Wi-Fi address and a
  random port, and stops by itself after IDLE_S without use (or when you turn it off).
- Every address starts with a random 128-bit token that is only in the QR code the island shows,
  so nobody else on the network can guess it. A wrong token gets a plain 404.
- It does three things: the small page your phone opens, receiving a file from the phone (saved
  in Downloads/BB4), and sending the files you chose on the PC. Nothing else of BB4 is reachable.
"""

from __future__ import annotations

import hmac
import os
import re
import secrets
import socket
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

IDLE_S = 10 * 60
# One fixed port, so Windows Firewall can allow exactly this one (BB4_TRAY_PORT changes it). If
# it's taken, any free port is used, which the firewall may then block. (The macOS firewall
# allows or blocks by app, not by port: it asks once about Python.)
PORT = int(os.environ.get("BB4_TRAY_PORT", "8765"))
MAX_BYTES = 4 * 1024**3  # one file from the phone
KEEP_RECEIVED = 30       # how many received files the tray lists


def _windows_lan() -> list[str]:
    """Windows: the IPv4 addresses of adapters that are up and have a real gateway on the local
    network. A VPN's tunnel (which often takes the default route) has none, so it's left out."""
    import subprocess

    from bb4 import platforms

    script = ("Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and "
              "$_.IPv4DefaultGateway.NextHop -ne '0.0.0.0' -and $_.NetAdapter.Status -eq 'Up' } | "
              "ForEach-Object { \"$($_.IPv4Address.IPAddress)|$($_.InterfaceAlias)\" }")
    try:
        out = subprocess.run(["powershell.exe", "-NoProfile", "-Command", script], capture_output=True, timeout=15,
                             **platforms.quiet()).stdout.decode("utf-8", "replace")
    except (OSError, subprocess.TimeoutExpired):
        return []
    rows = [line.strip().split("|", 1) for line in out.splitlines() if "|" in line]
    # Wi-Fi first (the phone is usually there), then any other adapter
    rows.sort(key=lambda r: 0 if re.search(r"wi-?fi|wlan|wireless", r[1], re.I) else 1)
    return [r[0].split()[0] for r in rows if r[0]]


# ---------- macOS ----------

# Interfaces a VPN or the system makes (utun: most VPNs and iCloud Private Relay; ipsec, ppp,
# WireGuard...). A phone on the Wi-Fi can't reach this Mac through them.
_TUNNEL = re.compile(r"^(utun|ipsec|ppp|tun|tap|wg|gif|stf|awdl|llw|bridge|anpi|ap)\d*$")


def is_tunnel(device: str) -> bool:
    return bool(_TUNNEL.match(device or ""))


def parse_route(text: str) -> tuple[str | None, str | None]:
    """`route -n get default` -> (gateway, interface)."""
    gateway = re.search(r"^\s*gateway:\s*(\S+)", text, re.MULTILINE)
    interface = re.search(r"^\s*interface:\s*(\S+)", text, re.MULTILINE)
    return (gateway.group(1) if gateway else None), (interface.group(1) if interface else None)


def mac_candidates(ports: list[tuple[str, str]], found: dict[str, tuple[str | None, str | None]],
                   default_device: str | None) -> list[str]:
    """This Mac's local-network addresses, best first: Wi-Fi, then other network ports (Ethernet,
    USB), then the default route's interface if it isn't a tunnel. `found`: device -> (address,
    router) from ipconfig. Only an interface with a router of its own counts (as on Windows): a
    VPN's tunnel has none and is never offered."""
    order = [d for p, d in ports if re.search(r"wi-?fi|airport", p, re.I)]
    order += [d for p, d in ports if d not in order]
    if default_device and default_device not in order:
        order.append(default_device)
    out = []
    for device in order:
        address, router = found.get(device, (None, None))
        if is_tunnel(device) or not address or not router:
            continue
        if address not in out:
            out.append(address)
    return out


def _mac_lan() -> list[str]:
    import subprocess

    from bb4.home.system import parse_hardware_ports

    def out(*args: str) -> str:
        try:
            p = subprocess.run(list(args), capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError):
            return ""
        return p.stdout.strip() if p.returncode == 0 else ""

    ports = parse_hardware_ports(out("networksetup", "-listallhardwareports"))
    _, default_device = parse_route(out("route", "-n", "get", "default"))
    devices = [d for _, d in ports] + ([default_device] if default_device else [])
    found = {d: (out("ipconfig", "getifaddr", d) or None, out("ipconfig", "getoption", d, "router") or None)
             for d in dict.fromkeys(devices) if not is_tunnel(d)}
    return mac_candidates(ports, found, default_device)


def pick_address(candidates: list[str]) -> str | None:
    """The likeliest home-network address among this PC's IPv4 addresses: 192.168.x first, then
    10.x, then 172.16-31.x; never loopback or 169.254.x (no network)."""
    def rank(ip: str) -> int:
        a = [int(x) for x in ip.split(".")]
        if a[0] == 192 and a[1] == 168:
            return 0
        if a[0] == 10:
            return 1
        if a[0] == 172 and 16 <= a[1] <= 31:
            return 2
        return 3

    usable = [ip for ip in candidates if re.fullmatch(r"\d+\.\d+\.\d+\.\d+", ip)
              and not ip.startswith(("127.", "169.254.", "0."))]
    return min(usable, key=rank) if usable else None


def lan_address() -> str | None:
    """This PC's address on your local network, for the phone. Not simply the default route's:
    with a VPN on, that is the VPN's tunnel, which the phone can't reach."""
    from bb4 import platforms

    if platforms.is_windows() or platforms.is_macos():
        found = _windows_lan() if platforms.is_windows() else _mac_lan()
        if found:
            return found[0]
    try:
        names = {a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        names = set()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))  # TEST-NET-1: sends nothing, only asks which interface
        names.add(s.getsockname()[0])
    except OSError:
        pass
    finally:
        s.close()
    return pick_address(sorted(names))


_RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$", re.I)


def safe_name(name: str) -> str:
    """A file name from the phone, made safe for Windows: no folders, no odd characters."""
    name = re.split(r"[\\/]", str(name or ""))[-1]
    name = re.sub(r'[<>:"|?*\x00-\x1f]', "_", name).strip().strip(".")
    if not name or _RESERVED.match(name):
        name = f"file {time.strftime('%Y-%m-%d %H-%M-%S')}"
    if len(name) > 150:
        stem, dot, ext = name.rpartition(".")
        name = (stem[: 140] + "." + ext[:9]) if dot and len(ext) < 10 else name[:150]
    return name


def unique(folder: Path, name: str) -> Path:
    path = folder / name
    stem, ext = path.stem, path.suffix
    n = 2
    while path.exists():
        path = folder / f"{stem} ({n}){ext}"
        n += 1
    return path


@dataclass
class Offer:
    id: str
    path: Path

    def info(self) -> dict:
        try:
            size = self.path.stat().st_size
        except OSError:
            size = None
        return {"id": self.id, "name": self.path.name, "size": size}


@dataclass
class TrayService:
    folder: Path                         # where files from the phone go (Downloads\BB4)
    host: str | None = None              # None: this PC's Wi-Fi address (tests pass 127.0.0.1)
    wanted_port: int = PORT              # tests pass 0 (any free port)
    now: callable = time.monotonic
    offers: dict[str, Offer] = field(default_factory=dict)
    token: str | None = None
    port: int | None = None
    address: str | None = None
    last_used: float = 0.0
    uploading: int = 0
    error: str | None = None
    _server: object = None
    _thread: threading.Thread | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock)
    on_received: callable = None        # told the name of each file that arrives

    # ---------- the listener ----------
    @property
    def on(self) -> bool:
        return self._server is not None

    def touch(self) -> None:
        self.last_used = self.now()

    def start(self) -> dict:
        with self._lock:
            if self.on:
                self.touch()
                return self.state()
            self.error = None
            address = self.host or lan_address()
            if not address:
                self.error = "This PC isn't on a Wi-Fi or local network."
                return self.state()
            import uvicorn

            sock = None
            for port in dict.fromkeys((self.wanted_port, 0)):
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                try:
                    sock.bind((address, port))
                    break
                except OSError as exc:
                    sock.close()
                    sock = None
                    problem = exc
            if sock is None:
                self.error = f"Couldn't listen on {address} ({problem.strerror or problem})."
                return self.state()
            self.token = secrets.token_urlsafe(16)  # 128 bits
            self.port = sock.getsockname()[1]
            self.address = address
            config = uvicorn.Config(phone_app(self), log_level="warning", access_log=False, lifespan="off")
            server = uvicorn.Server(config)
            server.install_signal_handlers = lambda: None  # it runs beside BB4's own server
            self._server = server
            self._thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True,
                                            name="bb4-tray-phone")
            self._thread.start()
            self.touch()
            threading.Thread(target=self._watch, daemon=True, name="bb4-tray-idle").start()
            return self.state()

    def stop(self) -> dict:
        with self._lock:
            server, thread = self._server, self._thread
            self._server = self._thread = None
            self.token = self.port = None
        if server is not None:
            server.should_exit = True
            if thread is not None:
                thread.join(timeout=5)
        return self.state()

    def _watch(self) -> None:
        while self.on:
            time.sleep(1)
            if self.uploading == 0 and self.now() - self.last_used > IDLE_S:
                self.stop()
                return

    @property
    def url(self) -> str | None:
        return f"http://{self.address}:{self.port}/{self.token}/" if self.on else None

    def check(self, token: str) -> bool:
        return bool(self.token) and hmac.compare_digest(token.encode(), self.token.encode())

    # ---------- files ----------
    def offer(self, path: str) -> dict:
        p = Path(path)
        if not p.is_file():
            raise FileNotFoundError(path)
        for o in self.offers.values():
            if o.path == p:
                return o.info()
        o = Offer(secrets.token_hex(6), p)
        self.offers[o.id] = o
        return o.info()

    def withdraw(self, offer_id: str) -> None:
        self.offers.pop(offer_id, None)

    def received(self) -> list[dict]:
        try:
            files = [f for f in self.folder.iterdir() if f.is_file() and not f.name.endswith(".part")]
        except OSError:
            return []
        files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
        return [{"name": f.name, "size": f.stat().st_size, "at": int(f.stat().st_mtime * 1000)}
                for f in files[:KEEP_RECEIVED]]

    def state(self) -> dict:
        stops_in = max(0, int(IDLE_S - (self.now() - self.last_used))) if self.on else None
        return {
            "phone": {"on": self.on, "url": self.url, "qr": qr_svg(self.url) if self.url else None,
                      "address": self.address if self.on else None, "stops_in": stops_in,
                      "busy": self.uploading > 0, "error": self.error},
            "offered": [o.info() for o in self.offers.values()],
            "received": self.received(),
            "folder": str(self.folder),
        }


def qr_svg(url: str) -> str:
    """The QR code for `url` as a data: address of an SVG, ready for an <img> (a full SVG with its
    namespace: without one, browsers draw nothing)."""
    import segno

    return segno.make(url, error="m").svg_data_uri(scale=5, border=2, dark="#111", light="#fff")


# ---------- the phone's side ----------

def phone_app(tray: TrayService):
    """The small app the phone talks to: its page, upload, the PC's files. Every path starts with
    the token; anything else is a 404 that says nothing."""
    from starlette.applications import Starlette
    from starlette.requests import Request
    from starlette.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse
    from starlette.routing import Route

    def guard(request: Request) -> bool:
        if not tray.check(request.path_params.get("token", "")):
            return False
        tray.touch()
        return True

    nothing = PlainTextResponse("Not found", status_code=404)
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"}

    async def page(request: Request):
        if not guard(request):
            return nothing
        return HTMLResponse(PHONE_PAGE, headers={**headers,
                            "Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"})

    async def listing(request: Request):
        if not guard(request):
            return nothing
        return JSONResponse({"files": [o.info() for o in tray.offers.values()]}, headers=headers)

    async def upload(request: Request):
        if not guard(request):
            return nothing
        name = safe_name(request.query_params.get("name", ""))
        tray.folder.mkdir(parents=True, exist_ok=True)
        target = unique(tray.folder, name)
        part = target.with_name(target.name + ".part")
        size = 0
        tray.uploading += 1
        try:
            with part.open("wb") as f:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise ValueError("too big")
                    f.write(chunk)
                    tray.touch()
            os.replace(part, target)
        except ValueError:
            part.unlink(missing_ok=True)
            return JSONResponse({"error": "That file is too big (4 GB at most)."}, status_code=413, headers=headers)
        except Exception:
            part.unlink(missing_ok=True)
            return JSONResponse({"error": "The file didn't arrive whole. Try again."}, status_code=400, headers=headers)
        finally:
            tray.uploading -= 1
        if tray.on_received:
            tray.on_received(target.name)
        return JSONResponse({"name": target.name, "size": size}, headers=headers)

    async def download(request: Request):
        if not guard(request):
            return nothing
        o = tray.offers.get(request.path_params["id"])
        if not o or not o.path.is_file():
            return nothing
        return FileResponse(o.path, filename=o.path.name, headers=headers)

    async def missing(request: Request):
        return nothing

    return Starlette(routes=[
        Route("/{token}/", page),
        Route("/{token}/list", listing),
        Route("/{token}/upload", upload, methods=["PUT", "POST"]),
        Route("/{token}/files/{id}", download),
        Route("/{path:path}", missing),
    ])


PHONE_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BB4 Tray</title>
<style>
  :root { color-scheme: dark; --bg:#0d0d0f; --card:#1b1b1f; --text:#f5f4ef; --muted:#a3a19a; --accent:#ff9a4d; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px 16px 40px; background:var(--bg); color:var(--text);
         font:16px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .eyes { display:flex; gap:10px; margin:4px 0 14px; }
  .eyes i { width:16px; height:26px; border-radius:8px; background:var(--accent);
            box-shadow:0 0 12px var(--accent); animation: blink 5s infinite; }
  @keyframes blink { 0%, 96%, 100% { transform:scaleY(1); } 98% { transform:scaleY(.1); } }
  h1 { margin:0 0 4px; font-size:22px; }
  p { margin:0 0 18px; color:var(--muted); }
  .card { background:var(--card); border-radius:18px; padding:16px; margin-bottom:14px; }
  h2 { margin:0 0 10px; font-size:15px; color:var(--muted); font-weight:600; }
  label.send { display:block; text-align:center; padding:16px; border-radius:14px; background:var(--accent);
               color:#111; font-weight:700; font-size:17px; }
  input[type=file] { display:none; }
  ul { list-style:none; margin:0; padding:0; }
  li { display:flex; align-items:center; gap:10px; padding:10px 0; border-top:1px solid #ffffff14; }
  li:first-child { border-top:0; }
  .name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .size { color:var(--muted); font-size:13px; }
  a.get { color:var(--accent); font-weight:600; text-decoration:none; }
  progress { width:70px; accent-color: var(--accent); }
  .empty { color:var(--muted); font-size:14px; }
</style></head>
<body>
  <div class="eyes" aria-hidden="true"><i></i><i></i></div>
  <h1>BB4 Tray</h1>
  <p>Files go straight to the PC over your Wi-Fi.</p>
  <div class="card">
    <label class="send">Send files to the PC<input id="pick" type="file" multiple></label>
    <ul id="sending"></ul>
  </div>
  <div class="card">
    <h2>From the PC</h2>
    <ul id="files"><li class="empty">Nothing yet. Add files in the island's Tray on the PC.</li></ul>
  </div>
<script>
  const base = location.pathname.replace(/[^/]*$/, "");
  const size = n => n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n/1024).toFixed(0) + " KB" : (n/1048576).toFixed(1) + " MB";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  document.getElementById("pick").addEventListener("change", e => { for (const f of e.target.files) send(f); e.target.value = ""; });
  function send(file) {
    const li = el("li"), name = el("span", "name", file.name), bar = el("progress"), note = el("span", "size", size(file.size));
    bar.max = 1; bar.value = 0; li.append(name, bar, note);
    document.getElementById("sending").prepend(li);
    const x = new XMLHttpRequest();
    x.open("PUT", base + "upload?name=" + encodeURIComponent(file.name));
    x.upload.onprogress = ev => { if (ev.lengthComputable) bar.value = ev.loaded / ev.total; };
    x.onload = () => { bar.remove(); note.textContent = x.status === 200 ? "sent ✓" : (JSON.parse(x.responseText || "{}").error || "failed"); };
    x.onerror = () => { bar.remove(); note.textContent = "failed: is the PC's Tray still on?"; };
    x.send(file);
  }
  async function refresh() {
    try {
      const r = await fetch(base + "list", { cache: "no-store" });
      if (!r.ok) return;
      const { files } = await r.json();
      const ul = document.getElementById("files");
      ul.replaceChildren();
      if (!files.length) ul.append(el("li", "empty", "Nothing yet. Add files in the island's Tray on the PC."));
      for (const f of files) {
        const li = el("li"), a = el("a", "get", "Save");
        a.href = base + "files/" + encodeURIComponent(f.id); a.setAttribute("download", f.name);
        li.append(el("span", "name", f.name), el("span", "size", size(f.size)), a);
        ul.append(li);
      }
    } catch {}
  }
  refresh(); setInterval(refresh, 3000);
</script>
</body></html>
"""

