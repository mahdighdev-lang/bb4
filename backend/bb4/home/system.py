"""Wi-Fi and Bluetooth for the island's Home page, as Windows reports them. Read-only."""

import re
import subprocess
from dataclasses import dataclass


@dataclass(frozen=True)
class Wifi:
    connected: bool
    name: str | None      # the network's name (SSID)
    signal: int | None    # 0-100 %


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


def wifi() -> Wifi | None:
    """None where there is no Wi-Fi adapter (or not Windows)."""
    try:
        out = subprocess.run(["netsh", "wlan", "show", "interfaces"], capture_output=True, text=True,
                             timeout=5, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0 or "State" not in out.stdout:
        return None
    return parse_netsh(out.stdout)


async def bluetooth_on() -> bool | None:
    """Whether the Bluetooth radio is on; None where it can't be told."""
    try:
        from winrt.windows.devices.radios import Radio, RadioKind, RadioState

        radios = await Radio.get_radios_async()
        for r in radios:
            if r.kind == RadioKind.BLUETOOTH:
                return r.state == RadioState.ON
        return None
    except Exception:
        return None
