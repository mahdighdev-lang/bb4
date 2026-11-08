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
        "pid": pid, "sessionId": "s1", "cwd": "D:\\Projects\\BB4", "name": "Island part 9", "status": status,
        "statusUpdatedAt": 1_793_779_000_000}), encoding="utf-8")
    jsonl(base / "projects" / "D--Projects-BB4" / "s1.jsonl", entries if entries is not None else [
        prompt("an older question"), tool("Read", {"file_path": "C:\\x\\old.ts"}),
        prompt("Build the agents tab"), tool("Read", {"file_path": "D:\\Projects\\BB4\\island\\src\\look.ts"}),
        tool_result(), tool("Edit", {"file_path": "D:/Projects/BB4/island/src/bridge.ts"}),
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
    f = home / ".claude" / "projects" / "D--Projects-BB4" / "s1.jsonl"
    import os
    os.utime(f, (NOW - 60, NOW - 60))
    agent = read_claude(paths(home))
    assert agent["limit"]["limited"] is True


def test_half_written_lines_are_skipped(tmp_path):
    home = claude_home(tmp_path)
    f = home / ".claude" / "projects" / "D--Projects-BB4" / "s1.jsonl"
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
    app.state.agent_tools = {"claude": "claude.exe", "codex": None}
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


# ---------- chatting with an agent (bb4.agents.chat), with a fake command runner ----------

from bb4.agents.chat import AgentChatError, ask, parse_claude, parse_codex  # noqa: E402


class FakeRunner:
    def __init__(self, *answers):
        self.answers, self.calls = list(answers), []

    def __call__(self, args, stdin, cwd, timeout):
        self.calls.append((args, stdin, cwd))
        return self.answers.pop(0)


def claude_out(result, is_error=False, session="c60fcb03-fd08-497c-ac78-ec494235d4fe"):
    return (1 if is_error else 0, json.dumps({"type": "result", "is_error": is_error, "result": result, "session_id": session}), "")


CODEX_OK = "\n".join(json.dumps(e) for e in [
    {"type": "thread.started", "thread_id": "01a1a5c9-e0a9-73f3-b005-26e22e0eeed5"},
    {"type": "turn.started"},
    {"type": "item.completed", "item": {"type": "reasoning", "text": "hmm"}},
    {"type": "item.completed", "item": {"type": "agent_message", "text": "hi from codex"}},
    {"type": "turn.completed"},
])


def test_claude_turns_and_resume(tmp_path):
    fake = FakeRunner(claude_out("Hello!"), claude_out("Again"))
    first = ask("claude", "hi", None, workdir=tmp_path / "w", tool="claude.exe", runner=fake)
    assert (first.text, first.session) == ("Hello!", "c60fcb03-fd08-497c-ac78-ec494235d4fe")
    args, stdin, cwd = fake.calls[0]
    assert args[:4] == ["claude.exe", "-p", "--output-format", "json"] and "--resume" not in args
    assert "Bash" in args[args.index("--disallowedTools") + 1]  # it can't run commands or edit
    assert stdin == "hi" and cwd == tmp_path / "w" and cwd.is_dir()
    ask("claude", "more", first.session, workdir=tmp_path / "w", tool="claude.exe", runner=fake)
    assert fake.calls[1][0][-2:] == ["--resume", first.session]


def test_claude_problems():
    import pytest
    with pytest.raises(AgentChatError) as e:
        parse_claude(*claude_out("Not logged in · Please run /login", is_error=True))
    assert e.value.kind == "login"
    with pytest.raises(AgentChatError) as e:
        parse_claude(*claude_out("Claude AI usage limit reached|1793790000", is_error=True))
    assert e.value.kind == "limit"
    with pytest.raises(AgentChatError) as e:
        parse_claude(1, "", "boom")
    assert e.value.kind == "failed"


def test_codex_turns_and_resume(tmp_path):
    fake = FakeRunner((0, CODEX_OK, "Reading additional input from stdin..."), (0, CODEX_OK, ""))
    first = ask("codex", "hi", None, workdir=tmp_path, tool="codex.exe", runner=fake)
    assert (first.text, first.session) == ("hi from codex", "01a1a5c9-e0a9-73f3-b005-26e22e0eeed5")
    args = fake.calls[0][0]
    assert args[:3] == ["codex.exe", "exec", "--json"] and 'sandbox_mode="read-only"' in args and args[-1] == "-"
    ask("codex", "more", first.session, workdir=tmp_path, tool="codex.exe", runner=fake)
    assert fake.calls[1][0][-3:] == ["resume", first.session, "-"]


def test_codex_problems():
    import pytest
    failed = json.dumps({"type": "turn.failed", "error": {"message": "You've hit your usage limit. Try again in 3 days."}})
    with pytest.raises(AgentChatError) as e:
        parse_codex(1, failed, "")
    assert e.value.kind == "limit"
    with pytest.raises(AgentChatError) as e:
        parse_codex(0, json.dumps({"type": "turn.completed"}), "")
    assert "empty" in str(e.value)


def test_antigravity_and_missing_tools(tmp_path):
    import pytest
    with pytest.raises(AgentChatError, match="inside its own app"):
        ask("antigravity", "hi", None, workdir=tmp_path, runner=FakeRunner())
    import bb4.agents.chat as chat
    chat._found["codex"] = None
    with pytest.raises(AgentChatError) as e:
        ask("codex", "hi", None, workdir=tmp_path, runner=FakeRunner())
    assert e.value.kind == "missing"
    chat._found.pop("codex")


def test_chat_api_and_fallback_at_the_limit(tmp_path):
    app = create_app(tmp_path / "bb4.db", media_source=None)
    app.state.agent_paths = paths(codex_home(tmp_path / "home", done=True), alive=lambda pid: False)
    (tmp_path / "home" / ".claude").mkdir()
    app.state.agent_tools = {"claude": "claude.exe", "codex": "codex.exe"}
    app.state.agent_chat_dir = tmp_path / "work"
    fake = FakeRunner(claude_out("Hello from Claude"), claude_out("You've hit your limit · resets 3pm", is_error=True))
    app.state.agent_chat_runner = fake
    with TestClient(app, base_url="http://localhost") as c:
        info = c.get("/api/agents").json()
        chats = {a["id"]: a["chat"]["available"] for a in info["agents"]}
        assert chats == {"claude": True, "codex": True, "antigravity": False}

        r = c.post("/api/agents/claude/chat", json={"content": "hi"})
        assert r.status_code == 200 and r.json()["reply"] == "Hello from Claude"
        session = r.json()["session"]

        r = c.post("/api/agents/claude/chat", json={"content": "more", "session": session})
        assert r.status_code == 429
        # Codex is at its 5-hour limit in codex_home too, so nobody is left with room
        assert r.json()["kind"] == "limit" and r.json()["next"] is None
        claude = next(a for a in c.get("/api/agents").json()["agents"] if a["id"] == "claude")
        assert claude["limit"]["limited"] and claude["marked_until"]

        assert c.post("/api/agents/antigravity/chat", json={"content": "hi"}).status_code == 503
        assert c.post("/api/agents/claude/chat", json={"content": "hi", "session": "../../x"}).status_code == 422
        assert c.post("/api/agents/claude/chat", json={"content": ""}).status_code == 422


# ---------- BB4 Agents: the Chat tab asks the agents in your order, with fallback ----------

def auto_app(tmp_path, runner, tools=None):
    app = create_app(tmp_path / "bb4.db", media_source=None)
    home = tmp_path / "home"
    (home / ".claude").mkdir(parents=True)
    (home / ".codex").mkdir()
    app.state.agent_paths = paths(home, alive=lambda pid: False)
    app.state.agent_tools = tools or {"claude": "claude.exe", "codex": "codex.exe"}
    app.state.agent_chat_dir = tmp_path / "work"
    app.state.agent_chat_runner = runner
    return app


def test_auto_chat_uses_the_first_with_room(tmp_path):
    fake = FakeRunner(claude_out("Hi, Claude here"))
    with TestClient(auto_app(tmp_path, fake), base_url="http://localhost") as c:
        r = c.post("/api/agents/chat", json={"content": "hi"}).json()
        assert (r["agent"], r["reply"], r["skipped"]) == ("claude", "Hi, Claude here", [])


def test_auto_chat_falls_back_at_a_limit_and_keeps_each_conversation(tmp_path):
    fake = FakeRunner(claude_out("You've hit your limit · resets 3pm", is_error=True), (0, CODEX_OK, ""),
                      (0, CODEX_OK, ""))
    with TestClient(auto_app(tmp_path, fake), base_url="http://localhost") as c:
        r = c.post("/api/agents/chat", json={"content": "hi"}).json()
        assert r["agent"] == "codex" and r["reply"] == "hi from codex"
        assert r["skipped"] == [{"agent": "claude", "why": "at its limit"}]
        # Claude now counts as limited: the next turn goes straight to Codex, continuing its thread
        r = c.post("/api/agents/chat", json={"content": "more", "sessions": {"codex": r["session"]}}).json()
        assert r["agent"] == "codex" and r["skipped"][0] == {"agent": "claude", "why": "at its limit"}
        assert fake.calls[2][0][-3:] == ["resume", "01a1a5c9-e0a9-73f3-b005-26e22e0eeed5", "-"]


def test_auto_chat_when_nobody_can_answer(tmp_path):
    fake = FakeRunner(claude_out("Not logged in · Please run /login", is_error=True))
    with TestClient(auto_app(tmp_path, fake, tools={"claude": "claude.exe", "codex": None}), base_url="http://localhost") as c:
        r = c.post("/api/agents/chat", json={"content": "hi"})
        assert r.status_code == 503
        assert r.json()["detail"] == ("No agent could answer: Claude needs you to sign in; "
                                      "Codex can't chat from here; Antigravity not on this PC.")
        assert c.post("/api/agents/chat", json={"content": "hi", "sessions": {"codex": "../x"}}).status_code == 422


# ---------- one Codex kept running (bb4/agents/codex_server.py), with a fake app-server ----------

import subprocess  # noqa: E402
import sys  # noqa: E402

from bb4.agents.codex_server import CodexServer  # noqa: E402

FAKE = str(Path(__file__).with_name("fake_codex_app_server.py"))


def fake_codex(tmp_path):
    starts = []

    def popen(args, **kw):
        starts.append(args)
        return subprocess.Popen([sys.executable, FAKE], **kw)

    cfg = tmp_path / "config.toml"
    cfg.write_text('[plugins."browser@openai-bundled"]\nenabled = true\n[mcp_servers.node_repl]\ncommand = "x"\n',
                   encoding="utf-8")
    return CodexServer("codex.exe", tmp_path / "work", popen=popen, config=cfg), starts


def test_running_codex_keeps_its_conversations(tmp_path):
    codex, starts = fake_codex(tmp_path)
    try:
        first = codex.ask("hi", None)
        assert (first.text, first.session) == ("echo: hi", "thread-0001-fake")
        again = codex.ask("more", first.session)
        assert again.session == first.session and again.text == "echo: more"
        other = codex.ask("new chat", None)
        assert other.session == "thread-0002-fake"
        assert len(starts) == 1  # one Codex for all of them
        assert starts[0][1] == "app-server" and 'sandbox_mode="read-only"' in starts[0]
        # your Codex app's plugins and helper servers are off for BB4's chats only
        assert 'plugins."browser@openai-bundled".enabled=false' in starts[0]
        assert "mcp_servers.node_repl.enabled=false" in starts[0]
        # an old conversation from before BB4 restarted is resumed; a lost one starts afresh
        assert codex.ask("x", "thread-0009-old").session == "thread-0009-old"
        assert codex.ask("x", "gone-1234567").session == "thread-0003-fake"
        assert codex.rate_limits()["primary"]["usedPercent"] == 12
    finally:
        codex.close()


def test_running_codex_limits_and_restarts(tmp_path):
    import pytest

    codex, starts = fake_codex(tmp_path)
    try:
        with pytest.raises(AgentChatError) as e:
            codex.ask("over the limit", None)
        assert e.value.kind == "limit"
        with pytest.raises(AgentChatError):
            codex.ask("die", None)  # it quits mid-turn
        assert codex.ask("back?", None).text == "echo: back?"  # started again
        assert len(starts) >= 2
    finally:
        codex.close()


def test_chat_uses_the_running_codex(tmp_path):
    codex, _ = fake_codex(tmp_path)
    fake = FakeRunner()  # the one-shot way must not be used
    try:
        r = ask("codex", "hello", None, workdir=tmp_path, tool="codex.exe", runner=fake, codex=codex)
        assert r.text == "echo: hello" and fake.calls == []
    finally:
        codex.close()
