"""Chatting with an agent from the island, through the command-line tool that agent's app already
installed and signed in (so BB4 needs no API keys):

- Claude: `claude -p --output-format json`, continued with `--resume <session id>`. The Claude
  desktop app signs in on its own; the command-line tool needs `claude` → `/login` once.
- Codex: `codex exec --json`, continued with `codex exec resume <thread id>`. The Codex app brings
  its own codex.exe (Windows) or codex inside Codex.app (macOS); one on your PATH is used first.
- Antigravity: its `agentapi` only works from inside the running app (it needs the app's
  language-server address), so it can't be asked from here.

Your message goes to that company, like typing it into their app; the island says so. The tools
run in an empty folder of BB4's own, read-only (Codex's sandbox; Claude without its editing and
shell tools), so a chat can't change your files.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from bb4 import platforms

TIMEOUT_S = 240
CLAUDE_BLOCKED = "Bash,PowerShell,Edit,Write,MultiEdit,NotebookEdit"
_LIMIT = re.compile(r"(usage|rate)[ _-]?limit|hit your limit|limit (reached|exceeded)|quota|too many requests", re.I)
_LOGIN = re.compile(r"not logged in|please run /login|log ?in|sign ?in|authenticat|unauthori[sz]ed", re.I)


class AgentChatError(Exception):
    """A turn that didn't work. `kind`: "limit" (at its usage limit), "login", "missing", "failed"."""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind


@dataclass
class Reply:
    text: str
    session: str | None  # pass back to continue the same conversation


# (args, stdin, cwd, timeout) -> (exit code, stdout, stderr)
Runner = Callable[[list[str], str, Path, int], tuple[int, str, str]]


def tool_env(env: dict | None = None) -> dict:
    """The environment for an agent's tool: on a Mac, Homebrew's and your own tool folders are added
    to PATH, since BB4 started at login gets only the system's (and `claude` may need `node`)."""
    env = dict(os.environ if env is None else env)
    extra = [str(d) for d in platforms.extra_tool_dirs()]
    if extra:
        have = env.get("PATH", "").split(os.pathsep)
        env["PATH"] = os.pathsep.join([*have, *[d for d in extra if d not in have]])
    return env


def run(args: list[str], stdin: str, cwd: Path, timeout: int) -> tuple[int, str, str]:
    try:
        p = subprocess.run(args, input=stdin.encode("utf-8"), capture_output=True, cwd=cwd,
                           timeout=timeout, env=tool_env(), **platforms.quiet())
    except subprocess.TimeoutExpired as exc:
        raise AgentChatError("failed", "It took too long to answer.") from exc
    except OSError as exc:
        raise AgentChatError("missing", f"Couldn't start it ({exc.strerror or exc}).") from exc
    return p.returncode, p.stdout.decode("utf-8", "replace"), p.stderr.decode("utf-8", "replace")


def _codex_from_store() -> str | None:
    """codex.exe inside the Codex app from the Microsoft Store (its folder name has the version)."""
    if not platforms.is_windows():
        return None
    try:
        out = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", "(Get-AppxPackage -Name OpenAI.Codex).InstallLocation"],
            capture_output=True, timeout=15, **platforms.quiet(),
        ).stdout.decode("utf-8", "replace").strip().splitlines()
    except (OSError, subprocess.TimeoutExpired):
        return None
    for line in out:
        exe = Path(line.strip()) / "app" / "resources" / "codex.exe"
        if line.strip() and exe.is_file():
            return str(exe)
    return None


# Where Codex.app may keep its command-line tool (not checked on a Mac yet: the first one that
# exists and can run is used; codex_in_app() also looks a little deeper).
_CODEX_IN_APP = ("Contents/Resources/codex", "Contents/Resources/bin/codex",
                 "Contents/Resources/app/resources/codex", "Contents/MacOS/codex")


def _runnable(path: Path) -> bool:
    return path.is_file() and os.access(path, os.X_OK)


def codex_in_app(app: Path) -> str | None:
    """The `codex` tool inside a Codex.app, or None."""
    for rel in _CODEX_IN_APP:
        if _runnable(app / rel):
            return str(app / rel)
    resources = app / "Contents" / "Resources"
    if resources.is_dir():
        for found in sorted(resources.glob("**/codex")):
            if len(found.relative_to(resources).parts) <= 4 and _runnable(found):
                return str(found)
    return None


def _codex_from_mac_app(home: Path) -> str | None:
    if not platforms.is_macos():
        return None
    for folder in (Path("/Applications"), home / "Applications"):
        found = codex_in_app(folder / "Codex.app")
        if found:
            return found
    return None


def _which(name: str, home: Path) -> str | None:
    """`name` on PATH, else in the Mac's usual tool folders (a login item's PATH has none)."""
    found = shutil.which(name)
    if found:
        return found
    for folder in platforms.extra_tool_dirs(home):
        if _runnable(folder / name):
            return str(folder / name)
    return None


_found: dict[str, str | None] = {}


