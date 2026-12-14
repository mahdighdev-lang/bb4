"""Windows' media sessions (GlobalSystemMediaTransportControlsSessionManager) through the
`winrt` packages: pip install -e ".[media]". Reads and controls; nothing is stored."""

import time

from bb4.media.base import (
    Action, MediaState, SessionInfo, app_name, choose, image_type, track_id,
)

_PLAYING = 4  # GlobalSystemMediaTransportControlsSessionPlaybackStatus.PLAYING


class WindowsMediaSource:
    def __init__(self) -> None:
        # Imported here so the rest of BB4 works where these packages are missing.
        from winrt.windows.media.control import (
            GlobalSystemMediaTransportControlsSessionManager as Manager,
        )

        self._manager_type = Manager
        self._manager = None
        self._shown: str | None = None                 # app id of the session shown last
        self._cover: tuple[str, bytes, str] | None = None  # (track id, bytes, content type)
        self._last: MediaState | None = None
        self._props = None                             # the last song's properties (for its cover)

    async def _sessions(self):
        if self._manager is None:
            self._manager = await self._manager_type.request_async()
        return list(self._manager.get_sessions())

    async def _chosen(self):
        sessions = await self._sessions()
        infos = [
            SessionInfo(s.source_app_user_model_id, int(s.get_playback_info().playback_status) == _PLAYING)
            for s in sessions
        ]
        current = self._manager.get_current_session()
        pick = choose(infos, current.source_app_user_model_id if current else None, self._shown)
        if pick is None:
            return None
        self._shown = pick.app
        return next(s for s in sessions if s.source_app_user_model_id == pick.app)

    async def snapshot(self) -> MediaState | None:
        try:
            session = await self._chosen()
            if session is None:
                self._last = None
                return None
            props = await session.try_get_media_properties_async()
            playing = int(session.get_playback_info().playback_status) == _PLAYING
            timeline = session.get_timeline_properties()
            app = session.source_app_user_model_id
            now = time.time()
            duration = int(timeline.end_time.total_seconds() * 1000) or None
            position = int(timeline.position.total_seconds() * 1000)
            if playing:
                # apps update the timeline only now and then; count on from that moment
                position += max(0, int((now - timeline.last_updated_time.timestamp()) * 1000))
            if duration:
                position = min(position, duration)
            title, artist, album = props.title or "", props.artist or "", props.album_title or ""
            self._last = MediaState(
                app=app, app_name=app_name(app), title=title, artist=artist, album=album,
                playing=playing, position_ms=position if duration else None, duration_ms=duration,
                measured_at=now, track_id=track_id(app, title, artist, album),
                has_cover=props.thumbnail is not None,
            )
            self._props = props
            return self._last
        except Exception:  # an app closing mid-call, Windows being busy: report nothing playing
            return None

    async def cover(self) -> tuple[bytes, str] | None:
        state = self._last
        if state is None or not state.has_cover:
            return None
        if self._cover and self._cover[0] == state.track_id:
            return self._cover[1], self._cover[2]
        try:
            from winrt.windows.storage.streams import Buffer, InputStreamOptions

            stream = await self._props.thumbnail.open_read_async()
            size = int(stream.size)
            if not 0 < size <= 5_000_000:
                return None
            # one read can stop short (browsers hand their artwork over in pieces): read until
            # all of it is in, and give up on a picture that ends early rather than show half
            data = b""
            while len(data) < size:
                want = size - len(data)
                filled = await stream.read_async(Buffer(want), want, InputStreamOptions.READ_AHEAD)
                if not filled.length:
                    break
                data += bytes(memoryview(filled))[: filled.length]
        except Exception:
            return None
        if len(data) != size:
            return None
        kind = image_type(data)
        if kind is None:  # not a picture the island can show: the empty cover instead
            return None
        self._cover = (state.track_id, data, kind)
        return data, kind

    async def control(self, action: Action, position_ms: int | None = None) -> bool:
        try:
            session = await self._chosen()
            if session is None:
                return False
            if action == "seek":
                if position_ms is None:
                    return False
                return bool(await session.try_change_playback_position_async(max(0, position_ms) * 10_000))
            call = {
                "play": session.try_play_async,
                "pause": session.try_pause_async,
                "toggle": session.try_toggle_play_pause_async,
                "next": session.try_skip_next_async,
                "previous": session.try_skip_previous_async,
            }[action]
            return bool(await call())
        except Exception:
            return False
