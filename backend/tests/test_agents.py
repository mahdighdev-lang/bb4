"""The island's Agents tab (bb4.agents): Claude Code, Codex and Antigravity read from fake copies of
their local files in a temporary home folder; nothing real is read or changed."""

import json
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from bb4.agents import AgentPaths, read_all
from bb4.agents.readers import claude_limit_error, claude_step, claude_task, codex_task, read_antigravity, read_claude, read_codex
from bb4.main import create_app

NOW = 1_793_780_000.0  # seconds
ORDER = ["claude", "codex", "antigravity"]


def paths(home: Path, alive=lambda pid: pid == 42) -> AgentPaths:
    return AgentPaths(home=home, programs=None, alive=alive, now=lambda: NOW)


def jsonl(path: Path, items: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(i) for i in items) + "\n", encoding="utf-8")


def prompt(text, at="2026-11-04T08:00:00Z"):
    return {"type": "user", "timestamp": at, "message": {"role": "user", "content": text}}


def tool(name, args, at="2026-11-04T08:01:00Z"):
    return {"type": "assistant", "timestamp": at,
            "message": {"content": [{"type": "text", "text": "ok"}, {"type": "tool_use", "name": name, "input": args}]}}


def tool_result():
    return {"type": "user", "message": {"content": [{"type": "tool_result", "content": "done"}]}}


def claude_home(tmp_path: Path, status="busy", pid=42, entries=None) -> Path:
    base = tmp_path / ".claude"
    (base / "sessions").mkdir(parents=True)
    (base / "sessions" / f"{pid}.json").write_text(json.dumps({
        "pid": pid, "sessionId": "s1", "cwd": "E:\\BB4", "name": "Island part 9", "status": status,
        "statusUpdatedAt": 1_793_779_000_000}), encoding="utf-8")
    jsonl(base / "projects" / "E--BB4" / "s1.jsonl", entries if entries is not None else [
        prompt("an older question"), tool("Read", {"file_path": "C:\\x\\old.ts"}),
        prompt("Build the agents tab"), tool("Read", {"file_path": "E:\\BB4\\island\\src\\look.ts"}),
        tool_result(), tool("Edit", {"file_path": "E:/BB4/island/src/bridge.ts"}),
        tool("Bash", {"command": "cd island && npx vitest run"}),
    ])
    return tmp_path


# ---------- Claude Code ----------

def test_claude_steps_in_words():
    assert claude_step("Read", {"file_path": "a/b/look.ts"}, None)["text"] == "Read look.ts"
    assert claude_step("Edit", {"file_path": "C:\\x\\bridge.ts"}, None) == {"kind": "edit", "text": "Edited bridge.ts", "at": None}
    assert claude_step("Bash", {"command": "cd backend && .venv/Scripts/pytest -q"}, None)["kind"] == "test"
    assert claude_step("Bash", {"command": "cd /e/BB4 && git status"}, None)["text"] == "Ran git"
    assert claude_step("Bash", {"command": 'SP="C:/x/scratchpad"; mkdir -p "$SP"'}, None)["text"] == "Ran mkdir"
    assert claude_step("Bash", {"command": "ls", "description": "List files"}, None)["text"] == "List files"
    assert claude_step("mcp__ccd_turn__wrap_up", {}, None)["text"] == "Used wrap_up"
    assert claude_step("Grep", {"pattern": "shapeFor"}, None)["text"] == "Searched for “shapeFor”"


def test_claude_task_is_the_last_prompt_and_its_tools():
    task = claude_task([prompt("first"), tool("Read", {"file_path": "x.ts"}), prompt("second", "2026-11-04T09:00:00Z"),
                        tool_result(), tool("Write", {"file_path": "y.py"}),
                        prompt("<system-reminder>not typed</system-reminder>")])
    assert task["prompt"] == "second"
    assert [s["text"] for s in task["steps"]] == ["Wrote y.py"]
    assert task["started_at"] == 1_793_782_800_000


def test_claude_working_session(tmp_path):
    agent = read_claude(paths(claude_home(tmp_path)))
    assert agent["state"] == "working" and agent["open_sessions"] == 1
    task = agent["task"]
    assert (task["title"], task["project"]) == ("Build the agents tab", "BB4")
    assert [(s["kind"], s["text"]) for s in task["steps"]] == [
        ("read", "Read look.ts"), ("edit", "Edited bridge.ts"), ("test", "Ran the tests")]
    assert agent["limit"]["readable"] is False


