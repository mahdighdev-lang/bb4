"""What's playing on this PC (Windows media controls), for the island."""

from bb4.media.base import ACTIONS, Action, MediaSource, MediaState

__all__ = ["ACTIONS", "Action", "MediaSource", "MediaState", "default_media_source"]


def default_media_source() -> MediaSource | None:
    """The Windows source, or None where its packages aren't installed (or not on Windows)."""
    try:
        from bb4.media.windows import WindowsMediaSource

        return WindowsMediaSource()
    except Exception:
        return None
