"""Runs the configured providers for one lookup; one failing never blocks others."""

from collections.abc import Callable, Sequence

from bb4 import config
from bb4.web.base import WebOutcome, WebResult, WebSearchError, WebSearchProvider
from bb4.web.brave import BraveSearch
from bb4.web.duckduckgo import DuckDuckGoSearch
from bb4.web.wikipedia import WikipediaSearch

WebSearchFactory = Callable[[], Sequence[WebSearchProvider]]


class WithFallback:
    """Use `primary`; if it fails or finds nothing, quietly use `backup`."""

    def __init__(self, primary: WebSearchProvider, backup: WebSearchProvider):
        self.name = primary.name
        self._primary = primary
        self._backup = backup
        self.note: str | None = None  # why the backup was used, shown to the user

    def search(self, query: str, limit: int = 5) -> list[WebResult]:
        self.note = None
        try:
            found = self._primary.search(query, limit)
            if found:
                return found
        except WebSearchError as exc:
            self.note = f"{exc} Used {self._backup.name} instead."
        return self._backup.search(query, limit)


def default_web_providers() -> Sequence[WebSearchProvider]:
    key = config.get_brave_api_key()
    if key:
        # Brave (official API) first; DuckDuckGo's fragile HTML page only as a backup.
        return [WithFallback(BraveSearch(key), DuckDuckGoSearch()), WikipediaSearch()]
    return [WikipediaSearch(), DuckDuckGoSearch()]


def lookup(
    providers: Sequence[WebSearchProvider], query: str, per_provider: int = 3
) -> WebOutcome:
    outcome = WebOutcome()
    seen: set[str] = set()
    for provider in providers:
        try:
            for r in provider.search(query, per_provider):
                if r.url not in seen:
                    seen.add(r.url)
                    outcome.results.append(r)
            note = getattr(provider, "note", None)
            if note:
                outcome.errors.append(note)
        except WebSearchError as exc:
            outcome.errors.append(str(exc))
        except Exception:  # a provider bug must never break the chat
            outcome.errors.append(f"{provider.name} failed unexpectedly")
    return outcome
