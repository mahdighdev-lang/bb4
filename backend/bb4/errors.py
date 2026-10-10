"""Domain exceptions shared by every layer (kept import-cycle free)."""


class NotFoundError(LookupError):
    """The requested record does not exist."""


class ValidationError(ValueError):
    """The supplied data is not acceptable."""


class ConflictError(RuntimeError):
    """The request conflicts with current state (overlap, scan in progress...)."""
