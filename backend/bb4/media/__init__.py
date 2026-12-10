"""What's playing on this computer, for the island: Windows' media controls (any player), or on
a Mac, Spotify and Music through osascript (bb4/media/macos.py)."""

from bb4.media.base import ACTIONS, Action, MediaSource, MediaState

__all__ = ["ACTIONS", "Action", "MediaSource", "MediaState", "default_media_source"]


def default_media_source() -> MediaSource | None:
    """This system's source, or None where there is none (Windows without the `[media]`
    packages, Linux)."""
    from bb4 import platforms

    if platforms.is_macos():
        from bb4.media.macos import MacMediaSource

        return MacMediaSource()
    try:
        from bb4.media.windows import WindowsMediaSource

        return WindowsMediaSource()
    except Exception:
        return None
