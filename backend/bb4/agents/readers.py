"""Reading each agent's own local files (see bb4/agents/__init__.py for what each one keeps).
Every reader is forgiving: a missing, half-written or unexpected file gives "unknown", never an
error, because these formats belong to other apps and can change with any update."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

AGENTS = {"claude": "Claude", "codex": "ChatGPT · Codex", "antigravity": "Antigravity"}

TAIL_BYTES = 768 * 1024   # how much of a conversation's end is read (the current task is there)
RECENT_S = 20 * 60        # a "working" file untouched this long is a task that was left, not one running
LIMIT_SEEN_S = 5 * 3600   # a limit error this recent still counts (Claude's limits reset every 5 h)
MAX_STEPS = 40


def _process_alive(pid: int) -> bool:
    """Is this process still running? (Windows: OpenProcess; never os.kill, which ends it there.)"""
    if pid <= 0:
        return False
    if os.name != "nt":
        try:
            os.kill(pid, 0)
        except PermissionError:
            return True
        except OSError:
            return False
        return True
    import ctypes

    kernel32 = ctypes.windll.kernel32
    handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return False
    try:
        code = ctypes.c_ulong()
        ok = kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
        return bool(ok) and code.value == 259  # STILL_ACTIVE
    finally:
        kernel32.CloseHandle(handle)


@dataclass
class AgentPaths:
    home: Path
    programs: Path | None = None               # %LOCALAPPDATA%\Programs, where apps install
    alive: Callable[[int], bool] = _process_alive
    now: Callable[[], float] = field(default=lambda: datetime.now().timestamp())
    applications: tuple[Path, ...] = ()        # macOS: /Applications and ~/Applications

    @classmethod
    def default(cls) -> AgentPaths:
        from bb4 import platforms

        home = Path.home()
        if platforms.is_macos():
            return cls(home=home, applications=(Path("/Applications"), home / "Applications"))
        local = os.environ.get("LOCALAPPDATA")
        return cls(home=home, programs=Path(local) / "Programs" if local else None)


# ---------- small helpers ----------

def _ms(value) -> int | None:
    """An ISO time or seconds/ms number as ms since 1970."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return int(value if value > 1e11 else value * 1000)
    try:
        return int(datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def _tail_lines(path: Path, size: int = TAIL_BYTES) -> list[dict]:
    """The JSON lines at the end of a file (the first, maybe cut, line is dropped)."""
    try:
        with path.open("rb") as f:
            f.seek(0, os.SEEK_END)
            end = f.tell()
            f.seek(max(0, end - size))
            raw = f.read()
    except OSError:
        return []
    lines = raw.split(b"\n")
    if end > size:
        lines = lines[1:]
    out = []
    for line in lines:
        try:
            item = json.loads(line)
        except ValueError:
            continue
        if isinstance(item, dict):
            out.append(item)
    return out


def _short(text: str, n: int = 60) -> str:
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


_TEST = re.compile(r"\b(pytest|vitest|jest|mocha|npm (run )?test|npx vitest|go test|cargo test|unittest|tsc\b)", re.I)


def _step(kind: str, text: str, at) -> dict:
    return {"kind": kind, "text": _short(text), "at": _ms(at)}


def _name(path) -> str:
    return re.split(r"[\\/]", str(path or "").rstrip("\\/"))[-1] or "a file"


def _program(command: str) -> str:
    """The program a shell command runs, for "Ran git" (a leading `cd somewhere &&` is skipped)."""
    for part in re.split(r"&&|;|\|\||\n", command):
        words = part.strip().split()
        while words and re.match(r"^\w+=", words[0]):  # NAME=value before the program
            words = words[1:]
        if words and words[0] not in ("cd", "Set-Location", "export"):
            return _name(words[0].strip("\"'&")).removesuffix(".exe") or "a command"
    return "a command"


def claude_step(tool: str, args: dict, at) -> dict:
    """One of Claude Code's tool calls in words: ("read", "Read look.ts")."""
    args = args if isinstance(args, dict) else {}
    file = _name(args.get("file_path") or args.get("notebook_path") or args.get("path"))
    if tool == "Read":
        return _step("read", f"Read {file}", at)
    if tool == "Grep":
        return _step("read", f"Searched for “{_short(args.get('pattern', ''), 30)}”", at)
    if tool in ("Glob", "LS"):
        return _step("read", "Looked for files", at)
    if tool in ("WebFetch", "WebSearch"):
        return _step("read", "Looked on the web", at)
    if tool in ("Edit", "MultiEdit", "NotebookEdit"):
        return _step("edit", f"Edited {file}", at)
    if tool == "Write":
        return _step("edit", f"Wrote {file}", at)
    if tool in ("Bash", "PowerShell"):
        command = str(args.get("command", ""))
        if _TEST.search(command):
            return _step("test", "Ran the tests", at)
        return _step("run", args.get("description") or f"Ran {_program(command)}", at)
    if tool in ("Agent", "Task"):
        return _step("think", "Asked a helper", at)
    if tool.startswith("mcp__"):
        tool = tool.split("__")[-1]
    return _step("other", f"Used {tool}", at)


def _limit(readable: bool, note: str = "", windows=None, as_of=None) -> dict:
    return {"readable": readable, "windows": windows or [], "as_of": as_of, "limited": False,
            "resets_at": None, "note": note}


# ---------- Claude Code ----------

def _is_prompt(entry: dict) -> str | None:
    """The text of a prompt you typed (not a tool's answer or a note Claude Code adds itself)."""
    if entry.get("type") != "user" or entry.get("isMeta") or entry.get("isSidechain"):
        return None
    content = (entry.get("message") or {}).get("content")
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in content):
            return None
        text = " ".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    else:
        return None
    text = text.strip()
    if not text or text.startswith("<"):  # <command-name>, <system-reminder>...: not typed by you
        return None
    return text


