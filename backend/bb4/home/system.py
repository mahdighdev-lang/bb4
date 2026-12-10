"""Wi-Fi, Bluetooth and (on a Mac) the battery for the island's Home page, as the system reports
them. Read-only. Windows: netsh and the winrt radios; macOS: system_profiler, networksetup and
pmset. The text parsing is plain functions, tested with sample outputs (tests/test_home.py,
tests/test_home_macos.py)."""

import re
import subprocess
from dataclasses import dataclass

from bb4 import platforms


@dataclass(frozen=True)
class Wifi:
    connected: bool
    name: str | None      # the network's name (SSID); None if not connected or hidden by macOS
    signal: int | None    # 0-100 %


@dataclass(frozen=True)
class Battery:
    present: bool          # False: a Mac without a battery (a desktop)
    level: float | None    # 0..1
    charging: bool


def parse_netsh(text: str) -> Wifi:
    """The first adapter in `netsh wlan show interfaces`."""
    def field(name: str) -> str | None:
        m = re.search(rf"^\s*{name}\s*:\s*(.+?)\s*$", text, re.MULTILINE)
        return m.group(1) if m else None

    state = (field("State") or "").lower()
    signal = field("Signal")
    connected = state == "connected"
    return Wifi(
        connected=connected,
        name=field("SSID") if connected else None,
        signal=int(signal.rstrip("%")) if connected and signal and signal.rstrip("%").isdigit() else None,
    )


# ---------- macOS ----------

def signal_percent(dbm: int) -> int:
    """A received signal in dBm as 0-100 % (-50 dBm or better is 100 %, -100 dBm is 0 %)."""
    return max(0, min(100, 2 * (dbm + 100)))


def _hidden(name: str | None) -> bool:
    return not name or name.strip().lower() in ("<redacted>", "redacted", "<hidden>")


def parse_airport(text: str) -> Wifi | None:
    """`system_profiler SPAirPortDataType`: the first Wi-Fi interface (en0...), or None without
    one. Since macOS 14.4/15 the network's name shows as "<redacted>" unless the asking app may
    use Location Services; then the name is None."""
    blocks = re.split(r"^\s+(en\d+|awdl\d+|llw\d+):\s*$", text, flags=re.MULTILINE)
    # blocks: [before, "en0", body, "awdl0", body, ...]
    for name, body in zip(blocks[1::2], blocks[2::2]):
        if not name.startswith("en"):
            continue
        status = re.search(r"^\s*Status:\s*(.+?)\s*$", body, re.MULTILINE)
        if not status:
            continue
        if status.group(1).lower() != "connected":
            return Wifi(connected=False, name=None, signal=None)
        current = re.search(r"Current Network Information:\s*\n\s+(.+?):\s*\n(.*?)(?:\n\s+Other Local|\Z)", body,
                            re.DOTALL)
        ssid = current.group(1).strip() if current else None
        detail = current.group(2) if current else body
        rssi = re.search(r"Signal / Noise:\s*(-?\d+)\s*dBm", detail)
        return Wifi(connected=True, name=None if _hidden(ssid) else ssid,
                    signal=signal_percent(int(rssi.group(1))) if rssi else None)
    return None


def parse_airport_network(text: str) -> str | None:
    """`networksetup -getairportnetwork en0` -> the network's name, or None."""
    m = re.search(r"^Current (?:Wi-Fi|AirPort) Network:\s*(.+?)\s*$", text, re.MULTILINE)
    return None if not m or _hidden(m.group(1)) else m.group(1)


def parse_hardware_ports(text: str) -> list[tuple[str, str]]:
    """`networksetup -listallhardwareports` -> [(port, device)], e.g. ("Wi-Fi", "en0")."""
    return re.findall(r"^Hardware Port:\s*(.+?)\s*\nDevice:\s*(\S+)", text, re.MULTILINE)


def parse_bluetooth(text: str) -> bool | None:
    """`system_profiler SPBluetoothDataType`: is the Bluetooth controller on?"""
    m = re.search(r"^\s*(?:State|Bluetooth Power):\s*(On|Off)\b", text, re.MULTILINE | re.IGNORECASE)
    return m.group(1).lower() == "on" if m else None


def parse_pmset(text: str) -> Battery | None:
    """`pmset -g batt` -> the internal battery; a Mac without one gives present=False."""
    if "Now drawing from" not in text and "InternalBattery" not in text:
        return None
    m = re.search(r"InternalBattery[^\t\n]*\s+(\d{1,3})%;\s*([^;]+);", text)
    if not m:
        return Battery(present=False, level=None, charging=False)
    status = m.group(2).strip().lower()
    return Battery(present=True, level=min(100, int(m.group(1))) / 100,
                   charging=status in ("charging", "finishing charge"))


def _out(args: list[str], timeout: float = 8) -> str | None:
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout, **platforms.quiet())
    except (OSError, subprocess.SubprocessError):
        return None
    return p.stdout if p.returncode == 0 else None


def _mac_wifi() -> Wifi | None:
    found = parse_airport(_out(["system_profiler", "SPAirPortDataType"], 15) or "")
    if found is None or not found.connected or found.name:
        return found
    # the name is hidden in system_profiler: networksetup may still say it
    ports = parse_hardware_ports(_out(["networksetup", "-listallhardwareports"]) or "")
    device = next((d for p, d in ports if p.lower() in ("wi-fi", "airport")), "en0")
    name = parse_airport_network(_out(["networksetup", "-getairportnetwork", device]) or "")
    return Wifi(connected=True, name=name, signal=found.signal)


# ---------- the system's answers ----------

def wifi() -> Wifi | None:
    """None where there is no Wi-Fi adapter (or it can't be told)."""
    if platforms.is_macos():
        return _mac_wifi()
    if not platforms.is_windows():
        return None
    try:
        out = subprocess.run(["netsh", "wlan", "show", "interfaces"], capture_output=True, text=True,
                             timeout=5, **platforms.quiet())
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0 or "State" not in out.stdout:
        return None
    return parse_netsh(out.stdout)


def battery() -> Battery | None:
    """The Mac's battery from pmset. None elsewhere: on Windows the island reads the battery
    from the browser engine (navigator.getBattery), as before."""
    if not platforms.is_macos():
        return None
    return parse_pmset(_out(["pmset", "-g", "batt"]) or "")


async def bluetooth_on() -> bool | None:
    """Whether the Bluetooth radio is on; None where it can't be told."""
    if platforms.is_macos():
        from fastapi.concurrency import run_in_threadpool

        return parse_bluetooth(await run_in_threadpool(_out, ["system_profiler", "SPBluetoothDataType"], 15) or "")
    try:
        from winrt.windows.devices.radios import Radio, RadioKind, RadioState

        radios = await Radio.get_radios_async()
        for r in radios:
            if r.kind == RadioKind.BLUETOOTH:
                return r.state == RadioState.ON
        return None
    except Exception:
        return None
