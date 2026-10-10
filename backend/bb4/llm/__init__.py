"""Provider-independent LLM layer (local-first; Ollama is the first adapter)."""

from bb4.llm.base import Completion, LLMProvider, Message, ProviderStatus
from bb4.llm.errors import (
    BadModelOutput, LLMError, ProviderBusy, ProviderError, ProviderTimeout, ProviderUnavailable,
)

__all__ = [
    "BadModelOutput", "Completion", "LLMError", "LLMProvider", "Message", "ProviderBusy",
    "ProviderError", "ProviderStatus", "ProviderTimeout", "ProviderUnavailable",
]