def claude_task(entries: list[dict]) -> dict:
    """The task in a Claude Code conversation: your last prompt, and the tools used since."""
    prompt, started, steps = None, None, []
    for entry in entries:
        text = _is_prompt(entry)
        if text is not None:
            prompt, started, steps = text, entry.get("timestamp"), []
            continue
        if entry.get("type") != "assistant" or entry.get("isSidechain"):
            continue
        for block in (entry.get("message") or {}).get("content") or []:
            if isinstance(block, dict) and block.get("type") == "tool_use":
                steps.append(claude_step(str(block.get("name", "")), block.get("input"), entry.get("timestamp")))
    return {"prompt": prompt, "started_at": _ms(started), "steps": steps[-MAX_STEPS:]}


def claude_limit_error(entries: list[dict]) -> dict | None:
    """The last answer, if it was Claude saying you hit your usage limit."""
    for entry in reversed(entries):
        if entry.get("type") != "assistant":
            continue
        if not entry.get("isApiErrorMessage"):
            return None
        content = (entry.get("message") or {}).get("content") or []
        text = " ".join(b.get("text", "") for b in content if isinstance(b, dict))
        if entry.get("error") == "rate_limit" or re.search(r"\blimit\b", text, re.I) and re.search(r"reset|reached|hit", text, re.I):
            return {"text": _short(text, 90), "at": _ms(entry.get("timestamp"))}
        return None
    return None


def _project(cwd) -> str:
    return _name(cwd) if cwd else ""


def read_claude(p: AgentPaths) -> dict:
    base = p.home / ".claude"
    agent = {"id": "claude", "name": AGENTS["claude"], "installed": base.is_dir(), "state": "off",
             "task": None, "open_sessions": 0,
             "limit": _limit(False, "Claude Code shares its usage only with a status-line command, so it can't be read here.")}
    if not agent["installed"]:
        return agent
    live = []
    for f in (base / "sessions").glob("*.json"):
        try:
            s = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(s, dict) and isinstance(s.get("pid"), int) and p.alive(s["pid"]):
            live.append(s)
    agent["open_sessions"] = len(live)
    agent["state"] = "idle" if live else "off"

    def status(s):
        st = str(s.get("status", "")).lower()
        return "waiting" if ("wait" in st or "permission" in st) else "working" if st == "busy" else "idle"

    busy = [s for s in live if status(s) != "idle"]
    if busy:
        s = max(busy, key=lambda s: s.get("statusUpdatedAt") or 0)
        found = next((base / "projects").glob(f"*/{s.get('sessionId', '?')}.jsonl"), None) if s.get("sessionId") else None
        task = claude_task(_tail_lines(found)) if found else {"prompt": None, "started_at": None, "steps": []}
        agent["state"] = status(s)
        agent["task"] = {
            "title": _short(task["prompt"] or s.get("name") or "A task", 80),
            "name": s.get("name") or "",
            "project": _project(s.get("cwd")),
            "started_at": task["started_at"] or _ms(s.get("statusUpdatedAt")),
            "steps": task["steps"],
        }

    # a limit error in a conversation from the last few hours
    now = p.now()
    try:
        recent = sorted(((f.stat().st_mtime, f) for f in (base / "projects").glob("*/*.jsonl")), reverse=True)[:6]
    except OSError:
        recent = []
    for mtime, f in recent:
        if now - mtime > LIMIT_SEEN_S:
            break
        hit = claude_limit_error(_tail_lines(f, 64 * 1024))
        if hit:
            agent["limit"].update(limited=True, note=hit["text"], as_of=hit["at"])
            break
    return agent


