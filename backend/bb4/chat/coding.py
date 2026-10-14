"""Recognising programming requests, so they can go to a coding model.

Switching models on a small GPU costs seconds (the other model is unloaded),
so only clear signals count: pasted code or a traceback, or a coding verb
together with a coding noun. Merely naming a language ("the python project
budget") is not enough.
"""

import re

_FENCE = re.compile(r"```")
_TRACEBACK = re.compile(
    r"Traceback \(most recent call last\)|^\s*File \"[^\"]+\", line \d+|"
    r"\b\w+(?:Error|Exception)\b:\s|\bat \w[\w.$]*\([\w.]+:\d+\)|"
    r"\bnpm ERR!|\berror (?:TS|CS)\d{3,5}\b|\bE\d{4}\b.*\bline\b|\bSyntaxError\b|\bsegfault\b",
    re.MULTILINE,
)
# Lines that look like source code (an assignment, a call, a def/import...).
_CODE_LINE = re.compile(
    r"^\s*(?:def |class |import |from \S+ import |function |const |let |var |"
    r"public |private |#include|SELECT |CREATE TABLE|async |await |return\b|if \(|for \()",
    re.MULTILINE | re.IGNORECASE,
)
_VERB = re.compile(
    r"\b(?:write|code|create|build|implement|fix|debug|refactor|optimi[sz]e|rewrite|"
    r"convert|port|add|generate|explain|review|deploy|scaffold|test|set ?up|configure|"
    r"migrate|why (?:does|is|do|am)|how (?:do|can|to|should) (?:i|we|you))\b",
    re.IGNORECASE,
)
_NOUN = re.compile(
    r"\b(?:code|script|function|method|class|module|program|bug|error|exception|"
    r"traceback|stack ?trace|api|endpoint|route|component|hook|regex|query|sql|"
    r"unit tests?|test case|algorithm|compile|compiler|build|lint|type ?error|"
    r"backend|frontend|database schema|migration|dockerfile|docker|deploy(?:ment)?|"
    r"firebase|npm|pip|package\.json|requirements\.txt|cli|json|yaml|css|html|"
    r"react|vue|fastapi|flask|django|express|node(?:\.js)?|typescript|javascript|"
    r"python|java|c\+\+|c#|rust|golang|bash|powershell|git)\b",
    re.IGNORECASE,
)
_STRONG_NOUN = re.compile(
    r"\b(?:code|script|function|method|class|program|bug|traceback|stack ?trace|"
    r"endpoint|regex|algorithm|compiler|dockerfile|unit tests?)\b",
    re.IGNORECASE,
)


def is_coding_request(text: str) -> bool:
    if _FENCE.search(text) or _TRACEBACK.search(text):
        return True
    if len(_CODE_LINE.findall(text)) >= 2:
        return True
    if _STRONG_NOUN.search(text) and _VERB.search(text):
        return True
    # e.g. "set up firebase hosting for my react app": a verb and two coding nouns.
    return bool(_VERB.search(text)) and len({m.lower() for m in _NOUN.findall(text)}) >= 2
