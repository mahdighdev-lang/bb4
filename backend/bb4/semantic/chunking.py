"""Splitting notes and files into passages small enough to embed and to quote.

Prose is cut on paragraph, then line, then word boundaries. Code is cut where a
top-level definition starts (def / class / function ...), so a passage is
usually one whole function rather than half of two.
"""

import re
from pathlib import PurePosixPath

PROSE_CHARS = 800
CODE_CHARS = 1500
OVERLAP_CHARS = 120
MAX_CHUNKS = 64  # per source: a huge file contributes its first ~50-100 KB

CODE_EXTENSIONS = frozenset(
    ".py .pyi .js .jsx .ts .tsx .mjs .java .kt .c .h .cpp .hpp .cs .go .rs .rb "
    ".php .swift .sh .ps1 .sql .css .scss".split()
)

# A line that starts a top-level unit in common languages (column 0 only).
_CODE_BOUNDARY = re.compile(
    r"^(?:"
    r"(?:async\s+)?def\s|class\s|@\w"                                   # Python
    r"|(?:export\s+)?(?:default\s+)?(?:async\s+)?function[\s*]"        # JS/TS
    r"|(?:export\s+)?(?:abstract\s+)?(?:class|interface|type|enum)\s"
    r"|(?:export\s+)?const\s+\w+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|function|\w+\s*=>)"
    r"|(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|impl|trait|mod)\s"  # Rust
    r"|func\s|type\s+\w+\s+(?:struct|interface)"                       # Go
    r"|(?:public|private|protected|internal|static)\s"                 # Java/C#/Kotlin
    r"|CREATE\s|ALTER\s"                                               # SQL
    r")"
)


def is_code(rel_path: str) -> bool:
    return PurePosixPath(rel_path).suffix.lower() in CODE_EXTENSIONS


def _hard_split(text: str, size: int) -> list[str]:
    """Last resort: cut a long run on word boundaries."""
    out, rest = [], text
    while len(rest) > size:
        cut = rest.rfind(" ", size // 2, size)
        cut = cut if cut > 0 else size
        out.append(rest[:cut].strip())
        rest = rest[cut:]
    if rest.strip():
        out.append(rest.strip())
    return out


def _pieces(text: str, size: int) -> list[str]:
    """Paragraphs, with over-long ones broken into lines, then words."""
    out: list[str] = []
    for para in re.split(r"\n\s*\n", text):
        para = para.strip()
        if not para:
            continue
        if len(para) <= size:
            out.append(para)
            continue
        for line in para.splitlines():
            line = line.strip()
            if line:
                out.extend([line] if len(line) <= size else _hard_split(line, size))
    return out


def _tail(text: str, n: int) -> str:
    if len(text) <= n:
        return text
    cut = text.find(" ", len(text) - n)
    return text[cut + 1:] if cut > 0 else text[-n:]


def chunk_prose(text: str, size: int = PROSE_CHARS, overlap: int = OVERLAP_CHARS) -> list[str]:
    chunks: list[str] = []
    current = ""
    for piece in _pieces(text, size):
        if current and len(current) + 2 + len(piece) > size:
            chunks.append(current)
            if len(chunks) >= MAX_CHUNKS:
                return chunks
            # Carry a little context over so a fact split across the cut is findable.
            carry = _tail(current, overlap)
            current = f"{carry} … {piece}" if carry and len(carry) + len(piece) < size else piece
        else:
            current = f"{current}\n\n{piece}" if current else piece
    if current:
        chunks.append(current)
    return chunks[:MAX_CHUNKS]


def chunk_code(text: str, size: int = CODE_CHARS) -> list[str]:
    # 1. Segments that each start at a top-level definition.
    segments: list[list[str]] = [[]]
    for line in text.splitlines():
        if _CODE_BOUNDARY.match(line) and segments[-1] and any(s.strip() for s in segments[-1]):
            # Keep decorators / comments directly above a definition with it.
            prev = segments[-1]
            lead: list[str] = []
            while prev and prev[-1].lstrip().startswith(("@", "#", "//", "/*", "*", "///")):
                lead.insert(0, prev.pop())
            segments.append(lead)
        segments[-1].append(line)

    # 2. Pack small neighbours together; cut big ones into line windows.
    chunks: list[str] = []
    current: list[str] = []
    cur_len = 0
    for seg in segments:
        seg_text = "\n".join(seg).strip("\n")
        if not seg_text.strip():
            continue
        if len(seg_text) > size:
            if current:
                chunks.append("\n".join(current))
                current, cur_len = [], 0
            window: list[str] = []
            wlen = 0
            for line in seg_text.splitlines():
                if window and wlen + len(line) + 1 > size:
                    chunks.append("\n".join(window))
                    window, wlen = [], 0
                window.append(line[:size])
                wlen += len(line[:size]) + 1
            if window:
                chunks.append("\n".join(window))
            continue
        if current and cur_len + len(seg_text) + 1 > size:
            chunks.append("\n".join(current))
            current, cur_len = [], 0
        current.append(seg_text)
        cur_len += len(seg_text) + 1
    if current:
        chunks.append("\n".join(current))
    chunks = [c.strip("\n") for c in chunks if c.strip()]
    return chunks[:MAX_CHUNKS]


def chunk_file(rel_path: str, text: str) -> list[str]:
    return chunk_code(text) if is_code(rel_path) else chunk_prose(text)
