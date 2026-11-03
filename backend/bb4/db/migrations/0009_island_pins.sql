-- Texts pinned on the island's Clipboard page: kept until unpinned, also across restarts
-- (the rest of the clipboard history lives in memory only). bb4.home.pins.
CREATE TABLE island_pins (
    id         INTEGER PRIMARY KEY,
    text       TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);
