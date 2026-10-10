"""Brave Search via its official API (https://api.search.brave.com).

Needs an API key (a free plan exists; see Brave's current terms). The key is read
from BB4_BRAVE_API_KEY, sent only in the request header, and never shown, logged
or put in an error message. Only the short keyword query is sent."""

import re
from html import unescape

import httpx

from bb4.web.base import USER_AGENT, WebResult, WebSearchError

_API = "https://api.search.brave.com/res/v1/web/search"
_TAG = re.compile(r"<[^>]+>")


def _plain(text: object) -> str:
    return " ".join(unescape(_TAG.sub("", str(text or ""))).split())


class BraveSearch:
    name = "Brave Search"

    def __init__(
        self,
        api_key: str,
        transport: httpx.BaseTransport | None = None,
        timeout: float = 10.0,
    ):
        self._key = api_key
        self._transport = transport
        self._timeout = timeout

    def search(self, query: str, limit: int = 5) -> list[WebResult]:
        try:
            with httpx.Client(
                timeout=self._timeout, transport=self._transport, follow_redirects=False,
                headers={
                    "X-Subscription-Token": self._key,
                    "Accept": "application/json",
                    "User-Agent": USER_AGENT,
                },
            ) as client:
                resp = client.get(_API, params={
                    "q": query, "count": max(1, min(limit, 10)), "result_filter": "web",
                    "text_decorations": "false", "safesearch": "moderate",
                })
        except httpx.TimeoutException:
            raise WebSearchError("Brave Search took too long to answer") from None
        except httpx.HTTPError:
            raise WebSearchError("Couldn't reach Brave Search") from None

        if resp.status_code in (401, 403):
            raise WebSearchError(
                "Brave Search rejected the API key. Check BB4_BRAVE_API_KEY in your .env."
            )
        if resp.status_code == 429:
            raise WebSearchError(
                "Brave Search's rate or monthly limit was reached. Try again later."
            )
        if resp.status_code != 200:
            raise WebSearchError(f"Brave Search returned an error ({resp.status_code})")
        try:
            items = resp.json()["web"]["results"]
        except (ValueError, KeyError, TypeError):
            return []  # a valid reply with no web results

        results: list[WebResult] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "")
            title = _plain(item.get("title"))
            if not title or not url.startswith(("http://", "https://")):
                continue
            parts = [_plain(item.get("description"))]
            extra = item.get("extra_snippets")
            if isinstance(extra, list):
                parts += [_plain(s) for s in extra[:2]]
            snippet = " ".join(p for p in parts if p)[:600]
            results.append(WebResult(title[:200], url, snippet, self.name))
            if len(results) == limit:
                break
        return results
