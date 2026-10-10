"""DuckDuckGo via its plain-HTML page. There is no official API, so this is
best-effort: if the page changes or asks for a bot check we report that and
return nothing rather than trying to get around it."""

from html import unescape
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlparse

import httpx

from bb4.web.base import USER_AGENT, WebResult, WebSearchError

_URL = "https://html.duckduckgo.com/html/"


class _ResultParser(HTMLParser):
    """Collects (title, href) from a.result__a and text from a.result__snippet."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.items: list[dict] = []
        self._mode: str | None = None
        self._buf: list[str] = []
        self._href = ""

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        a = dict(attrs)
        classes = (a.get("class") or "").split()
        if "result__a" in classes:
            self._mode, self._buf, self._href = "title", [], a.get("href") or ""
        elif "result__snippet" in classes:
            self._mode, self._buf = "snippet", []

    def handle_data(self, data):
        if self._mode:
            self._buf.append(data)

    def handle_endtag(self, tag):
        if tag != "a" or not self._mode:
            return
        text = " ".join("".join(self._buf).split())
        if self._mode == "title":
            self.items.append({"title": text, "href": self._href, "snippet": ""})
        elif self.items and not self.items[-1]["snippet"]:
            self.items[-1]["snippet"] = text
        self._mode = None


def _real_url(href: str) -> str | None:
    """DuckDuckGo wraps results in a redirect (…/l/?uddg=<url>); unwrap it."""
    href = unescape(href)
    if href.startswith("//"):
        href = "https:" + href
    parsed = urlparse(href)
    if parsed.path.startswith("/l/"):
        target = parse_qs(parsed.query).get("uddg", [""])[0]
        parsed = urlparse(target)
        href = target
    return href if parsed.scheme in ("http", "https") and parsed.netloc else None


class DuckDuckGoSearch:
    name = "DuckDuckGo"

    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 10.0):
        self._transport = transport
        self._timeout = timeout

    def search(self, query: str, limit: int = 5) -> list[WebResult]:
        try:
            with httpx.Client(
                timeout=self._timeout, transport=self._transport,
                headers={"User-Agent": USER_AGENT}, follow_redirects=False,
            ) as client:
                resp = client.post(_URL, data={"q": query})
        except httpx.TimeoutException:
            raise WebSearchError("DuckDuckGo took too long to answer") from None
        except httpx.HTTPError:
            raise WebSearchError("Couldn't reach DuckDuckGo") from None

        # 202 / anomaly pages are DuckDuckGo's bot check: stop, don't work around it.
        if resp.status_code != 200 or "anomaly" in resp.text[:4000].lower():
            raise WebSearchError(
                "DuckDuckGo wouldn't return results right now (it may be rate limiting). "
                "Try again in a little while."
            )
        parser = _ResultParser()
        parser.feed(resp.text)
        results: list[WebResult] = []
        for item in parser.items:
            url = _real_url(item["href"])
            if not url or not item["title"]:
                continue
            results.append(WebResult(item["title"][:200], url, item["snippet"][:400], self.name))
            if len(results) == limit:
                break
        return results
