"""Deterministic provider for tests and offline development. No network."""

from collections.abc import Callable, Iterator, Sequence

from bb4.llm.base import Completion, Message, ProviderStatus
from bb4.llm.errors import LLMError


class FakeProvider:
    name = "fake"

    def __init__(
        self,
        reply: str | Callable[[Sequence[Message]], str] = "ok",
        model: str = "fake-model",
        error: LLMError | None = None,
        reachable: bool = True,
    ):
        self._reply = reply
        self.model = model
        self._error = error
        self._reachable = reachable
        self.calls: list[dict] = []  # everything the model was sent, for assertions

    def status(self) -> ProviderStatus:
        return ProviderStatus(
            provider=self.name, base_url="fake://", reachable=self._reachable,
            model=self.model, model_installed=self._reachable,
            installed_models=[self.model] if self._reachable else [],
            error=None if self._reachable else "fake provider is down",
        )

    def generate(
        self,
        messages: Sequence[Message],
        *,
        max_tokens: int = 400,
        temperature: float = 0.2,
        json_schema: dict | None = None,
    ) -> Completion:
        self.calls.append(
            {"messages": list(messages), "max_tokens": max_tokens,
             "temperature": temperature, "json_schema": json_schema}
        )
        if self._error is not None:
            raise self._error
        text = self._reply(messages) if callable(self._reply) else self._reply
        return Completion(text=text, model=self.model, elapsed_ms=1)

    def stream(
        self,
        messages: Sequence[Message],
        *,
        max_tokens: int = 400,
        temperature: float = 0.2,
    ) -> Iterator[str | Completion]:
        """Same reply as generate(), delivered a few words at a time."""
        done = self.generate(messages, max_tokens=max_tokens, temperature=temperature)
        words = done.text.split(" ")
        for i, w in enumerate(words):
            yield w if i == 0 else f" {w}"
        yield done
