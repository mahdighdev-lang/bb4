"""Turning text into vectors with a small local embedding model.

The embedding model runs on the CPU by default (num_gpu 0): it is tiny, a query
takes tens of milliseconds, and it must never push the chat model out of a small
GPU (that would cost seconds on the next answer).
"""

import hashlib
import math
import re
import time
from collections.abc import Sequence
from typing import Protocol

import httpx

from bb4.llm.errors import ProviderError, ProviderTimeout, ProviderUnavailable
from bb4.llm.ollama import DEFAULT_URL, require_loopback

# Some embedding models are trained with task prefixes; using them matters.
# (model-name prefix, query prefix, document prefix)
_PREFIXES = (
    ("nomic-embed-text", "search_query: ", "search_document: "),
    ("mxbai-embed-large", "Represent this sentence for searching relevant passages: ", ""),
    ("embeddinggemma", "task: search result | query: ", "title: none | text: "),
    ("qwen3-embedding",
     "Instruct: Given a question, retrieve passages that answer it\nQuery: ", ""),
)


def prefixes(model: str) -> tuple[str, str]:
    name = model.lower()
    for key, query, doc in _PREFIXES:
        if name.startswith(key):
            return query, doc
    return "", ""


class Embedder(Protocol):
    model: str

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        """One vector per text. Raises an LLMError subclass on failure."""
        ...

    def embed_query(self, text: str) -> list[float]:
        ...


class OllamaEmbedder:
    def __init__(
        self,
        model: str,
        base_url: str = DEFAULT_URL,
        timeout: float = 60.0,
        num_ctx: int = 2048,
        use_gpu: bool = False,
        transport: httpx.BaseTransport | None = None,
    ):
        self.model = model
        self.base_url = require_loopback(base_url)
        self.timeout = timeout
        self.num_ctx = num_ctx
        self.use_gpu = use_gpu
        self._transport = transport
        self._query_prefix, self._doc_prefix = prefixes(model)

    def _embed(self, inputs: list[str], timeout: float) -> list[list[float]]:
        options: dict = {"num_ctx": self.num_ctx}
        if not self.use_gpu:
            options["num_gpu"] = 0
        payload = {
            "model": self.model, "input": inputs, "truncate": True,
            "keep_alive": "30m", "options": options,
        }
        try:
            # trust_env=False: never route local data through an env-configured proxy.
            with httpx.Client(timeout=timeout, transport=self._transport,
                              trust_env=False) as client:
                resp = client.post(f"{self.base_url}/api/embed", json=payload)
        except httpx.TimeoutException:
            raise ProviderTimeout("The embedding model took too long") from None
        except httpx.HTTPError:
            raise ProviderUnavailable(
                f"Ollama doesn't seem to be running at {self.base_url}"
            ) from None
        if resp.status_code == 404:
            raise ProviderError(
                f"Embedding model '{self.model}' isn't installed. Run: ollama pull {self.model}"
            )
        if resp.status_code != 200:
            raise ProviderError(f"Embedding server error ({resp.status_code})")
        try:
            vectors = resp.json()["embeddings"]
        except (ValueError, KeyError, TypeError):
            raise ProviderError("Unexpected reply from the embedding server") from None
        if not isinstance(vectors, list) or len(vectors) != len(inputs):
            raise ProviderError("The embedding server returned the wrong number of vectors")
        return vectors

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        return self._embed([self._doc_prefix + t for t in texts], self.timeout)

    def embed_query(self, text: str) -> list[float]:
        # A query should be quick; a cold model load is the slow case.
        return self._embed([self._query_prefix + text], min(self.timeout, 30.0))[0]


class FakeEmbedder:
    """Deterministic bag-of-words vectors for tests. Words listed in the same
    `synonyms` group share a dimension, so tests can model paraphrases."""

    _WORD = re.compile(r"\w+")

    def __init__(self, synonyms: Sequence[Sequence[str]] = (), dim: int = 256,
                 model: str = "fake-embed", error: Exception | None = None,
                 delay: float = 0.0):
        self.model = model
        self.dim = dim
        self.error = error
        self.delay = delay
        self.calls = 0
        self.embedded = 0
        self._canon = {w.casefold(): group[0].casefold() for group in synonyms for w in group}

    def _vector(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        for token in self._WORD.findall(text.casefold()):
            if len(token) < 3:
                continue
            token = self._canon.get(token, token)
            h = int.from_bytes(hashlib.blake2b(token.encode(), digest_size=4).digest(), "big")
            vec[h % self.dim] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        self.calls += 1
        if self.error is not None:
            raise self.error
        if self.delay:
            time.sleep(self.delay)
        self.embedded += len(texts)
        return [self._vector(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        self.calls += 1
        if self.error is not None:
            raise self.error
        return self._vector(text)