def test_claude_idle_or_closed(tmp_path):
    assert read_claude(paths(claude_home(tmp_path, status="idle")))["state"] == "idle"
    # the session's process has ended: its file is left over, nothing runs
    closed = read_claude(paths(tmp_path, alive=lambda pid: False))
    assert closed["state"] == "off" and closed["task"] is None


def test_claude_not_installed(tmp_path):
    assert read_claude(paths(tmp_path))["installed"] is False


def test_claude_limit_error_is_seen(tmp_path):
    hit = {"type": "assistant", "timestamp": "2026-11-04T08:05:00Z", "isApiErrorMessage": True, "error": "rate_limit",
           "message": {"content": [{"type": "text", "text": "You've hit your limit · resets 3pm"}]}}
    assert claude_limit_error([prompt("x"), hit])["text"].startswith("You've hit your limit")
    other = {**hit, "error": "server_error", "message": {"content": [{"type": "text", "text": "proxy refused"}]}}
    assert claude_limit_error([other]) is None
    assert claude_limit_error([hit, tool("Read", {})]) is None  # it answered again afterwards

    home = claude_home(tmp_path, entries=[prompt("go"), hit])
    f = home / ".claude" / "projects" / "E--BB4" / "s1.jsonl"
    import os
    os.utime(f, (NOW - 60, NOW - 60))
    agent = read_claude(paths(home))
    assert agent["limit"]["limited"] is True


def test_half_written_lines_are_skipped(tmp_path):
    home = claude_home(tmp_path)
    f = home / ".claude" / "projects" / "E--BB4" / "s1.jsonl"
    f.write_text(f.read_text(encoding="utf-8") + '{"type": "assist', encoding="utf-8")
    assert read_claude(paths(home))["state"] == "working"


# ---------- Codex ----------

RATE = {"limit_id": "codex", "primary": {"used_percent": 10.0, "window_minutes": 43200, "resets_at": 1_795_435_974},
        "secondary": {"used_percent": 100.0, "window_minutes": 300, "resets_at": 1_793_790_000}, "plan_type": "free"}


