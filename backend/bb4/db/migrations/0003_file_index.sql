-- Local file indexing. Files are only ever read from explicitly granted folders.

CREATE TABLE granted_folders (
    id              INTEGER PRIMARY KEY,
    path            TEXT NOT NULL UNIQUE,   -- resolved absolute path
    project_id      INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    created_at      TEXT NOT NULL,
    last_scanned_at TEXT
);

CREATE TABLE indexed_files (
    id         INTEGER PRIMARY KEY,
    folder_id  INTEGER NOT NULL REFERENCES granted_folders(id) ON DELETE CASCADE,
    rel_path   TEXT NOT NULL,               -- posix-style, relative to the folder
    size       INTEGER NOT NULL,
    mtime_ns   INTEGER NOT NULL,
    indexed_at TEXT NOT NULL,
    UNIQUE (folder_id, rel_path)
);
CREATE INDEX idx_indexed_files_folder ON indexed_files(folder_id);

-- rowid of file_index == indexed_files.id, so lookups/deletes are O(log n).
CREATE VIRTUAL TABLE file_index USING fts5(
    rel_path,
    content,
    tokenize = 'unicode61 remove_diacritics 2'
);

-- Revoking a folder (or removing a file row) removes its search entries.
CREATE TRIGGER file_index_ad AFTER DELETE ON indexed_files BEGIN
    DELETE FROM file_index WHERE rowid = old.id;
END;
