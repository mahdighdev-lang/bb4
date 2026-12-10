"""One Codex kept running for the island's chats (`codex app-server`, JSON-RPC over stdin/stdout),
instead of starting `codex exec` for every message. Starting Codex costs about 7 s of setup
before each turn (sign-in, models, its tools); a running one pays that once, so later answers
take a few seconds instead of about 20.

The chat runs like the one-shot way (bb4/agents/chat.py): BB4's own empty folder, a read-only
sandbox, no approvals, low reasoning. Codex's requests for approval are declined.
"""

from __future__ import annotations

import json
import queue
import subprocess
import threading
import time
from pathlib import Path

from bb4 import platforms
from bb4.agents.chat import AgentChatError, Reply, _problem, tool_env

TURN_TIMEOUT_S = 240
START_TIMEOUT_S = 30
RATE_KEEP_S = 60


def _switch_off_extras(config: Path | None = None) -> list[str]:
    """`-c` overrides that switch off the Codex app's plugins and helper servers (from your
    ~/.codex/config.toml) for BB4's chats only: they don't help a chat, and they made every message
    seconds slower. Your Codex app keeps them."""
    import tomllib

    path = config or Path.home() / ".codex" / "config.toml"
    try:
        cfg = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    off = []
    for name in cfg.get("plugins") or {}:
        if '"' not in name:
            off += ["-c", f'plugins."{name}".enabled=false']
    for name in cfg.get("mcp_servers") or {}:
        if name.replace("_", "").replace("-", "").isalnum():
            off += ["-c", f"mcp_servers.{name}.enabled=false"]
    return off


class CodexServer:
    def __init__(self, tool: str, cwd: Path, popen=subprocess.Popen, config: Path | None = None):
        self.tool, self.cwd, self.popen, self.config = tool, cwd, popen, config
        self.proc = None
        self._next = 0
        self._replies: dict[int, queue.Queue] = {}
        self._events: queue.Queue = queue.Queue()
        self._lock = threading.Lock()       # one turn at a time
        self._io = threading.Lock()
        self.loaded: set[str] = set()       # threads this Codex has open
        self._rate: tuple[float, dict] | None = None

    # ---------- the process ----------
    @property
    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def _start(self) -> None:
        self.cwd.mkdir(parents=True, exist_ok=True)
        self.proc = self.popen(
            [self.tool, "app-server", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"',
             "-c", 'model_reasoning_effort="low"', *_switch_off_extras(self.config)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=self.cwd,
            env=tool_env(), **platforms.quiet(),
        )
        self.loaded.clear()
        self._replies.clear()
        self._events = queue.Queue()
        threading.Thread(target=self._read, args=(self.proc, self._events), daemon=True, name="bb4-codex").start()
        self._call("initialize", {"clientInfo": {"name": "bb4", "title": "BB4", "version": "0.1"}}, START_TIMEOUT_S)
        self._send({"jsonrpc": "2.0", "method": "initialized", "params": {}})

    def _read(self, proc, events: queue.Queue) -> None:
        for line in proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if "id" in msg and "method" in msg:  # Codex asks for something (an approval): no
                self._send({"jsonrpc": "2.0", "id": msg["id"], "result": {"decision": "decline"}})
            elif "id" in msg and msg["id"] in self._replies:
                self._replies[msg["id"]].put(msg)
            elif "method" in msg:
                events.put(msg)
        events.put({"method": "bb4/closed"})

    def _send(self, msg: dict) -> None:
        with self._io:
            self.proc.stdin.write((json.dumps(msg) + "\n").encode("utf-8"))
            self.proc.stdin.flush()

    def _call(self, method: str, params: dict, timeout: float = 60) -> dict:
        with self._io:
            self._next += 1
            rid = self._next
        box = self._replies[rid] = queue.Queue()
        try:
            self._send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
            try:
                msg = box.get(timeout=timeout)
            except queue.Empty as exc:
                raise AgentChatError("failed", "Codex didn't answer in time.") from exc
        finally:
            self._replies.pop(rid, None)
        if "error" in msg:
            raise _problem(str((msg["error"] or {}).get("message") or ""), "Codex refused that.")
        return msg.get("result") or {}

    def close(self) -> None:
        if self.proc is not None:
            try:
                self.proc.terminate()
            except OSError:
                pass
            self.proc = None

    # ---------- chatting ----------
    def _thread(self, session: str | None) -> str:
        if session and session in self.loaded:
            return session
        if session:
            try:
                r = self._call("thread/resume", {"threadId": session})
                tid = (r.get("thread") or {}).get("id") or session
                self.loaded.add(tid)
                return tid
            except AgentChatError:
                pass  # gone: start a new one
        r = self._call("thread/start", {"cwd": str(self.cwd), "sandbox": "read-only", "approvalPolicy": "never"})
        tid = (r.get("thread") or {}).get("id")
        if not tid:
            raise AgentChatError("failed", "Codex didn't open a conversation.")
        self.loaded.add(tid)
        return tid

    def ask(self, message: str, session: str | None) -> Reply:
        with self._lock:
            for attempt in (1, 2):  # a Codex that died is started again once
                try:
                    if not self.running:
                        self._start()
                    return self._turn(message, session)
                except (OSError, BrokenPipeError) as exc:
                    self.close()
                    if attempt == 2:
                        raise AgentChatError("failed", f"Codex stopped ({exc}).") from exc
            raise AgentChatError("failed", "Codex stopped.")

    def _turn(self, message: str, session: str | None) -> Reply:
        tid = self._thread(session)
        while not self._events.empty():  # leftovers of an earlier turn
            self._events.get_nowait()
        self._call("turn/start", {"threadId": tid, "input": [{"type": "text", "text": message}], "effort": "low"})
        texts, problem = [], None
        end = time.monotonic() + TURN_TIMEOUT_S
        while True:
            try:
                ev = self._events.get(timeout=max(0.1, end - time.monotonic()))
            except queue.Empty as exc:
                raise AgentChatError("failed", "It took too long to answer.") from exc
            method, params = ev.get("method"), ev.get("params") or {}
            if method == "bb4/closed":
                raise OSError("Codex closed")
            if params.get("threadId") not in (None, tid):
                continue
            if method == "item/completed" and (params.get("item") or {}).get("type") == "agentMessage":
                texts.append(str(params["item"].get("text") or ""))
            elif method == "error":
                problem = str((params.get("error") or {}).get("message") or params.get("message") or "")
            elif method == "turn/completed":
                turn = params.get("turn") or {}
                if turn.get("status") == "failed":
                    problem = str((turn.get("error") or {}).get("message") or problem or "Codex couldn't answer.")
                break
        text = "\n\n".join(t for t in texts if t.strip()).strip()
        if problem and not text:
            raise _problem(problem, "Codex couldn't answer.")
        if not text:
            raise AgentChatError("failed", "Codex gave an empty answer.")
        return Reply(text, tid)

    # ---------- its usage, live ----------
    def rate_limits(self) -> dict | None:
        """Codex's limits as it reports them now (kept a minute), or None if it isn't running."""
        if not self.running:
            return None
        if self._rate and time.monotonic() - self._rate[0] < RATE_KEEP_S:
            return self._rate[1]
        try:
            r = self._call("account/rateLimits/read", {}, timeout=10)
        except AgentChatError:
            return None
        limits = r.get("rateLimits")
        if isinstance(limits, dict):
            self._rate = (time.monotonic(), limits)
        return limits if isinstance(limits, dict) else None