def find_tool(agent: str, home: Path | None = None) -> str | None:
    """Where the agent's command-line tool is, or None. Looked up once."""
    if agent in _found:
        return _found[agent]
    home = home or Path.home()
    path = None
    if agent == "claude":
        path = _which("claude", home)
        for guess in (home / ".local" / "bin" / "claude.exe", home / ".local" / "bin" / "claude"):
            if not path and guess.is_file():
                path = str(guess)
    elif agent == "codex":
        path = _which("codex", home) or _codex_from_store() or _codex_from_mac_app(home)
    _found[agent] = path
    return path


def availability(agent: str, tool: str | None) -> dict:
    if agent == "antigravity":
        return {"available": False, "note": "Antigravity can only be asked inside its own app; it has no way in from outside."}
    if not tool:
        return {"available": False, "note": "Its command-line tool isn't on this computer."}
    if agent == "claude":
        return {"available": True, "note": "Uses Claude Code on this PC (sign in once: run claude, then /login)."}
    if platforms.is_windows():
        return {"available": True, "note": "Uses the Codex app's own codex.exe."}
    return {"available": True, "note": "Uses Codex's own command-line tool on this computer."}


def _problem(text: str, fallback: str) -> AgentChatError:
    text = (text or "").strip()
    if _LIMIT.search(text):
        return AgentChatError("limit", _first_line(text) or "It's at its usage limit.")
    if _LOGIN.search(text):
        return AgentChatError("login", "It needs you to sign in once: open a terminal, run claude, then type /login."
                              if "/login" in text else _first_line(text) or "It needs you to sign in.")
    return AgentChatError("failed", _first_line(text) or fallback)


def _first_line(text: str) -> str:
    line = next((l.strip() for l in text.splitlines() if l.strip()), "")
    return line if len(line) <= 160 else line[:159] + "…"


def parse_claude(code: int, out: str, err: str) -> Reply:
    data = None
    for line in reversed(out.strip().splitlines()):
        try:
            data = json.loads(line)
            break
        except ValueError:
            continue
    if not isinstance(data, dict):
        raise _problem(err or out, "Claude didn't answer.")
    text = str(data.get("result") or "").strip()
    if data.get("is_error") or code != 0:
        raise _problem(text or err, "Claude couldn't answer.")
    if not text:
        raise AgentChatError("failed", "Claude gave an empty answer.")
    return Reply(text, data.get("session_id"))


def parse_codex(code: int, out: str, err: str) -> Reply:
    thread, texts, problem = None, [], None
    for line in out.splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if not isinstance(e, dict):
            continue
        kind = e.get("type")
        if kind == "thread.started":
            thread = e.get("thread_id")
        elif kind == "item.completed" and isinstance(e.get("item"), dict) and e["item"].get("type") == "agent_message":
            texts.append(str(e["item"].get("text") or ""))
        elif kind == "error":
            problem = str(e.get("message") or "")
        elif kind == "turn.failed":
            problem = str((e.get("error") or {}).get("message") or problem or "")
    if problem or (code != 0 and not texts):
        raise _problem(problem or err, "Codex couldn't answer.")
    text = "\n\n".join(t for t in texts if t.strip()).strip()
    if not text:
        raise AgentChatError("failed", "Codex gave an empty answer.")
    return Reply(text, thread)


def ask(agent: str, message: str, session: str | None, *, workdir: Path, tool: str | None = None,
        runner: Runner = run, home: Path | None = None, codex=None) -> Reply:
    """One turn with the agent; `session` continues an earlier conversation. `codex`: a running
    Codex (bb4/agents/codex_server.py) to ask instead of starting one; if it fails for a reason
    other than a limit or the sign-in, the one-shot way is tried."""
    if agent == "antigravity":
        raise AgentChatError("missing", availability(agent, None)["note"])
    tool = tool or find_tool(agent, home)
    if not tool:
        raise AgentChatError("missing", availability(agent, None)["note"])
    workdir.mkdir(parents=True, exist_ok=True)
    if agent == "claude":
        args = [tool, "-p", "--output-format", "json", "--disallowedTools", CLAUDE_BLOCKED]
        if session:
            args += ["--resume", session]
        return parse_claude(*runner(args, message, workdir, TIMEOUT_S))
    if agent == "codex" and codex is not None:
        try:
            return codex.ask(message, session)
        except AgentChatError as exc:
            if exc.kind in ("limit", "login"):
                raise
    if agent == "codex":
        # --ignore-user-config: the Codex app's plugins and helper servers aren't loaded for a chat
        # (they made each answer ~15 s slower), and a chat needs little reasoning.
        args = [tool, "exec", "--json", "--skip-git-repo-check", "--ignore-user-config",
                "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-c", 'model_reasoning_effort="low"']
        args += ["resume", session, "-"] if session else ["-"]
        return parse_codex(*runner(args, message, workdir, TIMEOUT_S))
    raise AgentChatError("missing", "Unknown agent.")
