class NotFoundError(LookupError):
    """The requested record does not exist."""


class ValidationError(ValueError):
    """The supplied data is not acceptable."""
