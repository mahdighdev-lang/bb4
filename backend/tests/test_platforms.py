"""bb4.platforms: which system, and where an app keeps its own files there."""

from pathlib import Path

from bb4 import platforms


def test_system_names():
    assert platforms.system("win32") == "windows"
    assert platforms.system("darwin") == "macos"
    assert platforms.system("linux") == "linux"
    assert platforms.system("freebsd14") == "linux"


def test_app_data_dir_per_system():
    home = Path("/Users/ana")
    assert platforms.app_data_dir(home, "darwin", {}) == home / "Library" / "Application Support"
    assert platforms.app_data_dir(home, "win32", {"LOCALAPPDATA": r"C:\Users\ana\AppData\Local"}) == Path(
        r"C:\Users\ana\AppData\Local")
    assert platforms.app_data_dir(home, "win32", {}) is None
    assert platforms.app_data_dir(home, "linux", {}) == home / ".local" / "share"
    assert platforms.app_data_dir(home, "linux", {"XDG_DATA_HOME": "/data"}) == Path("/data")


def test_quiet_adds_creation_flags_only_on_windows(monkeypatch):
    monkeypatch.setattr(platforms.sys, "platform", "darwin")
    assert platforms.quiet() == {}  # POSIX subprocess refuses non-zero creationflags
    monkeypatch.setattr(platforms.sys, "platform", "linux")
    assert platforms.quiet() == {}


def test_extra_tool_dirs_only_on_a_mac(monkeypatch):
    monkeypatch.setattr(platforms.sys, "platform", "darwin")
    dirs = platforms.extra_tool_dirs(Path("/Users/ana"))
    assert Path("/opt/homebrew/bin") in dirs and Path("/Users/ana/.local/bin") in dirs
    monkeypatch.setattr(platforms.sys, "platform", "win32")
    assert platforms.extra_tool_dirs(Path("/Users/ana")) == []