# ---------- Codex ----------

def _window_label(minutes) -> str:
    if not isinstance(minutes, (int, float)) or minutes <= 0:
        return "Limit"
    if minutes < 1440:
        return f"{round(minutes / 60)} hours"
    if round(minutes / 1440) == 7:
        return "Week"
    return f"{round(minutes / 1440)} days"


def codex_limits(rate: dict, at) -> dict:
    windows = []
    for key in ("primary", "secondary"):
        w = rate.get(key)
        if isinstance(w, dict) and isinstance(w.get("used_percent"), (int, float)):
            windows.append({"label": _window_label(w.get("window_minutes")), "used": float(w["used_percent"]),
                            "resets_at": _ms(w.get("resets_at"))})
    limit = _limit(True, "", windows, _ms(at))
    plan = rate.get("plan_type")
    if plan:
        limit["note"] = f"{str(plan).capitalize()} plan"
    return limit


def codex_task(entries: list[dict]) -> dict:
    """The last task in a Codex conversation: whether it is still going, your prompt, its tools."""
    running, started, prompt, steps, rate = False, None, None, [], None
    for e in entries:
        payload = e.get("payload") if isinstance(e.get("payload"), dict) else {}
        kind = payload.get("type")
        if e.get("type") == "event_msg" and kind == "task_started":
            running, started, prompt, steps = True, e.get("timestamp"), None, []
        elif e.get("type") == "event_msg" and kind in ("task_complete", "turn_aborted"):
            running = False
        elif e.get("type") == "event_msg" and kind == "token_count" and isinstance(payload.get("rate_limits"), dict):
            rate = (payload["rate_limits"], e.get("timestamp"))
        elif e.get("type") == "response_item" and kind == "message" and payload.get("role") == "user" and running:
            text = " ".join(b.get("text", "") for b in payload.get("content") or [] if isinstance(b, dict))
            if text.strip() and not text.strip().startswith("<"):
                prompt = text
        elif e.get("type") == "response_item" and kind in ("custom_tool_call", "function_call", "local_shell_call"):
            code = str(payload.get("input") or payload.get("arguments") or "")
            text = "Ran the tests" if _TEST.search(code) else "Ran a command" if kind != "custom_tool_call" or payload.get("name") == "exec" else f"Used {payload.get('name')}"
            if "apply_patch" in code or payload.get("name") == "apply_patch":
                steps.append(_step("edit", "Changed files", e.get("timestamp")))
            else:
                steps.append(_step("test" if text == "Ran the tests" else "run", text, e.get("timestamp")))
    return {"running": running, "started_at": _ms(started), "prompt": prompt, "steps": steps[-MAX_STEPS:], "rate": rate}


def read_codex(p: AgentPaths) -> dict:
    base = p.home / ".codex"
    agent = {"id": "codex", "name": AGENTS["codex"], "installed": base.is_dir(), "state": "off",
             "task": None, "open_sessions": 0,
             "limit": _limit(False, "No Codex conversation with usage numbers yet.")}
    if not agent["installed"]:
        return agent
    agent["state"] = "idle"
    try:
        files = sorted((base / "sessions").glob("*/*/*/rollout-*.jsonl"), key=lambda f: f.name, reverse=True)[:6]
    except OSError:
        files = []
    names = {}
    try:
        for line in (base / "session_index.jsonl").read_text(encoding="utf-8").splitlines():
            try:
                item = json.loads(line)
                names[item.get("id")] = item.get("thread_name") or ""
            except ValueError:
                continue
    except OSError:
        pass
    for i, f in enumerate(files):
        task = codex_task(_tail_lines(f))
        if i == 0:
            try:
                fresh = p.now() - f.stat().st_mtime < RECENT_S
            except OSError:
                fresh = False
            if task["running"] and fresh:
                thread = f.stem[-36:]
                agent["state"] = "working"
                agent["task"] = {"title": _short(task["prompt"] or names.get(thread) or "A task", 80),
                                 "name": names.get(thread, ""), "project": "", "started_at": task["started_at"],
                                 "steps": task["steps"]}
        if task["rate"]:
            agent["limit"] = codex_limits(*task["rate"])
            break
    now_ms = p.now() * 1000
    for w in agent["limit"]["windows"]:
        if w["used"] >= 100 and (w["resets_at"] is None or w["resets_at"] > now_ms):
            agent["limit"].update(limited=True, resets_at=w["resets_at"])
    return agent


