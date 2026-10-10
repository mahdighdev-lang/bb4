class LLMError(Exception):
    """Base class; the message is safe to show to the user."""


class ProviderUnavailable(LLMError):
    """The model server cannot be reached (not running, wrong URL, ...)."""


class ProviderTimeout(LLMError):
    """The model did not answer within the time limit."""


class ProviderError(LLMError):
    """The model server answered with an error (e.g. model not installed)."""


class BadModelOutput(LLMError):
    """The model answered, but not in a form we can safely use."""


class ProviderBusy(LLMError):
    """Another generation is already running (one at a time on this machine)."""
