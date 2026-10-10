import json

import httpx
import pytest
from fastapi.testclient import TestClient

from bb4 import config
from bb4.main import create_app
from bb4.web.base import WebResult, WebSearchError
from bb4.web.brave import BraveSearch
from bb4.web.duckduckgo import DuckDuckGoSearch
from bb4.web.service import WithFallback, default_web_providers, lookup
from bb4.web.wikipedia import WikipediaSearch

KEY = "BSA-secret-test-key-123"


def brave(handler):
    return BraveSearch(KEY, transport=httpx.MockTransport(handler))


def test_request_shape_and_parsing():
    seen = {}

    def handler(req: httpx.Request):
        seen["url"], seen["headers"] = req.url, req.headers
        return httpx.Response(200, json={"web": {"results": [
            {"title": "MSI <strong>Spatium</strong> M470 1TB", "url": "https://shop.example/m470",
             "description": "Price &amp; specs: <strong>$89.99</strong> in stock",
             "extra_snippets": ["Was $109.99", "Free shipping"]},
            {"title": "No url", "url": "javascript:alert(1)", "description": "x"},
            {"title": "", "url": "https://x.example", "description": "no title"},
        ]}})

    res = brave(handler).search("msi spatium m470 price", 5)
    assert str(seen["url"].host) == "api.search.brave.com"
    assert seen["url"].params["q"] == "msi spatium m470 price"
    assert seen["headers"]["x-subscription-token"] == KEY
    assert len(res) == 1
    r = res[0]
    assert r.title == "MSI Spatium M470 1TB" and r.url == "https://shop.example/m470"
    assert "$89.99" in r.snippet and "Was $109.99" in r.snippet and "<" not in r.snippet
    assert r.source == "Brave Search"


@pytest.mark.parametrize(
    "status,text",
    [(401, "rejected the API key"), (403, "rejected the API key"),
     (429, "limit was reached"), (500, "returned an error (500)")],
)
def test_errors_are_clear_and_never_contain_the_key(status, text):
    with pytest.raises(WebSearchError) as exc:
        brave(lambda r: httpx.Response(status, text=f"nope {KEY}")).search("q")
    assert text in str(exc.value) and KEY not in str(exc.value)


def test_network_failures_are_mapped():
    def down(req):
        raise httpx.ConnectError("refused")

    def slow(req):
        raise httpx.ReadTimeout("slow")

    with pytest.raises(WebSearchError, match="Couldn't reach"):
        brave(down).search("q")
    with pytest.raises(WebSearchError, match="too long"):
        brave(slow).search("q")


def test_empty_or_odd_replies_give_no_results():
    assert brave(lambda r: httpx.Response(200, json={"query": {}})).search("q") == []
    assert brave(lambda r: httpx.Response(200, text="not json")).search("q") == []


class Stub:
    def __init__(self, name, results=None, error=None):
        self.name, self._results, self._error = name, results or [], error

    def search(self, query, limit=5):
        if self._error:
            raise WebSearchError(self._error)
        return self._results


def test_fallback_used_on_error_and_the_user_is_told():
    backup = Stub("DuckDuckGo", [WebResult("t", "https://d.example", "s", "DuckDuckGo")])
    p = WithFallback(Stub("Brave Search", error="Brave Search rejected the API key."), backup)
    out = lookup([p], "q")
    assert [r.source for r in out.results] == ["DuckDuckGo"]
    assert out.errors == ["Brave Search rejected the API key. Used DuckDuckGo instead."]


def test_fallback_not_used_when_primary_has_results():
    primary = Stub("Brave Search", [WebResult("t", "https://b.example", "s", "Brave Search")])
    out = lookup([WithFallback(primary, Stub("DuckDuckGo", error="should not be called"))], "q")
    assert [r.source for r in out.results] == ["Brave Search"] and out.errors == []


def test_providers_depend_on_the_key(monkeypatch):
    monkeypatch.delenv("BB4_BRAVE_API_KEY", raising=False)
    assert [type(p) for p in default_web_providers()] == [WikipediaSearch, DuckDuckGoSearch]
    monkeypatch.setenv("BB4_BRAVE_API_KEY", KEY)
    names = [p.name for p in default_web_providers()]
    assert names == ["Brave Search", "Wikipedia"]


def test_env_file_loading_never_overrides_and_ignores_junk(tmp_path, monkeypatch):
    f = tmp_path / ".env"
    f.write_text(
        "# comment\n\nBB4_BRAVE_API_KEY = \"abc123\"\nBB4_PORT=9000\nnot a pair\nEMPTY=\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("BB4_BRAVE_API_KEY", raising=False)
    monkeypatch.setenv("BB4_PORT", "8000")          # real environment wins
    monkeypatch.delenv("EMPTY", raising=False)
    assert config.load_env_file(f) == 1
    assert config.get_brave_api_key() == "abc123"
    import os
    assert os.environ["BB4_PORT"] == "8000" and "EMPTY" not in os.environ
    monkeypatch.delenv("BB4_BRAVE_API_KEY", raising=False)
    assert config.load_env_file(tmp_path / "missing.env") == 0


def test_status_endpoint_lists_sources_without_the_key(tmp_path, monkeypatch):
    monkeypatch.setenv("BB4_BRAVE_API_KEY", KEY)
    app = create_app(tmp_path / "bb4.db")
    with TestClient(app, base_url="http://localhost") as c:
        r = c.get("/api/web/status")
    assert r.json() == {"providers": ["Brave Search", "Wikipedia"], "brave": True}
    assert KEY not in json.dumps(r.json())
