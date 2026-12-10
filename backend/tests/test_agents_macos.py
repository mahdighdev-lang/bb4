"""The agents on a Mac (bb4/agents): Codex inside Codex.app, tools in Homebrew's folders, no
Windows-only process flags, Antigravity's app in /Applications, and the chat's own folder."""

import os
import stat
import subprocess
from pathlib import Path

import pytest

from bb4 import platforms
from bb4.agents import chat
from bb4.agents.readers import AgentPaths, read_antigravity
from bb4.api import agents as agents_api
from bb4.files import policy


def _tool(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\necho hi\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


@pytest.fixture
def mac(monkeypatch):
    monkeypatch.setattr(platforms.sys, "platform", "darwin")
    chat._found.clear()
    yield
    chat._found.clear()


@pytest.mark.skipif(os.name == "nt", reason="executable bits are POSIX")
def test_codex_inside_the_app_bundle(tmp_path):
    app = tmp_path / "Codex.app"
    assert chat.codex_in_app(app) is None
    tool = _tool(app / "Contents" / "Resources" / "codex")
    assert chat.codex_in_app(app) == str(tool)


@pytest.mark.skipif(os.name == "nt", reason="executable bits are POSIX")
def test_codex_a_little_deeper_in_the_bundle_and_never_a_plain_file(tmp_path):
    app = tmp_path / "Codex.app"
    (app / "Contents" / "Resources").mkdir(parents=True)
    (app / "Contents" / "Resources" / "codex").write_text("not runnable")
    assert chat.codex_in_app(app) is None
    deeper = _tool(app / "Contents" / "Resources" / "native" / "arm64" / "codex")
    assert chat.codex_in_app(app) == str(deeper)


@pytest.mark.skipif(os.name == "nt", reason="executable bits are POSIX")
def test_claude_found_in_the_macs_tool_folders_without_path(mac, tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin:/bin")  # what a login item gets
    monkeypatch.setattr(chat.shutil, "which", lambda name: None)
    claude = _tool(tmp_path / ".local" / "bin" / "claude")
    assert chat.find_tool("claude", home=tmp_path) == str(claude)


def test_tool_env_adds_homebrew_on_a_mac(mac):
    env = chat.tool_env({"PATH": "/usr/bin:/bin"})
    parts = env["PATH"].split(os.pathsep)
    assert parts[:2] == ["/usr/bin", "/bin"] and "/opt/homebrew/bin" in parts and "/usr/local/bin" in parts


def test_agent_chat_runs_without_windows_flags(mac, tmp_path, monkeypatch):
    seen = {}

    def fake_run(args, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(args, 0, b'{"result": "hi", "session_id": "abc12345"}', b"")

    monkeypatch.setattr(chat.subprocess, "run", fake_run)
    code, out, _ = chat.run(["claude", "-p"], "hello", tmp_path, 5)
    assert code == 0 and "creationflags" not in seen and seen["cwd"] == tmp_path
    assert chat.parse_claude(code, out, "").text == "hi"


def test_codex_note_names_no_exe_on_a_mac(mac):
    assert ".exe" not in chat.availability("codex", "/Applications/Codex.app/Contents/Resources/codex")["note"]


def test_antigravity_app_in_applications(tmp_path):
    apps = tmp_path / "Applications"
    paths = AgentPaths(home=tmp_path / "home", applications=(apps,))
    assert read_antigravity(paths)["installed"] is False  # honest: not on this computer
    (apps / "Antigravity.app" / "Contents").mkdir(parents=True)
    assert read_antigravity(paths)["installed"] is True


def test_default_paths_on_a_mac(mac):
    p = AgentPaths.default()
    assert p.programs is None and Path("/Applications") in p.applications


def test_agent_chat_folder_is_outside_the_repository(mac):
    folder = agents_api._workdir()
    assert folder == Path.home() / "Library" / "Application Support" / "BB4" / "agent-chat"


def test_mac_system_folders_cannot_be_granted(mac):
    roots = policy.forbidden_roots()
    assert Path("/System") in roots and Path.home() / "Library" in roots
    assert Path("/private") not in roots  # temporary folders live in /private/var
