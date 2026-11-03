"""Timed lyrics in the LRC format ("[01:02.50] words"), and the song-name clean-up used to find
a song under a slightly different name."""

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Line:
    t: int | None  # ms from the start of the song; None for untimed (plain) lyrics
    text: str      # "" marks a pause between lines (an instrumental bit)


_STAMP = re.compile(r"\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]")
_OFFSET = re.compile(r"^\[offset:\s*([+-]?\d+)\]", re.IGNORECASE | re.MULTILINE)


def parse_lrc(text: str) -> list[Line]:
    """All timed lines, sorted. A line with several stamps is sung several times."""
    offset_match = _OFFSET.search(text or "")
    offset = int(offset_match.group(1)) if offset_match else 0  # positive = lyrics come sooner
    lines = []
    for raw in (text or "").splitlines():
        stamps = _STAMP.findall(raw)
        if not stamps:
            continue  # metadata like [ar: ...] or junk
        words = _STAMP.sub("", raw).strip()
        for minutes, seconds in stamps:
            ms = round((int(minutes) * 60 + float(seconds.replace(":", "."))) * 1000) - offset
            lines.append(Line(max(0, ms), words))
    return sorted(lines, key=lambda line: line.t)


def plain_lines(text: str) -> list[Line]:
    return [Line(None, row.strip()) for row in (text or "").strip().splitlines()]


# "Song (feat. X)", "Song (with X)", "Song - Remastered 2011", "Song [Live]" -> "Song"
_EXTRA = r"feat\.?|ft\.?|with|remaster(?:ed)?|live|version|edit|mix|mono|stereo|deluxe|bonus|from"
_BRACKETS = re.compile(rf"\s*[(\[][^)\]]*\b(?:{_EXTRA})\b[^)\]]*[)\]]", re.IGNORECASE)
_DASH_TAIL = re.compile(rf"\s+[-–—]\s+.*\b(?:{_EXTRA}|single)\b.*$", re.IGNORECASE)


def simple_title(title: str) -> str:
    return _DASH_TAIL.sub("", _BRACKETS.sub("", title or "")).strip() or (title or "").strip()


def first_artist(artist: str) -> str:
    """'A, B & C' / 'A feat. B' / 'A x B' -> 'A'."""
    parts = re.split(r"\s*(?:,|&|/|;|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*", artist or "", maxsplit=1,
                     flags=re.IGNORECASE)
    return parts[0].strip() or (artist or "").strip()
