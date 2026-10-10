"""Wikipedia via its official API (free, keyless; reliable for facts)."""

import re
from urllib.parse import quote

import httpx

from bb4.web.base import USER_AGENT, WebResult, WebSearchError

_API = "https://en.wikipedia.org/w/api.php"


class WikipediaSearch:
    name = "Wikipedia"

    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 10.0):
        self._transport = transport
        self._timeout = timeout

    def search(self, query: str, limit: int = 3) -> list[WebResult]:
        try:
            with httpx.Client(
                timeout=self._timeout, transport=self._transport,
                headers={"User-Agent": USER_AGENT}, follow_redirects=False,
            ) as client:
                hits = client.get(_API, params={
                    "action": "query", "list": "search", "srsearch": query,
                    "srlimit": limit, "format": "json", "formatversion": 2,
                })
                hits.raise_for_status()
                titles = [h["title"] for h in hits.json()["query"]["search"]][:limit]
                if not titles:
                    return []
                ext = client.get(_API, params={
                    "action": "query", "prop": "extracts", "exintro": 1, "explaintext": 1,
                    "exsentences": 3, "titles": "|".join(titles), "format": "json",
                    "formatversion": 2,
                })
                ext.raise_for_status()
                extracts = {p["title"]: p.get("extract", "") for p in ext.json()["query"]["pages"]}
        except httpx.TimeoutException:
            raise WebSearchError("Wikipedia took too long to answer") from None
        except httpx.HTTPError:
            raise WebSearchError("Couldn't reach Wikipedia") from None
        except (ValueError, KeyError, TypeError):
            raise WebSearchError("Wikipedia sent a reply BB4 couldn't read") from None

        results = []
        for title in titles:
            text = re.sub(r"\s+", " ", extracts.get(title, "")).strip()
            if not text:
                continue
            url = "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_"), safe="_()")
            results.append(WebResult(title, url, text[:600], self.name))
        return results
