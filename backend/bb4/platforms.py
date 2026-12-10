"""Which operating system BB4 runs on, and the few things that differ by it. Windows stays the
main target; macOS has its own versions of the parts that ask the system something (media,
Wi-Fi, the phone Tray's address...). Everything else in BB4 is the same on both."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def system(platform: str | None = None) -> str:
    """"windows", "macos" or "linux" (anything else counts as linux)."""
    p = platform or sys.platform
    if p == "win32":
        return "windows"
    if p == "darwin":
        return "macos"
    return "linux"


def is_windows() -> bool:
    return system() == "windows"


def is_macos() -> bool:
    return system() == "macos"


def quiet() -> dict:
    """Extra subprocess arguments so a command opens no console window. Only Windows has (and
    needs) creation flags; elsewhere there is nothing to add, so callers can always use
    `subprocess.run(..., **quiet())`."""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    return {"creationflags": flags} if flags and is_windows() else {}


def app_data_dir(home: Path | None = None, platform: str | None = None, env: dict | None = None) -> Path | None:
    """Where an app keeps its own files on this system (not the repository):
    Windows %LOCALAPPDATA%, macOS ~/Library/Application Support, Linux $XDG_DATA_HOME or
    ~/.local/share. None if Windows doesn't say."""
    env = os.environ if env is None else env
    home = home or Path.home()
    kind = system(platform)
    if kind == "windows":
        local = env.get("LOCALAPPDATA")
        return Path(local) if local else None
    if kind == "macos":
        return home / "Library" / "Application Support"
    xdg = env.get("XDG_DATA_HOME")
    return Path(xdg) if xdg else home / ".local" / "share"


# Folders where a Mac keeps tools installed outside the minimal PATH a login item or an .app
# gets (/usr/bin:/bin:/usr/sbin:/sbin): Homebrew on Apple silicon and Intel, user installs.
def extra_tool_dirs(home: Path | None = None) -> list[Path]:
    if not is_macos():
        return []
    home = home or Path.home()
    return [home / ".local" / "bin", Path("/opt/homebrew/bin"), Path("/usr/local/bin"),
            home / ".npm-global" / "bin", home / ".claude" / "local"]
