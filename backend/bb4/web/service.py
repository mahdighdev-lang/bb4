"""Runs the configured providers for one lookup; one failing never blocks others."""

from collections.abc import Callable, Sequence

from bb4.web.base import WebOutcome, WebSearchError, WebSearchProvider
from bb4.web.duckduckgo import DuckDuckGoSearch
from bb4.web.wikipedia import WikipediaSearch

WebSearchFactory = Callable[[], Sequence[WebSearchProvider]]


def default_web_providers() -> Sequence[WebSearchProvider]:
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
        except WebSearchError as exc:
            outcome.errors.append(str(exc))
        except Exception:  # a provider bug must never break the chat
            outcome.errors.append(f"{provider.name} failed unexpectedly")
    return outcome
