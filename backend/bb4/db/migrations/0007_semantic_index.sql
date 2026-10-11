-- Semantic (embedding) index over projects, notes, next actions and indexed files.
-- Filled and kept fresh by bb4.semantic.index.sync (not by triggers: embedding
-- needs the local model). A chunk is stale when its source's signature
-- (updated_at / indexed_at) or the embedding model changed; chunks of deleted
-- sources are dropped by the next sync and ignored by search meanwhile.

CREATE TABLE semantic_chunks (
    id        INTEGER PRIMARY KEY,
    kind      TEXT NOT NULL,      -- 'project' | 'note' | 'action' | 'file'
    ref_id    INTEGER NOT NULL,   -- id in the source table
    chunk_no  INTEGER NOT NULL,   -- 0..n-1 within the source
    signature TEXT NOT NULL,      -- source updated_at / indexed_at when embedded
    model     TEXT NOT NULL,      -- embedding model that produced the vector
    text      TEXT NOT NULL,      -- the passage (what the chat model may be shown)
    vector    BLOB NOT NULL,      -- float32, L2-normalised
    UNIQUE (kind, ref_id, chunk_no)
);

-- Bumped on every change so in-memory copies of the vectors know to reload.
CREATE TABLE semantic_state (
    id      INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL
);
INSERT INTO semantic_state (id, version) VALUES (1, 0);
