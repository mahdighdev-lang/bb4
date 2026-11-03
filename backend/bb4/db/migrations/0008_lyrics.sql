-- Song lyrics fetched from LRCLIB for the island, one row per song, so each song is asked
-- only once. "none" (nothing found) is asked again after a week (bb4.lyrics.service).
CREATE TABLE lyrics_cache (
    song_key   TEXT PRIMARY KEY,  -- sha1 of title, artist and length in seconds
    kind       TEXT NOT NULL,     -- 'synced' | 'plain' | 'instrumental' | 'none'
    body       TEXT NOT NULL,     -- LRC text (synced), plain text (plain), else ''
    fetched_at TEXT NOT NULL      -- ISO 8601, UTC
);
