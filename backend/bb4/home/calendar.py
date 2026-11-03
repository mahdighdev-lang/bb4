"""Your next events for the island's Home page, from a calendar's private address (the "secret
address in iCal format" Google and Outlook give you). Read-only; the address stays on this PC."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import httpx

from bb4.web.base import USER_AGENT

LOOK_AHEAD = timedelta(days=7)
MAX_BYTES = 5_000_000


class CalendarError(Exception):
    """The calendar couldn't be fetched or read."""


@dataclass(frozen=True)
class Event:
    title: str
    start: str          # ISO 8601 with offset; for all-day events the day at local midnight
    end: str | None
    all_day: bool
    location: str


def normalise_url(url: str) -> str:
    """webcal:// links are https underneath."""
    url = url.strip()
    return "https://" + url[len("webcal://"):] if url.lower().startswith("webcal://") else url


def upcoming(ics: bytes | str, now: datetime, limit: int = 3) -> list[Event]:
    """Events that haven't ended yet within LOOK_AHEAD, soonest first; repeating events expanded."""
    import icalendar
    import recurring_ical_events

    try:
        cal = icalendar.Calendar.from_ical(ics)
        found = recurring_ical_events.of(cal).between(now, now + LOOK_AHEAD)
    except Exception as exc:  # malformed files come in many shapes
        raise CalendarError("BB4 couldn't read that calendar") from exc

    local = now.astimezone().tzinfo

    def as_dt(value) -> datetime:
        if isinstance(value, datetime):
            return value if value.tzinfo else value.replace(tzinfo=local)
        return datetime.combine(value, datetime.min.time(), local)  # an all-day date

    events = []
    for comp in found:
        start = comp.get("DTSTART")
        if start is None:
            continue
        begin = start.dt
        end_prop = comp.get("DTEND")
        end = as_dt(end_prop.dt) if end_prop else None
        if end and end <= now:
            continue
        events.append(Event(
            title=str(comp.get("SUMMARY", "")).strip() or "(no title)",
            start=as_dt(begin).isoformat(),
            end=end.isoformat() if end else None,
            all_day=isinstance(begin, date) and not isinstance(begin, datetime),
            location=str(comp.get("LOCATION", "")).strip(),
        ))
    events.sort(key=lambda e: e.start)
    return events[:limit]


class CalendarClient:
    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 10.0):
        self._transport = transport
        self._timeout = timeout

    def fetch(self, url: str) -> bytes:
        try:
            with httpx.Client(timeout=self._timeout, transport=self._transport,
                              headers={"User-Agent": USER_AGENT}, follow_redirects=True) as client:
                r = client.get(normalise_url(url))
                r.raise_for_status()
                if len(r.content) > MAX_BYTES:
                    raise CalendarError("That calendar is too large")
                return r.content
        except httpx.HTTPError:
            raise CalendarError("Couldn't fetch the calendar") from None


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