def codex_home(tmp_path: Path, done=False, mtime=NOW - 30) -> Path:
    f = tmp_path / ".codex" / "sessions" / "2026" / "11" / "04" / "rollout-2026-11-04T08-00-00-01a17f11-3755-70b1-a67a-7e1a8fa7f83f.jsonl"
    items = [
        {"type": "event_msg", "timestamp": "2026-11-04T08:00:00Z", "payload": {"type": "task_started"}},
        {"type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "fix the login"}]}},
        {"type": "response_item", "timestamp": "2026-11-04T08:00:05Z", "payload": {"type": "custom_tool_call", "name": "exec", "input": "ls"}},
        {"type": "response_item", "timestamp": "2026-11-04T08:00:09Z", "payload": {"type": "custom_tool_call", "name": "apply_patch", "input": "*** Begin Patch"}},
        {"type": "event_msg", "timestamp": "2026-11-04T08:00:10Z", "payload": {"type": "token_count", "rate_limits": RATE}},
    ]
    if done:
        items.append({"type": "event_msg", "payload": {"type": "task_complete"}})
    jsonl(f, items)
    import os
    os.utime(f, (mtime, mtime))
    (tmp_path / ".codex" / "session_index.jsonl").write_text(
        json.dumps({"id": "01a17f11-3755-70b1-a67a-7e1a8fa7f83f", "thread_name": "Login fix"}) + "\n", encoding="utf-8")
    return tmp_path


def test_codex_task_and_limits(tmp_path):
    agent = read_codex(paths(codex_home(tmp_path)))
    assert agent["state"] == "working"
    assert agent["task"]["title"] == "fix the login"
    assert [s["text"] for s in agent["task"]["steps"]] == ["Ran a command", "Changed files"]
    limit = agent["limit"]
    assert limit["readable"] and limit["note"] == "Free plan"
    assert [(w["label"], w["used"]) for w in limit["windows"]] == [("30 days", 10.0), ("5 hours", 100.0)]
    assert limit["limited"] is True and limit["resets_at"] == 1_793_790_000_000


def test_codex_done_or_left(tmp_path):
    assert read_codex(paths(codex_home(tmp_path, done=True)))["state"] == "idle"


def test_codex_left_running_long_ago_is_not_working(tmp_path):
    assert read_codex(paths(codex_home(tmp_path, mtime=NOW - 3 * 3600)))["state"] == "idle"


def test_codex_without_numbers(tmp_path):
    (tmp_path / ".codex").mkdir()
    agent = read_codex(paths(tmp_path))
    assert agent["installed"] and not agent["limit"]["readable"]


def test_codex_task_ignores_aborted():
    task = codex_task([{"type": "event_msg", "payload": {"type": "task_started"}},
                       {"type": "event_msg", "payload": {"type": "turn_aborted"}}])
    assert task["running"] is False


# ---------- Antigravity ----------

def antigravity_home(tmp_path: Path, status="CASCADE_RUN_STATUS_RUNNING", changed="2026-11-04 08:10:00+00:00") -> Path:
    base = tmp_path / ".gemini" / "antigravity"
    base.mkdir(parents=True)
    conn = sqlite3.connect(base / "conversation_summaries.db")
    conn.execute("CREATE TABLE conversation_summaries (conversation_id text, title text, step_count integer, "
                 "last_modified_time datetime, status text, not_fully_idle integer, last_user_input_time datetime)")
    conn.execute("INSERT INTO conversation_summaries VALUES ('c1', 'Old one', 3, '2026-10-01 10:00:00+00:00', 'CASCADE_RUN_STATUS_IDLE', 0, NULL)")
    conn.execute("INSERT INTO conversation_summaries VALUES ('c2', 'Crash diagnostics', 12, ?, ?, 1, '2026-11-04 08:00:00+00:00')", (changed, status))
    conn.commit()
    conn.close()
    return tmp_path


def test_antigravity_working(tmp_path):
    agent = read_antigravity(paths(antigravity_home(tmp_path)))
    assert agent["state"] == "working"
    assert agent["task"]["title"] == "Crash diagnostics" and agent["task"]["step_count"] == 12
    assert agent["limit"]["readable"] is False


def test_antigravity_idle(tmp_path):
    assert read_antigravity(paths(antigravity_home(tmp_path, status="CASCADE_RUN_STATUS_IDLE")))["state"] == "idle"
    assert read_antigravity(paths(tmp_path / "nobody"))["installed"] is False


# ---------- together: order and fallback ----------

def test_fallback_skips_limited_and_missing(tmp_path):
    home = codex_home(claude_home(tmp_path))  # Codex is at its 5-hour limit, Antigravity not installed
    all_ = read_all(paths(home), ORDER, {})
    assert all_["active"] == "claude" and all_["working"] == "claude"
    marked = read_all(paths(home), ORDER, {"claude": int(NOW * 1000) + 60_000})
    assert marked["agents"][0]["limit"]["limited"] is True
    assert marked["active"] is None  # Claude marked, Codex at its limit, Antigravity missing
    expired = read_all(paths(home), ORDER, {"claude": int(NOW * 1000) - 1})
    assert expired["active"] == "claude" and expired["agents"][0]["marked_until"] is None


def test_api(tmp_path):
    app = create_app(tmp_path / "bb4.db", media_source=None)
    app.state.agent_paths = paths(claude_home(tmp_path / "home"))
    with TestClient(app, base_url="http://localhost") as c:
        r = c.get("/api/agents").json()
        assert [a["id"] for a in r["agents"]] == ORDER and r["working"] == "claude"

        r = c.put("/api/agents/settings", json={"preferred": "antigravity"}).json()
        assert r["order"] == ["antigravity", "claude", "codex"]
        assert c.get("/api/agents").json()["order"] == ["antigravity", "claude", "codex"]

        r = c.put("/api/agents/settings", json={"mark": {"id": "claude", "hours": 2}}).json()
        claude = next(a for a in r["agents"] if a["id"] == "claude")
        assert claude["limit"]["limited"] and claude["marked_until"]
        r = c.put("/api/agents/settings", json={"mark": {"id": "claude", "hours": None}}).json()
        assert not next(a for a in r["agents"] if a["id"] == "claude")["limit"]["limited"]

        assert c.put("/api/agents/settings", json={"preferred": "gemini"}).status_code == 422
        assert c.put("/api/agents/settings", json={"order": ["claude", "claude", "codex"]}).status_code == 422
