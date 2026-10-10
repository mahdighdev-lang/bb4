"""Ollama adapter (https://ollama.com). Talks only to a loopback address."""

import json
import time
from collections.abc import Iterator, Sequence
from urllib.parse import urlparse

import httpx

from bb4.errors import ValidationError
from bb4.llm.base import Completion, Message, ProviderStatus
from bb4.llm.errors import ProviderError, ProviderTimeout, ProviderUnavailable

DEFAULT_URL = "http://127.0.0.1:11434"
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

    def stream(
        self,
        messages: Sequence[Message],
        *,
        max_tokens: int = 400,
        temperature: float = 0.2,
    ) -> Iterator[str | Completion]:
        """Yield text as Ollama produces it, then one final Completion."""
        payload = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": True,
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
                "num_ctx": self.num_ctx,
            },
        }
        started = time.monotonic()
        parts: list[str] = []
        final: dict | None = None
        try:
            with self._client(self.timeout) as client:
                with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                    if resp.status_code != 200:
                        resp.read()
                        self._check(resp)
                    for line in resp.iter_lines():
                        if not line.strip():
                            continue
                        try:
                            obj = json.loads(line)
                        except ValueError:
                            raise ProviderError("Unexpected reply from the model server") from None
                        if not isinstance(obj, dict):
                            raise ProviderError("Unexpected reply from the model server")
                        if obj.get("error"):
                            raise ProviderError(
                                f"Model server error: {str(obj['error'])[:200]}"
                            )
                        piece = (obj.get("message") or {}).get("content") or ""
                        if piece:
                            parts.append(piece)
                            yield piece
                        if obj.get("done"):
                            final = obj
                            break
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
        if final is None:
            raise ProviderError("The model server stopped before it finished answering")
        yield Completion(
            text="".join(parts),
            model=final.get("model", self.model),
            elapsed_ms=int((time.monotonic() - started) * 1000),
            prompt_tokens=final.get("prompt_eval_count"),
            completion_tokens=final.get("eval_count"),
        )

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
        )
