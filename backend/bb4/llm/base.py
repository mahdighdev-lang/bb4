"""The only surface the rest of BB4 uses to talk to a language model."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol


@dataclass(frozen=True)
class Message:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass
class Completion:
    text: str
    model: str
    elapsed_ms: int
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    truncated: bool = False  # stopped at the token limit, not because it finished


@dataclass
class ProviderStatus:
    provider: str
    base_url: str
    reachable: bool
    model: str
    model_installed: bool
    installed_models: list[str] = field(default_factory=list)
    error: str | None = None


class LLMProvider(Protocol):
    name: str
    model: str

    def status(self) -> ProviderStatus:
        """Cheap health check; never raises."""
        ...

    def generate(
        self,
        messages: Sequence[Message],
        *,
        max_tokens: int = 400,
        temperature: float = 0.2,
        json_schema: dict | None = None,
    ) -> Completion:
        """One non-streaming completion. Raises an LLMError subclass on failure."""
        ...
