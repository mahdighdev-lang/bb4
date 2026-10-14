"""Ollama adapter (https://ollama.com). Talks only to a loopback address."""

import time
from collections.abc import Sequence
from urllib.parse import urlparse

import httpx

from bb4.errors import ValidationError
from bb4.llm.base import Completion, Message, ProviderStatus
from bb4.llm.errors import ProviderError, ProviderTimeout, ProviderUnavailable

DEFAULT_URL = "http://127.0.0.1:11434"
# Ollama's model process occasionally dies mid-request on a small machine
# (seen twice in the ADR 0013 runs, once right after switching models). The
# server restarts it on the next request, so one retry turns a failed answer
# into a slower one.
_RUNNER_DIED = ("process has terminated", "forcibly closed", "connection was reset",
                "unexpected EOF")
_LOOPBACK = {"localhost", "127.0.0.1", "::1", "[::1]"}


def require_loopback(url: str) -> str:
    """BB4 is local-first: refuse any model server that is not on this machine,
    so a misconfiguration can never send project data elsewhere."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or (parsed.hostname or "") not in {
        h.strip("[]") for h in _LOOPBACK
    }:
        raise ValidationError(
            "The model server must be on this machine (localhost / 127.0.0.1)"
        )
    return url.rstrip("/")


class OllamaProvider:
    name = "ollama"

    def __init__(
        self,
        model: str,
        base_url: str = DEFAULT_URL,
        timeout: float = 120.0,
        num_ctx: int = 4096,
        transport: httpx.BaseTransport | None = None,
    ):
        self.model = model
        self.base_url = require_loopback(base_url)
        self.timeout = timeout
        self.num_ctx = num_ctx
        self._transport = transport

    def _client(self, timeout: float) -> httpx.Client:
        # trust_env=False: never route model traffic through an env-configured proxy.
        return httpx.Client(timeout=timeout, transport=self._transport, trust_env=False)

    def status(self) -> ProviderStatus:
        base = dict(provider=self.name, base_url=self.base_url, model=self.model)
        try:
            with self._client(3.0) as client:
                resp = client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            names = sorted(m["name"] for m in resp.json().get("models", []))
        except httpx.HTTPError as exc:
            return ProviderStatus(
                **base, reachable=False, model_installed=False,
                error=f"Can't reach Ollama at {self.base_url} ({exc.__class__.__name__}). "
                "Is it running?",
            )
        except (ValueError, KeyError, TypeError):
            return ProviderStatus(
                **base, reachable=False, model_installed=False,
                error="Unexpected reply from the model server",
            )
        return ProviderStatus(
            **base, reachable=True, installed_models=names,
            model_installed=self.model in names,
            error=None if self.model in names
            else f"Model '{self.model}' isn't installed yet. Run: ollama pull {self.model}",
        )

    def _check(self, resp: httpx.Response) -> None:
        if resp.status_code == 200:
            return
        detail = ""
        try:
            detail = str(resp.json().get("error", ""))
        except ValueError:
            pass
        if resp.status_code == 404:
            raise ProviderError(
                f"Model '{self.model}' isn't installed yet. Run: ollama pull {self.model}"
            )
        raise ProviderError(f"Model server error ({resp.status_code}): {detail[:200]}")

    def generate(
        self,
        messages: Sequence[Message],
        *,
        max_tokens: int = 400,
        temperature: float = 0.2,
        json_schema: dict | None = None,
    ) -> Completion:
        payload: dict = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
                "num_ctx": self.num_ctx,
            },
        }
        if json_schema is not None:
            payload["format"] = json_schema
        started = time.monotonic()
        try:
            with self._client(self.timeout) as client:
                resp = client.post(f"{self.base_url}/api/chat", json=payload)
                if resp.status_code == 500 and any(m in resp.text for m in _RUNNER_DIED):
                    resp = client.post(f"{self.base_url}/api/chat", json=payload)
        except httpx.TimeoutException:
            raise ProviderTimeout(
                f"The model took longer than {self.timeout:.0f}s to answer. "
                "Try again, or switch to a smaller model."
            ) from None
        except httpx.HTTPError:
            raise ProviderUnavailable(
                f"Ollama doesn't seem to be running at {self.base_url}. "
                "Start it and try again."
            ) from None

        self._check(resp)

        try:
            body = resp.json()
            text = body["message"]["content"]
        except (ValueError, KeyError, TypeError):
            raise ProviderError("Unexpected reply from the model server") from None
        return Completion(
            text=text,
            model=body.get("model", self.model),
            elapsed_ms=int((time.monotonic() - started) * 1000),
            prompt_tokens=body.get("prompt_eval_count"),
            completion_tokens=body.get("eval_count"),
            truncated=body.get("done_reason") == "length",
        )
