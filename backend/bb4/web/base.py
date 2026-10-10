from dataclasses import dataclass, field
from typing import Protocol

USER_AGENT = "BB4/0.1 (personal local assistant; single user; low volume)"


class WebSearchError(Exception):
    """A provider could not answer. The message is safe to show to the user."""


@dataclass(frozen=True)
class WebResult:
    title: str
    url: str        # always http(s)
    snippet: str
    source: str     # provider name


@dataclass
class WebOutcome:
    results: list[WebResult] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)  # one entry per failed provider


class WebSearchProvider(Protocol):
    name: str

    def search(self, query: str, limit: int = 5) -> list[WebResult]:
        """Raises WebSearchError on failure."""
        ...
