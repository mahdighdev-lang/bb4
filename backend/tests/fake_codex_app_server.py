"""A stand-in for `codex app-server` in tests: speaks its JSON lines over stdin/stdout, answers
each turn with "echo: <text>", and says "usage limit" when asked about "limit"."""

import json
import sys

threads = 0


def out(msg):
    sys.stdout.write(json.dumps(msg) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    msg = json.loads(line)
    method, rid, params = msg.get("method"), msg.get("id"), msg.get("params") or {}
    if method == "initialize":
        out({"jsonrpc": "2.0", "id": rid, "result": {"userAgent": "fake"}})
    elif method == "thread/start":
        threads += 1
        out({"jsonrpc": "2.0", "id": rid, "result": {"thread": {"id": f"thread-{threads:04d}-fake"}}})
    elif method == "thread/resume":
        if params["threadId"].startswith("gone"):
            out({"jsonrpc": "2.0", "id": rid, "error": {"code": -1, "message": "no such thread"}})
        else:
            out({"jsonrpc": "2.0", "id": rid, "result": {"thread": {"id": params["threadId"]}}})
    elif method == "turn/start":
        tid, text = params["threadId"], params["input"][0]["text"]
        out({"jsonrpc": "2.0", "id": rid, "result": {"turn": {"id": "t1"}}})
        if text == "die":
            sys.exit(1)
        if "limit" in text:
            out({"jsonrpc": "2.0", "method": "turn/completed", "params": {"threadId": tid, "turn": {
                "status": "failed", "error": {"message": "You've hit your usage limit."}}}})
            continue
        out({"jsonrpc": "2.0", "method": "item/completed", "params": {"threadId": tid, "item": {"type": "reasoning", "text": "hm"}}})
        out({"jsonrpc": "2.0", "method": "item/completed", "params": {"threadId": tid, "item": {"type": "agentMessage", "text": f"echo: {text}"}}})
        out({"jsonrpc": "2.0", "method": "turn/completed", "params": {"threadId": tid, "turn": {"status": "completed"}}})
    elif method == "account/rateLimits/read":
        out({"jsonrpc": "2.0", "id": rid, "result": {"rateLimits": {
            "primary": {"usedPercent": 12, "windowDurationMins": 43200, "resetsAt": 1795435974}, "secondary": None,
            "planType": "free"}}})
