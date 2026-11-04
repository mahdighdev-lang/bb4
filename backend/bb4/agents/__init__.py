"""The island's Agents tab: what Claude Code, Codex and Antigravity are doing on this PC and how
much of their limits is used, read only from the files they keep themselves. Nothing here changes
those apps' settings or sends anything anywhere.

What can be read (checked on Windows, November 2026):
- Claude Code writes one small file per running session to ~/.claude/sessions/<pid>.json with its
  status ("busy" / "idle"), name and folder, and the whole conversation to
  ~/.claude/projects/<folder>/<session id>.jsonl (the tools it used, step by step). Its usage limits
  are given only to a status-line command, so they are not readable here; a limit error in a
  recent conversation is.
- Codex keeps each conversation in ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, with the
  `rate_limits` it got from OpenAI (used %, window, reset time) and task_started / task_complete.
- Antigravity keeps a list of its conversations in ~/.gemini/antigravity/conversation_summaries.db
  (title, step count, run status). No usage feed is known.
"""

from bb4.agents.readers import AGENTS, AgentPaths, read_all

__all__ = ["AGENTS", "AgentPaths", "read_all"]