# ---------- Antigravity ----------

def _antigravity_rows(db: Path) -> list[sqlite3.Row]:
    for uri in (f"file:{db.as_posix()}?mode=ro", f"file:{db.as_posix()}?immutable=1"):
        try:
            conn = sqlite3.connect(uri, uri=True, timeout=1)
        except sqlite3.Error:
            continue
        try:
            conn.row_factory = sqlite3.Row
            return conn.execute(
                "SELECT * FROM conversation_summaries ORDER BY last_modified_time DESC LIMIT 1").fetchall()
        except sqlite3.Error:
            continue
        finally:
            conn.close()
    return []


def read_antigravity(p: AgentPaths) -> dict:
    # Its data folder is under your home on every system (on a Mac it is assumed to be the same
    # ~/.gemini/antigravity: not checked on a Mac yet; if it isn't there, it shows "not on this
    # computer" rather than guessing). The app: Windows %LOCALAPPDATA%\Programs, macOS /Applications.
    base = p.home / ".gemini" / "antigravity"
    apps = [p.programs / "antigravity" / "Antigravity.exe"] if p.programs else []
    apps += [folder / "Antigravity.app" for folder in p.applications]
    agent = {"id": "antigravity", "name": AGENTS["antigravity"],
             "installed": base.is_dir() or any(a.exists() for a in apps), "state": "off", "task": None,
             "open_sessions": 0,
             "limit": _limit(False, "Antigravity keeps no usage numbers on this PC. Mark it as limited when it says so.")}
    if not agent["installed"]:
        return agent
    agent["state"] = "idle"
    db = base / "conversation_summaries.db"
    rows = _antigravity_rows(db) if db.is_file() else []
    if rows:
        row = dict(rows[0])
        changed = _ms(row.get("last_modified_time"))
        status = str(row.get("status") or "").upper()
        busy = "RUNNING" in status or (bool(row.get("not_fully_idle")) and "IDLE" not in status)
        if busy and changed and p.now() * 1000 - changed < RECENT_S * 1000:
            agent["state"] = "working"
            agent["task"] = {"title": _short(row.get("title") or "A task", 80), "name": row.get("title") or "",
                             "project": "", "started_at": _ms(row.get("last_user_input_time")) or changed,
                             "steps": [], "step_count": row.get("step_count")}
    return agent


# ---------- all of them ----------

READERS = {"claude": read_claude, "codex": read_codex, "antigravity": read_antigravity}


def read_all(p: AgentPaths, order: list[str], marked: dict[str, int]) -> dict:
    """Every agent, in your order, with which one BB4 would use now: the first that is installed
    and not at its limit (one you marked as limited counts until the time you gave)."""
    now_ms = int(p.now() * 1000)
    agents = []
    for agent_id in order:
        try:
            agent = READERS[agent_id](p)
        except Exception:  # another app's files: never let them break the island
            agent = {"id": agent_id, "name": AGENTS[agent_id], "installed": False, "state": "unknown",
                     "task": None, "open_sessions": 0, "limit": _limit(False, "Couldn't read its files.")}
        until = marked.get(agent_id)
        agent["marked_until"] = until if until and until > now_ms else None
        if agent["marked_until"]:
            agent["limit"]["limited"] = True
            agent["limit"]["resets_at"] = agent["limit"]["resets_at"] or until
        agents.append(agent)
    usable = [a for a in agents if a["installed"] and not a["limit"]["limited"]]
    return {
        "agents": agents,
        "order": order,
        "preferred": order[0],
        "active": usable[0]["id"] if usable else None,
        "working": next((a["id"] for a in agents if a["state"] in ("working", "waiting")), None),
    }
